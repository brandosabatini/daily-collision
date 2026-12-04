/*
 * Daily Collision: training lessons and practice events.
 * Both run entirely in the browser, with nothing saved and no lives lost
 * for good: they are there to learn the game and to play more.
 * Copyright (C) 2026 Brando Marzio Sabatini. Licensed under GPL-3.0-or-later.
 */
import type {
  AttemptResponse,
  HintResponse,
  InitResponse,
  Progress,
  UserSummary,
} from '../shared/api';
import {
  MAX_STRIKES,
  checkAttempt,
  findCandidates,
  generatePuzzle,
  hitKey,
  trackHits,
  trackKey,
  type GeneratedPuzzle,
  type Hit,
  type Particle,
  type Track,
} from '../shared/puzzle';

export type Session = {
  attempt: (
    tracks: Track[],
    found: Track[],
    strikes: number,
    checks: number
  ) => Promise<AttemptResponse>;
  hint: (found: Track[]) => Promise<HintResponse>;
};

export type Lesson = {
  title: string;
  /** Shown on the board while the lesson is being played. */
  text: string;
  /** Shown when the lesson is solved. */
  done: string;
};

// ------------------------------------------------------------------ training

const L = 5;
const S = 24;

function particle(track: Track, symbol: string, name: string): Particle {
  return {
    track,
    name,
    symbol,
    charge: track.k > 0 ? '+' : '-',
    pt: track.k === 0 ? 40 : 6,
    golden: false,
  };
}

function handMade(
  n: number,
  tracks: Track[],
  extra: Track[] = []
): GeneratedPuzzle {
  const seen = new Map<string, Hit>();
  for (const t of [...tracks, ...extra])
    for (const h of trackHits(t, L, S)) seen.set(hitKey(h.l, h.s), h);
  const hits = [...seen.values()].sort((a, b) => a.l - b.l || a.s - b.s);
  const solution = tracks.map((t, i) =>
    particle(t, i === 0 ? 'e⁻' : 'π⁺', i === 0 ? 'electron' : 'pion')
  );
  const solKeys = new Set(tracks.map(trackKey));
  const ghosts = findCandidates(hits, L, S, 1).filter(
    (c) => !solKeys.has(trackKey(c))
  );
  return {
    puzzle: {
      date: 'training',
      number: n,
      theme: 'Training',
      blurb: '',
      level: 1,
      layers: L,
      sectors: S,
      nTracks: tracks.length,
      kmax: 1,
      hits,
    },
    solution,
    ghosts,
  };
}

/** Four short lessons. The last one is a real, small event. */
export const LESSONS: { lesson: Lesson; make: () => GeneratedPuzzle }[] = [
  {
    lesson: {
      title: 'Connect the dots',
      text: 'Two particles collided in the centre. A piece flew out and left one dot on every ring. Tap the inner dot, then the outer dot.',
      done: 'That line is a track: the path of one particle.',
    },
    make: () => handMade(1, [{ a: 4, k: 0 }]),
  },
  {
    lesson: {
      title: 'Tracks curve',
      text: 'Charged particles curve, always the same amount per ring. Tap a dot: the dashed lines show every path through it. Draw both tracks.',
      done: 'Curved or straight, every track moves evenly from ring to ring.',
    },
    make: () =>
      handMade(2, [
        { a: 3, k: 1 },
        { a: 15, k: -1 },
      ]),
  },
  {
    lesson: {
      title: 'Spot the ghost',
      text: 'Some dots line up by accident: a ghost track. Tracks never share a dot, so only one set of 2 fits. Draw them, then press Check.',
      done: 'The straight line in the middle was a ghost. It steals dots the real tracks need.',
    },
    make: () =>
      handMade(
        3,
        [
          { a: 3, k: 1 },
          { a: 10, k: -1 },
        ],
        [{ a: 6, k: 0 }]
      ),
  },
  {
    lesson: {
      title: 'Your first event',
      text: 'A real event: 4 tracks and a few stray dots. Drawing is free, but each check that holds a ghost costs a life. You have 3.',
      done: 'You are ready for the daily event.',
    },
    make: () => {
      const gen = generatePuzzle('2027-01-04', 'training');
      return {
        ...gen,
        puzzle: { ...gen.puzzle, number: 4, theme: 'Training' },
      };
    },
  },
];

// ------------------------------------------------------------------ practice

export const LEVELS = [
  { name: 'Easy', date: '2027-01-04', note: '4 tracks, gentle curves' },
  { name: 'Medium', date: '2027-01-06', note: '5 tracks, more ghosts' },
  { name: 'Hard', date: '2027-01-10', note: '8 tracks, the busiest events' },
] as const;

export function practiceEvent(level: number, seed: number): GeneratedPuzzle {
  const lv = LEVELS[level] ?? LEVELS[0];
  const gen = generatePuzzle(lv.date, `practice-${seed}`);
  return {
    ...gen,
    puzzle: { ...gen.puzzle, number: seed % 1000, theme: lv.name },
  };
}

// ------------------------------------------------------------------ sessions

const GUEST: UserSummary = {
  loggedIn: false,
  username: null,
  streak: 0,
  best: 0,
  solved: 0,
  played: 0,
  rank: '',
  nextRank: null,
};

function empty(): Progress {
  return {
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

export function initFor(gen: GeneratedPuzzle, user = GUEST): InitResponse {
  return {
    type: 'init',
    puzzle: gen.puzzle,
    isToday: false,
    user,
    progress: empty(),
    solution: null,
    stats: null,
    subreddit: null,
  };
}

/**
 * A game kept in memory. With lives off (training) a ghost still shows
 * but never ends the event.
 */
export function memorySession(gen: GeneratedPuzzle, lives: boolean): Session {
  const p = empty();
  const start = Date.now();
  return {
    async attempt(tracks) {
      if (p.done) throw new Error('This event is finished.');
      const result = checkAttempt(gen, tracks, p.found);
      if (!result.ok) throw new Error(result.error);
      p.checks += 1;
      if (!result.allReal && lives) p.strikes += 1;
      p.rows.push(result.verdicts.map((v) => v.real));
      const known = new Set(p.found.map(trackKey));
      for (const v of result.verdicts)
        if (v.real && !known.has(trackKey(v.track))) p.found.push(v.track);
      if (result.complete) {
        p.done = true;
        p.solved = true;
        p.seconds = Math.max(1, Math.round((Date.now() - start) / 1000));
      } else if (lives && p.strikes >= MAX_STRIKES) {
        p.done = true;
      }
      return {
        type: 'attempt',
        verdicts: result.verdicts,
        progress: { ...p, found: [...p.found], rows: [...p.rows] },
        solution: p.done ? gen.solution : null,
        stats: null,
        user: GUEST,
      };
    },
    async hint() {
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
      return { type: 'hint', track: pick.track };
    },
  };
}
