/*
 * Daily Collision: the puzzle engine.
 * Copyright (C) 2026 Brando Marzio Sabatini
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

/*
 * The detector is a set of concentric layers split into angular sectors,
 * like a slice of a real silicon tracker seen along the beam line.
 *
 * A charged particle leaves one hit per layer. In the magnetic field it
 * bends at a constant rate, so between two neighbouring layers it always
 * moves the same number of sectors: its "step" (k). k = 0 is a stiff,
 * high-momentum track; |k| = 2 is a soft, curly one. The sign of k is
 * the charge.
 *
 * The player sees only the hits. They must pick exactly `nTracks`
 * tracks that share no hit. Hits that line up by chance form "ghost
 * tracks" (the real name for them in tracking software). Every daily
 * event is generated so that exactly one set of tracks is right.
 */

export type Hit = { l: number; s: number };
export type Track = { a: number; k: number };

export type DayConfig = {
  /** Short name of the event type shown to players. */
  theme: string;
  /** One line of flavour text for the event type. */
  blurb: string;
  /** Difficulty label, 1 (gentle) to 5 (brutal). */
  level: number;
  layers: number;
  sectors: number;
  nTracks: number;
  kmax: number;
  /** Straight back-to-back tracks planted in the event (muons). */
  golden: number;
  /** Ghost tracks we try to plant across pairs of real tracks. */
  plantGhosts: number;
  /** Random noise hits. */
  noise: number;
  minGhosts: number;
  maxGhosts: number;
};

export type Particle = {
  track: Track;
  name: string;
  symbol: string;
  charge: '+' | '-';
  pt: number;
  golden: boolean;
};

export type PublicPuzzle = {
  date: string;
  number: number;
  theme: string;
  blurb: string;
  level: number;
  layers: number;
  sectors: number;
  nTracks: number;
  kmax: number;
  hits: Hit[];
};

export type GeneratedPuzzle = {
  puzzle: PublicPuzzle;
  solution: Particle[];
  /** Every candidate track that is not part of the solution. */
  ghosts: Track[];
};

/** Day 1 of Daily Collision. Puzzle numbers count from here. */
export const EPOCH = '2026-12-01';
/** Checking a ghost track costs a life. Three and the event is lost. */
export const MAX_STRIKES = 3;

// ---------------------------------------------------------------- dates

export function utcDateString(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function isDateString(v: unknown): v is string {
  return (
    typeof v === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(v) &&
    !Number.isNaN(Date.parse(`${v}T00:00:00Z`))
  );
}

export function dayIndex(date: string): number {
  return Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
}

export function puzzleNumber(date: string): number {
  return dayIndex(date) - dayIndex(EPOCH) + 1;
}

export function addDays(date: string, n: number): string {
  return utcDateString(
    new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000)
  );
}

// ---------------------------------------------------------------- daily schedule

/**
 * One event type per weekday, gentle on Monday, hardest on Sunday.
 * Index is the UTC weekday, 0 = Sunday.
 */
