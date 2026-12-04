/*
 * Daily Collision: types shared by the client and the server.
 * Copyright (C) 2026 Brando Marzio Sabatini. Licensed under GPL-3.0-or-later.
 */
import type { Particle, PublicPuzzle, Track } from './puzzle';

export type UserSummary = {
  loggedIn: boolean;
  username: string | null;
  streak: number;
  best: number;
  solved: number;
  played: number;
  rank: string;
  nextRank: { title: string; at: number } | null;
};

/** One row per check: true = real track, false = ghost. */
export type AttemptRow = boolean[];

export type Progress = {
  /** How many times the player pressed Reconstruct. */
  checks: number;
  /** Checks that contained at least one ghost. */
  strikes: number;
  found: Track[];
  rows: AttemptRow[];
  done: boolean;
  solved: boolean;
  hintUsed: boolean;
  seconds: number | null;
};

export type DayStats = {
  players: number;
  solved: number;
  /** Players who finished with 0, 1 and 2 strikes, then those who lost the event. */
  dist: [number, number, number, number];
  /** The ghost track most players picked, if any. */
  topGhost: { track: Track; pct: number } | null;
};

export type InitResponse = {
  type: 'init';
  puzzle: PublicPuzzle;
  isToday: boolean;
  user: UserSummary;
  progress: Progress;
  solution: Particle[] | null;
  stats: DayStats | null;
  subreddit: string | null;
};

export type AttemptResponse = {
  type: 'attempt';
  verdicts: { track: Track; real: boolean }[];
  progress: Progress;
  solution: Particle[] | null;
  stats: DayStats | null;
  user: UserSummary;
};

export type HintResponse = { type: 'hint'; track: Track };

export type LeaderRow = {
  rank: number;
  name: string;
  strikes: number;
  seconds: number;
};

export type LeaderboardResponse = {
  type: 'leaderboard';
  top: LeaderRow[];
  me: LeaderRow | null;
  total: number;
};

export type OkResponse = { type: 'ok'; message: string };

export type ErrorResponse = { type: 'error'; message: string };
