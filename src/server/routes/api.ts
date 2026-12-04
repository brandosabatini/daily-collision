/*
 * Daily Collision: player-facing API.
 * Copyright (C) 2026 Brando Marzio Sabatini. Licensed under GPL-3.0-or-later.
 */
import { Hono } from 'hono';
import { context, reddit, redis } from '@devvit/web/server';
import {
  checkAttempt,
  parseTracks,
  trackKey,
  type Track,
} from '../../shared/puzzle';
import type {
  AttemptResponse,
  ErrorResponse,
  HintResponse,
  InitResponse,
  LeaderRow,
  LeaderboardResponse,
  OkResponse,
} from '../../shared/api';
import {
  MAX_STRIKES,
  emptyProgress,
  dateForPost,
  finishGame,
  keys,
  loadProgress,
  loadStats,
  loadUser,
  puzzleFor,
  recordGhosts,
  saveProgress,
  toPublic,
  today,
} from '../core/game';
import { ensurePinnedComment } from '../core/post';

export const api = new Hono();

/** Before a player finishes, hide which ghost fooled everyone. */
async function statsFor(date: string, done: boolean) {
  const stats = await loadStats(date);
  return done ? stats : { ...stats, topGhost: null };
}

const fail = (message: string): ErrorResponse => ({ type: 'error', message });

async function currentUsername(): Promise<string | null> {
  if (!context.userId) return null;
  try {
    return (await reddit.getCurrentUsername()) ?? null;
  } catch {
    return null;
  }
}

api.get('/init', async (c) => {
  try {
    const date = await dateForPost(context.postId);
    const gen = puzzleFor(date);
    const username = await currentUsername();
    const user = await loadUser(context.userId, username);
    const progress = context.userId
      ? toPublic(await loadProgress(context.userId, date, true))
      : toPublic(emptyProgress());
    const res: InitResponse = {
      type: 'init',
      puzzle: gen.puzzle,
      isToday: date === today(),
      user,
      progress,
      solution: progress.done ? gen.solution : null,
      stats: await statsFor(date, progress.done),
      subreddit: context.subredditName ?? null,
    };
    return c.json(res);
  } catch (err) {
    console.error('init failed', err);
    return c.json(fail('Could not load today’s event.'), 500);
  }
});

/**
 * Check drafted tracks. Logged-out players can still play: we check their
 * tracks against what they say they found, keep nothing, and let the client
 * keep count.
 */
api.post('/attempt', async (c) => {
  let body: {
    tracks?: unknown;
    found?: unknown;
    strikes?: unknown;
    checks?: unknown;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json(fail('Bad request'), 400);
  }
  const date = await dateForPost(context.postId);
  const gen = puzzleFor(date);
  const username = await currentUsername();

  if (!context.userId) {
    const found = parseTracks(body.found, gen.puzzle.sectors);
    const result = checkAttempt(gen, body.tracks, found);
    if (!result.ok) return c.json(fail(result.error), 400);
    const strikes =
      Math.max(0, Math.min(MAX_STRIKES, Number(body.strikes) || 0)) +
      (result.allReal ? 0 : 1);
    const checks = Math.max(0, Number(body.checks) || 0) + 1;
    const done = result.complete || strikes >= MAX_STRIKES;
    const res: AttemptResponse = {
      type: 'attempt',
      verdicts: result.verdicts,
      progress: {
        checks,
        strikes,
        found: [
          ...found,
          ...result.verdicts.filter((v) => v.real).map((v) => v.track),
        ],
        rows: [result.verdicts.map((v) => v.real)],
        done,
        solved: result.complete,
        hintUsed: false,
        seconds: null,
      },
      solution: done ? gen.solution : null,
      stats: done ? await loadStats(date) : null,
      user: await loadUser(undefined, null),
    };
    return c.json(res);
  }

  const p = await loadProgress(context.userId, date, true);
  if (p.done) return c.json(fail('You already finished this event.'), 409);
  const found = p.found.map((k) => {
    const [a, kk] = k.split('/').map(Number);
    return { a: a ?? 0, k: kk ?? 0 };
  });
  const result = checkAttempt(gen, body.tracks, found);
  if (!result.ok) return c.json(fail(result.error), 400);

  p.checks += 1;
  if (!result.allReal) p.strikes += 1;
  p.rows.push(result.verdicts.map((v) => v.real));
  p.found = [
    ...new Set([
      ...p.found,
      ...result.verdicts.filter((v) => v.real).map((v) => trackKey(v.track)),
    ]),
  ];

  const ghostTracks: Track[] = result.verdicts
    .filter((v) => !v.real)
    .map((v) => v.track);
  const seen = new Set(p.ghosts ?? []);
  const newGhosts = ghostTracks.filter((g) => !seen.has(trackKey(g)));
  for (const g of newGhosts) seen.add(trackKey(g));
  p.ghosts = [...seen];

  if (result.complete) {
    p.done = true;
    p.solved = true;
    p.seconds = Math.max(1, Math.round((Date.now() - p.start) / 1000));
  } else if (p.strikes >= MAX_STRIKES) {
    p.done = true;
    p.solved = false;
  }
  await saveProgress(context.userId, date, p);
  if (newGhosts.length) await recordGhosts(date, newGhosts);
  if (p.done) await finishGame(context.userId, username, date, p);

  const res: AttemptResponse = {
    type: 'attempt',
    verdicts: result.verdicts,
    progress: toPublic(p),
    solution: p.done ? gen.solution : null,
    stats: p.done ? await loadStats(date) : null,
    user: await loadUser(context.userId, username),
  };
  return c.json(res);
});