const WEEK: DayConfig[] = [
  {
    theme: 'Higgs Sunday',
    blurb: 'The big one: 8 tracks, and 4 straight gold tracks hide the Higgs.',
    level: 5,
    layers: 5,
    sectors: 24,
    nTracks: 8,
    kmax: 2,
    golden: 4,
    plantGhosts: 6,
    noise: 4,
    minGhosts: 6,
    maxGhosts: 14,
  },
  {
    theme: 'Minimum bias',
    blurb: 'A quiet warm-up: 4 tracks and only a few ghosts.',
    level: 1,
    layers: 5,
    sectors: 24,
    nTracks: 4,
    kmax: 1,
    golden: 0,
    plantGhosts: 2,
    noise: 2,
    minGhosts: 1,
    maxGhosts: 3,
  },
  {
    theme: 'W boson',
    blurb: 'One straight gold track. Its invisible partner escaped unseen.',
    level: 2,
    layers: 5,
    sectors: 24,
    nTracks: 5,
    kmax: 1,
    golden: 1,
    plantGhosts: 3,
    noise: 3,
    minGhosts: 2,
    maxGhosts: 5,
  },
  {
    theme: 'Z boson',
    blurb: 'Two gold tracks fly out, curving opposite ways.',
    level: 3,
    layers: 5,
    sectors: 24,
    nTracks: 5,
    kmax: 2,
    golden: 2,
    plantGhosts: 4,
    noise: 3,
    minGhosts: 3,
    maxGhosts: 7,
  },
  {
    theme: 'Top pair',
    blurb: 'Lots of curly tracks. Take your time.',
    level: 3,
    layers: 5,
    sectors: 24,
    nTracks: 6,
    kmax: 2,
    golden: 0,
    plantGhosts: 5,
    noise: 3,
    minGhosts: 4,
    maxGhosts: 9,
  },
  {
    theme: 'Di-jet',
    blurb: 'Two sprays of particles crossing everywhere.',
    level: 4,
    layers: 5,
    sectors: 24,
    nTracks: 6,
    kmax: 2,
    golden: 0,
    plantGhosts: 6,
    noise: 4,
    minGhosts: 5,
    maxGhosts: 11,
  },
  {
    theme: 'Pile-up',
    blurb: 'Busy Saturday: the most dots of the week.',
    level: 4,
    layers: 5,
    sectors: 24,
    nTracks: 7,
    kmax: 2,
    golden: 0,
    plantGhosts: 6,
    noise: 5,
    minGhosts: 5,
    maxGhosts: 12,
  },
];

export function configFor(date: string): DayConfig {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const cfg = WEEK[weekday];
  if (!cfg) throw new Error(`no config for weekday ${weekday}`);
  return cfg;
}

// ---------------------------------------------------------------- randomness

