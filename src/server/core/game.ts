/*
 * Daily Collision: game state stored in Redis.
 * Copyright (C) 2026 Brando Marzio Sabatini. Licensed under GPL-3.0-or-later.
 */
import { context, reddit, redis } from '@devvit/web/server';
import {
  MAX_STRIKES,
  addDays,
  generatePuzzle,
  isDateString,
  nextRank,
  rankFor,
  trackKey,
  utcDateString,
  type GeneratedPuzzle,
  type Track,
} from '../../shared/puzzle';
import type {
  AttemptRow,
  DayStats,
  Progress,
  UserSummary,
} from '../../shared/api';

export const today = (): string => utcDateString(new Date());

export const keys = {
  postDate: (postId: string) => `post:${postId}:date`,
  dayPost: (date: string) => `day:${date}:post`,
  pin: (postId: string) => `post:${postId}:pin`,
  progress: (userId: string, date: string) => `u:${userId}:p:${date}`,
  user: (userId: string) => `u:${userId}:stats`,
  dayStats: (date: string) => `d:${date}:stats`,
  ghosts: (date: string) => `d:${date}:ghosts`,
  board: (date: string) => `d:${date}:lb`,
};

/** The puzzle date a post belongs to. Falls back to today. */
export async function dateForPost(postId: string | undefined): Promise<string> {
  const fromData = context.postData?.date;
  if (isDateString(fromData)) return fromData;
  if (postId) {
    const stored = await redis.get(keys.postDate(postId));
    if (isDateString(stored)) return stored;
  }
  return today();
}

export function puzzleFor(date: string): GeneratedPuzzle {
  return generatePuzzle(date);
}

// ---------------------------------------------------------------- user

export async function loadUser(
  userId: string | undefined,
  username: string | null
): Promise<UserSummary> {
  if (!userId) {
    return {
      loggedIn: false,
      username: null,
      streak: 0,
      best: 0,
      solved: 0,
      played: 0,
      rank: rankFor(0),
      nextRank: nextRank(0),
    };
  }
  const h = await redis.hGetAll(keys.user(userId));
  const solved = Number(h.solved ?? 0);
  const last = h.last ?? '';
  // A streak survives until the end of the day after the last completed puzzle.
  const alive = last === today() || last === addDays(today(), -1);
  return {
    loggedIn: true,
    username,
    streak: alive ? Number(h.streak ?? 0) : 0,
    best: Number(h.best ?? 0),
    solved,
    played: Number(h.played ?? 0),
    rank: rankFor(solved),
    nextRank: nextRank(solved),
  };
}

// ---------------------------------------------------------------- progress

type StoredProgress = {
  start: number;
  checks: number;
  strikes: number;
  found: string[];
  rows: AttemptRow[];
  done: boolean;
  solved: boolean;
  hintUsed: boolean;
  seconds: number | null;
  /** Ghost tracks this player has already been counted for. */
  ghosts?: string[];
};

export const emptyProgress = (): StoredProgress => ({
  start: Date.now(),
  checks: 0,
  strikes: 0,
  found: [],
  rows: [],
  done: false,
  solved: false,
  hintUsed: false,
  seconds: null,
});

function parseTrackKey(k: string): Track {
  const [a, kk] = k.split('/').map(Number);
  return { a: a ?? 0, k: kk ?? 0 };
}

export function toPublic(p: StoredProgress): Progress {
  return {
    checks: p.checks,
    strikes: p.strikes,
    found: p.found.map(parseTrackKey),
    rows: p.rows,
    done: p.done,
    solved: p.solved,
    hintUsed: p.hintUsed,
    seconds: p.seconds,
  };
}

export async function loadProgress(
  userId: string,
  date: string,
  create: boolean
): Promise<StoredProgress> {
  const raw = await redis.get(keys.progress(userId, date));
  if (raw) {
    try {
      return JSON.parse(raw) as StoredProgress;
    } catch {
      // fall through to a fresh record
    }
  }
  const fresh = emptyProgress();
  if (create) await saveProgress(userId, date, fresh);
  return fresh;
}

export async function saveProgress(
  userId: string,
  date: string,
  p: StoredProgress
): Promise<void> {
  await redis.set(keys.progress(userId, date), JSON.stringify(p));
}

// ---------------------------------------------------------------- stats

export async function loadStats(date: string): Promise<DayStats> {
  const [h, ghosts] = await Promise.all([
    redis.hGetAll(keys.dayStats(date)),
    redis.hGetAll(keys.ghosts(date)),
  ]);
  const players = Number(h.players ?? 0);
  let topGhost: DayStats['topGhost'] = null;
  let best = 0;
  for (const [k, v] of Object.entries(ghosts)) {
    const n = Number(v);
    if (n > best) {
      best = n;
      topGhost = {
        track: parseTrackKey(k),
        pct: players > 0 ? Math.round((100 * n) / players) : 0,
      };
    }
  }
  return {
    players,
    solved: Number(h.solved ?? 0),
    dist: [
      Number(h.s0 ?? 0),
      Number(h.s1 ?? 0),
      Number(h.s2 ?? 0),
      Number(h.fail ?? 0),
    ],
    topGhost,
  };
}

/** Record the end of a game: stats, streak, leaderboard and flair. */
export async function finishGame(
  userId: string,
  username: string | null,
  date: string,
  p: StoredProgress
): Promise<void> {
  const dayKey = keys.dayStats(date);
  await redis.hIncrBy(dayKey, 'players', 1);
  if (p.solved) {
    await redis.hIncrBy(dayKey, 'solved', 1);
    await redis.hIncrBy(dayKey, `s${p.strikes}`, 1);
    if (username) {
      const score =
        p.strikes * 1_000_000 + Math.min(p.seconds ?? 999_999, 999_999);
      await redis.zAdd(keys.board(date), { member: username, score });
    }
  } else {
    await redis.hIncrBy(dayKey, 'fail', 1);
  }

  const uKey = keys.user(userId);
  const h = await redis.hGetAll(uKey);
  const played = Number(h.played ?? 0) + 1;
  const solved = Number(h.solved ?? 0) + (p.solved ? 1 : 0);
  let streak = Number(h.streak ?? 0);
  let last = h.last ?? '';
  // Only today's event moves the streak; archive posts are for practice.
  if (date === today()) {
    if (last === date) {
      // already counted
    } else if (last === addDays(date, -1)) {
      streak += 1;
    } else {
      streak = 1;
    }
    last = date;
  }
  const best = Math.max(Number(h.best ?? 0), streak);
  await redis.hSet(uKey, {
    played: String(played),
    solved: String(solved),
    streak: String(streak),
    best: String(best),
    last,
  });

  if (username && context.subredditName) {
    try {
      await reddit.setUserFlair({
        subredditName: context.subredditName,
        username,
        text: `⚛ ${rankFor(solved)}${streak > 1 ? ` · ${streak}-day streak` : ''}`,
        backgroundColor: '#0b1f3a',
        textColor: 'light',
      });
    } catch (err) {
      console.error('flair update failed', err);
    }
  }
}

export async function recordGhosts(
  date: string,
  ghosts: Track[]
): Promise<void> {
  for (const g of ghosts)
    await redis.hIncrBy(keys.ghosts(date), trackKey(g), 1);
}

export { MAX_STRIKES };
export type { StoredProgress };
