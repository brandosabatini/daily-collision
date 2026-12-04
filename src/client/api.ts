/*
 * Daily Collision: calls to the app server.
 * Copyright (C) 2026 Brando Marzio Sabatini. Licensed under GPL-3.0-or-later.
 */
import type {
  AttemptResponse,
  ErrorResponse,
  HintResponse,
  InitResponse,
  LeaderboardResponse,
  OkResponse,
} from '../shared/api';
import type { Track } from '../shared/puzzle';
import { IS_WEB } from './platform';
import { localApi } from './web/localApi';

async function call<T>(path: string, body?: unknown): Promise<T> {
  const init: RequestInit =
    body === undefined
      ? { method: 'GET' }
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        };
  const res = await fetch(path, init);
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = isError(data) ? data.message : `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

function isError(v: unknown): v is ErrorResponse {
  return (
    typeof v === 'object' &&
    v !== null &&
    (v as { type?: unknown }).type === 'error'
  );
}

const remote = {
  init: () => call<InitResponse>('/api/init'),
  attempt: (tracks: Track[], found: Track[], strikes: number, checks: number) =>
    call<AttemptResponse>('/api/attempt', { tracks, found, strikes, checks }),
  hint: (found: Track[]) => call<HintResponse>('/api/hint', { found }),
  leaderboard: () => call<LeaderboardResponse>('/api/leaderboard'),
  comment: (message: string) => call<OkResponse>('/api/comment', { message }),
  subscribe: () => call<OkResponse>('/api/subscribe', {}),
};

export const api: typeof remote = IS_WEB
  ? {
      init: () => localApi.init(),
      attempt: (tracks) => localApi.attempt(tracks),
      hint: () => localApi.hint(),
      leaderboard: () => localApi.leaderboard(),
      comment: () => localApi.comment(),
      subscribe: () => localApi.subscribe(),
    }
  : remote;