function hashString(str: string): number {
  // FNV-1a, 32 bit
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

// ---------------------------------------------------------------- geometry

export function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

export function hitKey(l: number, s: number): string {
  return `${l}:${s}`;
}

export function trackKey(t: Track): string {
  return `${t.a}/${t.k}`;
}

export function trackHits(t: Track, layers: number, sectors: number): Hit[] {
  const out: Hit[] = [];
  for (let l = 0; l < layers; l++)
    out.push({ l, s: mod(t.a + t.k * l, sectors) });
  return out;
}

/** Signed shortest angular distance in sectors, in (-S/2, S/2]. */
export function sectorDelta(from: number, to: number, sectors: number): number {
  let d = mod(to - from, sectors);
  if (d > sectors / 2) d -= sectors;
  return d;
}

/**
 * The only track (if any) that passes through two given hits on
 * different layers, ignoring whether the other hits exist.
 */
export function trackThrough(
  h1: Hit,
  h2: Hit,
  sectors: number,
  kmax: number
): Track | null {
  if (h1.l === h2.l) return null;
  const [p, q] = h1.l < h2.l ? [h1, h2] : [h2, h1];
  const d = sectorDelta(p.s, q.s, sectors);
  const dl = q.l - p.l;
  if (d % dl !== 0) return null;
  const k = d / dl;
  if (Math.abs(k) > kmax) return null;
  return { a: mod(p.s - k * p.l, sectors), k: k === 0 ? 0 : k };
}

/** All tracks whose every hit exists in the event. */
export function findCandidates(
  hits: Hit[],
  layers: number,
  sectors: number,
  kmax: number
): Track[] {
  const set = new Set(hits.map((h) => hitKey(h.l, h.s)));
  const out: Track[] = [];
  const inner = hits.filter((h) => h.l === 0).sort((x, y) => x.s - y.s);
  for (const h of inner) {
    for (let k = -kmax; k <= kmax; k++) {
      const t: Track = { a: h.s, k };
      if (trackHits(t, layers, sectors).every((p) => set.has(hitKey(p.l, p.s))))
        out.push(t);
    }
  }
  return out;
}

export function tracksConflict(
  t1: Track,
  t2: Track,
  layers: number,
  sectors: number
): boolean {
  for (let l = 0; l < layers; l++) {
    if (mod(t1.a + t1.k * l, sectors) === mod(t2.a + t2.k * l, sectors))
      return true;
  }
  return false;
}

/**
 * Count the ways to choose `n` candidates that share no hit,
 * stopping at `limit`. Returns the first solution found.
 */
export function solve(
  candidates: Track[],
  n: number,
  layers: number,
  sectors: number,
  limit = 2
): { count: number; first: Track[] | null } {
  const m = candidates.length;
  const conflict: boolean[][] = candidates.map((c1, i) =>
    candidates.map(
      (c2, j) => i !== j && tracksConflict(c1, c2, layers, sectors)
    )
  );
  let count = 0;
  let first: Track[] | null = null;
  const chosen: number[] = [];

  const rec = (start: number) => {
    if (count >= limit) return;
    if (chosen.length === n) {
      count++;
      if (!first) first = chosen.map((i) => candidates[i]!);
      return;
    }
    if (m - start < n - chosen.length) return;
    for (let i = start; i < m; i++) {
      if (chosen.some((j) => conflict[i]![j])) continue;
      chosen.push(i);
      rec(i + 1);
      chosen.pop();
      if (count >= limit) return;
    }
  };
  rec(0);
  return { count, first };
}

// ---------------------------------------------------------------- particles

function makeParticle(
  t: Track,
  golden: boolean,
  rng: () => number,
  forced?: '+' | '-'
): Particle {
  const charge: '+' | '-' =
    forced ?? (t.k > 0 ? '+' : t.k < 0 ? '-' : rng() < 0.5 ? '+' : '-');
  const ak = Math.abs(t.k);
  if (ak === 0 && golden) {
    return {
      track: t,
      name: 'Muon',
      symbol: `μ${charge === '+' ? '⁺' : '⁻'}`,
      charge,
      pt: randInt(rng, 38, 52),
      golden,
    };
  }
  if (ak === 0) {
    // a stiff hadron: fast, but not one of today's headline muons
    return {
      track: t,
      name: 'Pion',
      symbol: `π${charge === '+' ? '⁺' : '⁻'}`,
      charge,
      pt: randInt(rng, 16, 28),
      golden,
    };
  }
  if (ak === 1) {
    const kaon = rng() < 0.3;
    return {
      track: t,
      name: kaon ? 'Kaon' : 'Pion',
      symbol: `${kaon ? 'K' : 'π'}${charge === '+' ? '⁺' : '⁻'}`,
      charge,
      pt: randInt(rng, 5, 14),
      golden,
    };
  }
  return {
    track: t,
    name: 'Electron',
    symbol: charge === '+' ? 'e⁺' : 'e⁻',
    charge,
    pt: randInt(rng, 1, 4),
    golden,
  };
}

// ---------------------------------------------------------------- generator

function tryGenerate(
  cfg: DayConfig,
  rng: () => number
): { solution: Particle[]; hits: Hit[] } | null {
  const { layers, sectors, nTracks, kmax } = cfg;
  const occupied = new Set<string>();
  const solution: Particle[] = [];

  const free = (t: Track) =>
    trackHits(t, layers, sectors).every((h) => !occupied.has(hitKey(h.l, h.s)));
  const place = (t: Track, golden: boolean, charge?: '+' | '-') => {
    for (const h of trackHits(t, layers, sectors))
      occupied.add(hitKey(h.l, h.s));
    solution.push(makeParticle(t, golden, rng, charge));
  };

  // Golden muons come in back-to-back pairs (one alone for a W).
  let golden = cfg.golden;
  let guard = 0;
  while (golden > 0 && guard++ < 50) {
    const a = randInt(rng, 0, sectors - 1);
    const t1: Track = { a, k: 0 };
    if (golden >= 2) {
      const t2: Track = {
        a: mod(a + sectors / 2 + randInt(rng, -1, 1), sectors),
        k: 0,
      };
      if (free(t1) && free(t2) && t1.a !== t2.a) {
        // A Z decays to a muon and an antimuon: opposite charges.
        const c1: '+' | '-' = rng() < 0.5 ? '+' : '-';
        place(t1, true, c1);
        place(t2, true, c1 === '+' ? '-' : '+');
        golden -= 2;
      }
    } else if (free(t1)) {
      place(t1, true);
      golden -= 1;
    }
  }
  if (golden > 0) return null;

  // Other particles: mostly curved.
  guard = 0;
  while (solution.length < nTracks && guard++ < 200) {
    const k = randInt(rng, -kmax, kmax);
    if (k === 0 && rng() < 0.6) continue;
    const t: Track = { a: randInt(rng, 0, sectors - 1), k };
    // keep starts apart so the inner ring stays readable
    if (
      solution.some((p) => Math.abs(sectorDelta(p.track.a, t.a, sectors)) < 1)
    )
      continue;
    if (free(t)) place(t, false);
  }
  if (solution.length < nTracks) return null;

  const hits = new Set(occupied);

  // Plant ghosts: a line through one hit of each of two real tracks,
  // completed with noise hits. A ghost that touches two real tracks can
  // never be swapped in for one of them, which keeps the answer unique.
  let planted = 0;
  guard = 0;
  while (planted < cfg.plantGhosts && guard++ < 300) {
    const i = randInt(rng, 0, solution.length - 1);
    const j = randInt(rng, 0, solution.length - 1);
    if (i === j) continue;
    const li = randInt(rng, 0, layers - 1);
    const lj = randInt(rng, 0, layers - 1);
    if (li === lj) continue;
    const ti = solution[i]!.track;
    const tj = solution[j]!.track;
    const g = trackThrough(
      { l: li, s: mod(ti.a + ti.k * li, sectors) },
      { l: lj, s: mod(tj.a + tj.k * lj, sectors) },
      sectors,
      kmax
    );
    if (!g) continue;
    const gh = trackHits(g, layers, sectors);
    const missing = gh.filter((h) => !hits.has(hitKey(h.l, h.s)));
    if (missing.length === 0 || missing.length > 3) continue;
    for (const h of missing) hits.add(hitKey(h.l, h.s));
    planted++;
  }

  // Random noise.
  guard = 0;
  let noise = 0;
  while (noise < cfg.noise && guard++ < 200) {
    const k = hitKey(randInt(rng, 0, layers - 1), randInt(rng, 0, sectors - 1));
    if (hits.has(k)) continue;
    hits.add(k);
    noise++;
  }

  const hitList: Hit[] = [...hits]
    .map((k) => {
      const [l, s] = k.split(':').map(Number);
      return { l: l!, s: s! };
    })
    .sort((x, y) => x.l - y.l || x.s - y.s);

  return { solution, hits: hitList };
}

const cache = new Map<string, GeneratedPuzzle>();

/**
 * Build the event for a UTC date. Deterministic: the same date always
 * gives the same event, on the server and in tests.
 */
export function generatePuzzle(date: string, salt = ''): GeneratedPuzzle {
  const cacheKey = `${salt}|${date}`;
  const hit = cache.get(cacheKey);
  if (hit) return hit;

  const cfg = configFor(date);
  const base = hashString(`daily-collision|${salt}|${date}`);

  for (let attempt = 0; attempt < 4000; attempt++) {
    const rng = mulberry32(base + attempt * 7919);
    const res = tryGenerate(cfg, rng);
    if (!res) continue;
    const cands = findCandidates(res.hits, cfg.layers, cfg.sectors, cfg.kmax);
    const { count } = solve(cands, cfg.nTracks, cfg.layers, cfg.sectors, 2);
    if (count !== 1) continue;
    const solKeys = new Set(res.solution.map((p) => trackKey(p.track)));
    const ghosts = cands.filter((c) => !solKeys.has(trackKey(c)));
    if (ghosts.length < cfg.minGhosts || ghosts.length > cfg.maxGhosts)
      continue;

    const out: GeneratedPuzzle = {
      puzzle: {
        date,
        number: puzzleNumber(date),
        theme: cfg.theme,
        blurb: cfg.blurb,
        level: cfg.level,
        layers: cfg.layers,
        sectors: cfg.sectors,
        nTracks: cfg.nTracks,
        kmax: cfg.kmax,
        hits: res.hits,
      },
      solution: res.solution.sort((x, y) => x.track.a - y.track.a),
      ghosts,
    };
    cache.set(cacheKey, out);
    return out;
  }
  throw new Error(`could not generate a puzzle for ${date}`);
}

// ---------------------------------------------------------------- checking

export type TrackVerdict = { track: Track; real: boolean };

export type CheckResult =
  | { ok: true; verdicts: TrackVerdict[]; allReal: boolean; complete: boolean }
  | { ok: false; error: string };

function cleanTrack(raw: unknown, sectors: number): Track | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const a = (raw as Record<string, unknown>).a;
  const k = (raw as Record<string, unknown>).k;
  if (!Number.isInteger(a) || !Number.isInteger(k)) return null;
  return { a: mod(Number(a), sectors), k: Number(k) };
}

