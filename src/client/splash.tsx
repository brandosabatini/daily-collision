/*
 * Daily Collision: the post as it appears in the feed (inline view).
 * Copyright (C) 2026 Brando Marzio Sabatini. Licensed under GPL-3.0-or-later.
 */
import './index.css';

import { StrictMode, useEffect, useState, type MouseEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { requestExpandedMode } from '@devvit/web/client';
import type { InitResponse } from '../shared/api';
import { MAX_STRIKES } from '../shared/puzzle';
import { api } from './api';
import { Detector, type TrackLayer } from './Detector';
import { LevelDots, formatTime } from './ui';

function prettyDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function Splash() {
  const [data, setData] = useState<InitResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api
      .init()
      .then(setData)
      .catch(() => setFailed(true));
  }, []);

  const open = (e: MouseEvent) => requestExpandedMode(e.nativeEvent, 'game');

  if (!data) {
    return (
      <div className="screen splash center" onClick={open}>
        <div className="loader" />
        {failed && <p className="muted small">Tap to open the event</p>}
      </div>
    );
  }

  const { puzzle, progress, user, stats } = data;
  const tracks: TrackLayer[] = progress.done
    ? (data.solution ?? []).map((p) => ({
        track: p.track,
        kind: p.golden ? 'golden' : 'real',
      }))
    : progress.found.map((t) => ({ track: t, kind: 'real' }));

  let cta = 'Play';
  let isNew = false;
  try {
    isNew = localStorage.getItem('dc_onboarded_v1') !== '1';
  } catch {
    // storage blocked
  }
  let status = `Find ${puzzle.nTracks} tracks`;
  if (progress.done) {
    cta = 'See results';
    status = progress.solved
      ? `Solved, ${progress.strikes === 0 ? 'no ghosts' : `${progress.strikes} ghost${progress.strikes === 1 ? '' : 's'}`}${progress.seconds ? ` · ${formatTime(progress.seconds)}` : ''}`
      : 'The event got away';
  } else if (progress.checks > 0 || progress.found.length > 0) {
    cta = 'Continue';
    status = `${progress.found.length}/${puzzle.nTracks} tracks · ${MAX_STRIKES - progress.strikes} lives left`;
  }

  return (
    <div className="screen splash">
      <div
        className="splash-board"
        onClick={open}
        role="button"
        aria-label="Open today's event"
      >
        <Detector
          puzzle={puzzle}
          tracks={tracks}
          animateIn
          className="preview"
        />
      </div>
      <div className="splash-info">
        <div className="eyebrow">
          #{puzzle.number} · {prettyDate(puzzle.date)}
          {!data.isToday && ' · archive'}
        </div>
        <h1>Daily Collision</h1>
        <div className="theme-line">
          <b>{puzzle.theme}</b> <LevelDots level={puzzle.level} />
        </div>
        <p className="tagline">
          Connect the dots to rebuild a particle collision.
        </p>
        <p className="blurb">{puzzle.blurb}</p>
        <button
          className={`btn primary big ${progress.done ? '' : 'ready'}`}
          onClick={open}
        >
          {cta}
        </button>
        <div className="splash-meta">
          <span>
            {isNew && !progress.done && progress.checks === 0
              ? 'New here? A 1-minute training comes first'
              : status}
          </span>
          {user.loggedIn && user.streak > 0 && (
            <span>{user.streak}-day streak</span>
          )}
          {stats && stats.players > 0 && <span>{stats.players} played</span>}
        </div>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);