/**
 * Reveal and confirm one real track the player has not found yet. One per
 * event, and never the last track: the finish is the player's own.
 */
api.post('/hint', async (c) => {
  const date = await dateForPost(context.postId);
  const gen = puzzleFor(date);
  let foundKeys: string[] = [];
  const body = await c.req
    .json<{ found?: unknown }>()
    .catch(() => ({ found: [] }));
  if (context.userId) {
    const p = await loadProgress(context.userId, date, true);
    if (p.done) return c.json(fail('This event is already finished.'), 409);
    if (p.hintUsed) return c.json(fail('You already used today’s hint.'), 409);
    foundKeys = p.found;
  } else {
    foundKeys = parseTracks(body.found, gen.puzzle.sectors).map(trackKey);
  }
  if (foundKeys.length >= gen.puzzle.nTracks - 1)
    return c.json(fail('Only one track left: that one is yours.'), 409);
  // Prefer the stiffest track the player is missing: the friendliest clue.
  const pick = gen.solution
    .filter((s) => !foundKeys.includes(trackKey(s.track)))
    .sort((x, y) => Math.abs(x.track.k) - Math.abs(y.track.k))[0];
  if (!pick) return c.json(fail('Nothing left to reveal.'), 409);
  if (context.userId) {
    const p = await loadProgress(context.userId, date, true);
    p.hintUsed = true;
    p.found = [...new Set([...p.found, trackKey(pick.track)])];
    await saveProgress(context.userId, date, p);
  }
  const res: HintResponse = { type: 'hint', track: pick.track };
  return c.json(res);
});

api.get('/leaderboard', async (c) => {
  const date = await dateForPost(context.postId);
  const board = keys.board(date);
  const [rows, total] = await Promise.all([
    redis.zRange(board, 0, 9, { by: 'rank' }),
    redis.zCard(board),
  ]);
  const toRow = (rank: number, name: string, score: number): LeaderRow => ({
    rank,
    name,
    strikes: Math.floor(score / 1_000_000),
    seconds: score % 1_000_000,
  });
  const top = rows.map((r, i) => toRow(i + 1, r.member, r.score));
  let me: LeaderRow | null = null;
  const username = await currentUsername();
  if (username) {
    const [rank, score] = await Promise.all([
      redis.zRank(board, username),
      redis.zScore(board, username),
    ]);
    if (rank !== undefined && score !== undefined)
      me = toRow(rank + 1, username, score);
  }
  const res: LeaderboardResponse = { type: 'leaderboard', top, me, total };
  return c.json(res);
});

/**
 * Comment the player's result, only after they press the button, and
 * always as the player. A bare result goes under the pinned prompt; a
 * result with the player's own words goes top level.
 */
api.post('/comment', async (c) => {
  const postId = context.postId;
  if (!postId || !context.userId)
    return c.json(fail('Log in to comment.'), 401);
  const body = await c.req
    .json<{ message?: unknown }>()
    .catch(() => ({ message: '' }));
  const message =
    typeof body.message === 'string' ? body.message.trim().slice(0, 500) : '';
  const date = await dateForPost(postId);
  const gen = puzzleFor(date);
  const p = await loadProgress(context.userId, date, false);
  if (!p.done) return c.json(fail('Finish the event first.'), 409);

  const grid = p.rows
    .map((r) => r.map((ok) => (ok ? '🟩' : '🟥')).join(''))
    .join('  \n');
  const head = `Daily Collision #${gen.puzzle.number} · ${gen.puzzle.theme}`;
  const ghosts =
    p.strikes === 0
      ? 'no ghosts'
      : `${p.strikes} ghost${p.strikes === 1 ? '' : 's'}`;
  const result = p.solved
    ? `Reconstructed with ${ghosts}${p.seconds ? ` · ${fmt(p.seconds)}` : ''}${p.hintUsed ? ' · 1 hint' : ''}`
    : `The event got away (${MAX_STRIKES} ghosts)`;
  const text = `${head}  \n${grid}  \n${result}${message ? `\n\n${message}` : ''}`;

  try {
    const parent = message ? postId : await ensurePinnedComment(postId);
    await reddit.submitComment({ id: parent, text, runAs: 'USER' });
    const res: OkResponse = {
      type: 'ok',
      message: message
        ? 'Comment posted'
        : 'Result posted under the pinned comment',
    };
    return c.json(res);
  } catch (err) {
    console.error('comment failed', err);
    return c.json(fail('Could not post the comment.'), 500);
  }
});

api.post('/subscribe', async (c) => {
  if (!context.userId) return c.json(fail('Log in to join.'), 401);
  try {
    await reddit.subscribeToCurrentSubreddit();
    await redis.set(`u:${context.userId}:sub`, '1');
    const res: OkResponse = {
      type: 'ok',
      message: `Joined r/${context.subredditName ?? ''}`,
    };
    return c.json(res);
  } catch (err) {
    console.error('subscribe failed', err);
    return c.json(fail('Could not join right now.'), 500);
  }
});

function fmt(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