/**
 * Check drafted tracks against the event. `found` holds the tracks the
 * player has already confirmed; new tracks must not touch them.
 *
 * Drafting is free, checking is not: if any checked track is a ghost the
 * check costs a life. A player who drafts all the tracks before checking
 * can never be wrong, because each event has exactly one full answer.
 */
export function checkAttempt(
  gen: GeneratedPuzzle,
  tracks: unknown,
  found: Track[] = []
): CheckResult {
  const { puzzle, solution } = gen;
  if (!Array.isArray(tracks) || tracks.length === 0)
    return { ok: false, error: 'draft at least one track' };
  if (tracks.length + found.length > puzzle.nTracks) {
    return { ok: false, error: `this event has only ${puzzle.nTracks} tracks` };
  }
  const hitSet = new Set(puzzle.hits.map((h) => hitKey(h.l, h.s)));
  const clean: Track[] = [];
  for (const raw of tracks) {
    const t = cleanTrack(raw, puzzle.sectors);
    if (!t) return { ok: false, error: 'bad track' };
    if (Math.abs(t.k) > puzzle.kmax)
      return { ok: false, error: 'track bends too much' };
    if (
      !trackHits(t, puzzle.layers, puzzle.sectors).every((h) =>
        hitSet.has(hitKey(h.l, h.s))
      )
    ) {
      return { ok: false, error: 'track does not follow the hits' };
    }
    clean.push(t);
  }
  const all = [...found, ...clean];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      if (tracksConflict(all[i]!, all[j]!, puzzle.layers, puzzle.sectors)) {
        return { ok: false, error: 'two tracks share a hit' };
      }
    }
  }
  const solKeys = new Set(solution.map((p) => trackKey(p.track)));
  const verdicts = clean.map((t) => ({
    track: t,
    real: solKeys.has(trackKey(t)),
  }));
  const allReal = verdicts.every((v) => v.real);
  const realCount =
    found.filter((t) => solKeys.has(trackKey(t))).length +
    verdicts.filter((v) => v.real).length;
  return {
    ok: true,
    verdicts,
    allReal,
    complete: realCount === puzzle.nTracks,
  };
}

export function parseTracks(raw: unknown, sectors: number): Track[] {
  if (!Array.isArray(raw)) return [];
  const out: Track[] = [];
  for (const r of raw) {
    const t = cleanTrack(r, sectors);
    if (t) out.push(t);
  }
  return out;
}

// ---------------------------------------------------------------- ranks

/** Flair ranks, named after roles in a real LHC collaboration. */
export const RANKS: { min: number; title: string }[] = [
  { min: 0, title: 'Summer Student' },
  { min: 3, title: 'PhD Student' },
  { min: 7, title: 'Shifter' },
  { min: 15, title: 'Shift Leader' },
  { min: 30, title: 'Run Coordinator' },
  { min: 60, title: 'Spokesperson' },
];

export function rankFor(solved: number): string {
  let title = RANKS[0]!.title;
  for (const r of RANKS) if (solved >= r.min) title = r.title;
  return title;
}

export function nextRank(solved: number): { title: string; at: number } | null {
  const r = RANKS.find((x) => x.min > solved);
  return r ? { title: r.title, at: r.min } : null;
}
