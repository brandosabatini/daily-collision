/*
 * Daily Collision: the game server, run in the browser for the web build.
 * Same rules as src/server, with progress kept in localStorage.
 * Copyright (C) 2026 Brando Marzio Sabatini. Licensed under GPL-3.0-or-later.
 */
import type {
  AttemptResponse,
  HintResponse,
  InitResponse,
  LeaderboardResponse,
  OkResponse,
  Progress,
  UserSummary,
} from '../../shared/api';
import {
  MAX_STRIKES,
  addDays,
  checkAttempt,
  generatePuzzle,
  isDateString,
  nextRank,
  rankFor,
  trackKey,
  utcDateString,
  type Track,
} from '../../shared/puzzle';

type Stored = Progress & { start: number };
type UserStore = {
  played: number;
  solved: number;
  streak: number;
  best: number;
  last: string;
};

const today = () => utcDateString(new Date());

/** ?date=YYYY-MM-DD plays an earlier event; never a future one. */
export function webDate(): string {
  const q = new URLSearchParams(window.location.search).get('date');
  return isDateString(q) && q <= today() ? q : today();
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full or blocked: play on without saving
  }
}

const pKey = (date: string) => `dc:web:p:${date}`;
const U_KEY = 'dc:web:user';

function fresh(): Stored {
  return {
    start: Date.now(),
    checks: 0,
    strikes: 0,
    found: [],
    rows: [],
    done: false,
    solved: false,
    hintUsed: false,
    seconds: null,
  };
}

function summary(): UserSummary {
  const u = read<UserStore>(U_KEY, {
    played: 0,
    solved: 0,
    streak: 0,
    best: 0,
    last: '',
  });
  const alive = u.last === today() || u.last === addDays(today(), -1);
  return {
    loggedIn: true,
    username: null,
    streak: alive ? u.streak : 0,
    best: u.best,
    solved: u.solved,
    played: u.played,
    rank: rankFor(u.solved),
    nextRank: nextRank(u.solved),
  };
}

function finish(date: string, p: Stored): void {
  const u = read<UserStore>(U_KEY, {
    played: 0,
    solved: 0,
    streak: 0,
    best: 0,
    last: '',
  });
  u.played += 1;
  if (p.solved) u.solved += 1;
  if (date === today() && u.last !== date) {
    u.streak = u.last === addDays(date, -1) ? u.streak + 1 : 1;
    u.last = date;
  }
  u.best = Math.max(u.best, u.streak);
  write(U_KEY, u);
}

const strip = ({ start: _start, ...rest }: Stored): Progress => rest;

export const localApi = {
  async init(): Promise<InitResponse> {
    const date = webDate();
    const gen = generatePuzzle(date);
    const p = read<Stored>(pKey(date), fresh());
    if (!localStorage.getItem(pKey(date))) write(pKey(date), p);
    return {
      type: 'init',
      puzzle: gen.puzzle,
      isToday: date === today(),
      user: summary(),
      progress: strip(p),
      solution: p.done ? gen.solution : null,
      stats: null,
      subreddit: null,
    };
  },

  async attempt(tracks: Track[]): Promise<AttemptResponse> {
    const date = webDate();
    const gen = generatePuzzle(date);
    const p = read<Stored>(pKey(date), fresh());
    if (p.done) throw new Error('You already finished this event.');
    const result = checkAttempt(gen, tracks, p.found);
    if (!result.ok) throw new Error(result.error);
    p.checks += 1;
    if (!result.allReal) p.strikes += 1;
    p.rows.push(result.verdicts.map((v) => v.real));
    const known = new Set(p.found.map(trackKey));
    for (const v of result.verdicts)
      if (v.real && !known.has(trackKey(v.track))) p.found.push(v.track);
    if (result.complete) {
      p.done = true;
      p.solved = true;
      p.seconds = Math.max(1, Math.round((Date.now() - p.start) / 1000));
    } else if (p.strikes >= MAX_STRIKES) {
      p.done = true;
    }
    write(pKey(date), p);
    if (p.done) finish(date, p);
    return {
      type: 'attempt',
      verdicts: result.verdicts,
      progress: strip(p),
      solution: p.done ? gen.solution : null,
      stats: null,
      user: summary(),
    };
  },

  async hint(): Promise<HintResponse> {
    const date = webDate();
    const gen = generatePuzzle(date);
    const p = read<Stored>(pKey(date), fresh());
    if (p.hintUsed) throw new Error('You already used this event’s hint.');
    if (p.found.length >= gen.puzzle.nTracks - 1)
      throw new Error('Only one track left: that one is yours.');
    const keys = new Set(p.found.map(trackKey));
    const pick = gen.solution
      .filter((s) => !keys.has(trackKey(s.track)))
      .sort((x, y) => Math.abs(x.track.k) - Math.abs(y.track.k))[0];
    if (!pick) throw new Error('Nothing left to reveal.');
    p.hintUsed = true;
    p.found.push(pick.track);
    write(pKey(date), p);
    return { type: 'hint', track: pick.track };
  },

  async leaderboard(): Promise<LeaderboardResponse> {
    return { type: 'leaderboard', top: [], me: null, total: 0 };
  },

  async comment(): Promise<OkResponse> {
    throw new Error('Comments live on the Reddit version');
  },

  async subscribe(): Promise<OkResponse> {
    throw new Error('Join on Reddit');
  },
};
