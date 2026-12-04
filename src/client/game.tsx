/*
 * Daily Collision: the game (expanded view).
 * Copyright (C) 2026 Brando Marzio Sabatini
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version. See the LICENSE file.
 */
import './index.css';

import {
  StrictMode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createRoot } from 'react-dom/client';
import {
  exitExpandedMode,
  navigateTo,
  showLoginPrompt,
  showShareSheet,
} from '@devvit/web/client';
import {
  AUTHOR,
  AUTHOR_URL,
  copyText,
  IS_WEB,
  REPO_URL,
  WEB_URL,
} from './platform';
import type {
  InitResponse,
  LeaderboardResponse,
  Progress,
  DayStats,
  UserSummary,
} from '../shared/api';
import {
  MAX_STRIKES,
  addDays,
  findCandidates,
  hitKey,
  trackHits,
  trackKey,
  trackThrough,
  tracksConflict,
  type Hit,
  type Particle,
  type Track,
} from '../shared/puzzle';
import { api } from './api';
import {
  LESSONS,
  LEVELS,
  initFor,
  memorySession,
  practiceEvent,
  type Lesson,
  type Session,
} from './practice';
import { Detector, type Fx, type TrackLayer } from './Detector';
import { nearestHit } from './geometry';
import { formatTime, untilNextEvent, LevelDots, AttemptDots } from './ui';

const ONBOARD_KEY = 'dc_onboarded_v1';

type Flash = { missing: Hit[]; ghosts: Track[]; trap: Track | null };

type Sheet = 'none' | 'help' | 'board' | 'practice';

export type Mode =
  | { kind: 'daily' }
  | { kind: 'training'; step: number; lesson: Lesson }
  | { kind: 'practice'; level: number };

/** Where the player can go from inside a game. */
export type Nav = {
  daily: () => void;
  training: () => void;
  practice: (level: number) => void;
  /** Next lesson, or another practice event. */
  next?: () => void;
  /** Play the same lesson again. */
  retry?: () => void;
};

function readOnboarded(): boolean {
  try {
    return localStorage.getItem(ONBOARD_KEY) === '1';
  } catch {
    return true;
  }
}

function markOnboarded(): void {
  try {
    localStorage.setItem(ONBOARD_KEY, '1');
  } catch {
    // storage blocked
  }
}

type View =
  | { kind: 'daily' }
  | { kind: 'training'; step: number; run?: number }
  | { kind: 'practice'; level: number; seed: number };

export function App() {
  const [view, setView] = useState<View>(() =>
    readOnboarded() ? { kind: 'daily' } : { kind: 'training', step: 0 }
  );
  const nav: Nav = {
    daily: () => {
      markOnboarded();
      setView({ kind: 'daily' });
    },
    training: () => setView({ kind: 'training', step: 0 }),
    practice: (level) =>
      setView({ kind: 'practice', level, seed: Date.now() % 100000 }),
  };
  if (view.kind === 'training') {
    const step = view.step;
    return (
      <LocalGame
        key={`training-${step}-${view.run ?? 0}`}
        make={() => LESSONS[step]!.make()}
        lives={step === LESSONS.length - 1}
        mode={{ kind: 'training', step, lesson: LESSONS[step]!.lesson }}
        nav={{
          ...nav,
          retry: () => setView({ kind: 'training', step, run: Date.now() }),
          next: () =>
            step + 1 < LESSONS.length
              ? setView({ kind: 'training', step: step + 1 })
              : nav.daily(),
        }}
      />
    );
  }
  if (view.kind === 'practice') {
    const { level, seed } = view;
    return (
      <LocalGame
        key={`practice-${level}-${seed}`}
        make={() => practiceEvent(level, seed)}
        lives
        mode={{ kind: 'practice', level }}
        nav={{ ...nav, next: () => nav.practice(level) }}
      />
    );
  }
  return <DailyApp nav={nav} />;
}

/** Training lessons and practice events: no server, nothing saved. */
function LocalGame({
  make,
  lives,
  mode,
  nav,
}: {
  make: () => ReturnType<typeof practiceEvent>;
  lives: boolean;
  mode: Mode;
  nav: Nav;
}) {
  const [{ initial, session }] = useState(() => {
    const gen = make();
    return { initial: initFor(gen), session: memorySession(gen, lives) };
  });
  return <Game initial={initial} session={session} mode={mode} nav={nav} />;
}

function DailyApp({ nav }: { nav: Nav }) {
  const [data, setData] = useState<InitResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [reload, setReload] = useState(0);
  const load = () => {
    setError(null);
    setReload((n) => n + 1);
  };

  useEffect(() => {
    let live = true;
    api
      .init()
      .then((d) => live && setData(d))
      .catch(
        (e: unknown) =>
          live &&
          setError(e instanceof Error ? e.message : 'Could not load the event')
      );
    return () => {
      live = false;
    };
  }, [reload]);

  if (error) {
    return (
      <div className="screen center">
        <p className="muted">{error}</p>
        <button className="btn" onClick={load}>
          Try again
        </button>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="screen center">
        <div className="loader" aria-label="Loading" />
        <p className="muted small">Filling the beam…</p>
      </div>
    );
  }
  return <Game initial={data} nav={nav} />;
}

export function Game({
  initial,
  session,
  mode = { kind: 'daily' },
  nav,
}: {
  initial: InitResponse;
  session?: Session;
  mode?: Mode;
  nav: Nav;
}) {
  const { puzzle } = initial;
  const source: Session = session ?? api;
  const training = mode.kind === 'training';
  const showLives = !training || mode.step === LESSONS.length - 1;
  const { layers, sectors, kmax, nTracks } = puzzle;

  const [progress, setProgress] = useState<Progress>(initial.progress);
  const [user, setUser] = useState<UserSummary>(initial.user);
  const [solution, setSolution] = useState<Particle[] | null>(initial.solution);
  const [stats, setStats] = useState<DayStats | null>(initial.stats);
  const [placed, setPlaced] = useState<Track[]>([]);
  const [hinted, setHinted] = useState<string | null>(null);
  const [selected, setSelected] = useState<Hit | null>(null);
  const [flash, setFlash] = useState<Flash>({
    missing: [],
    ghosts: [],
    trap: null,
  });
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<Sheet>('none');
  const [onboarded, setOnboarded] = useState<boolean>(readOnboarded);
  const [showResult, setShowResult] = useState<boolean>(initial.progress.done);
  const [fx, setFx] = useState<Fx[]>([]);
  const [shock, setShock] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [shake, setShake] = useState(false);
  const [celebrate, setCelebrate] = useState(false);
  const [caption, setCaption] = useState<{
    id: number;
    text: string;
    bad: boolean;
  } | null>(null);
  const fxId = useRef(0);
  const reducedMotion = useMemo(() => {
    try {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      return false;
    }
  }, []);
  const downHit = useRef<Hit | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const flashTimer = useRef<number | undefined>(undefined);

  const hitSet = useMemo(
    () => new Set(puzzle.hits.map((h) => hitKey(h.l, h.s))),
    [puzzle.hits]
  );
  const candidates = useMemo(
    () => findCandidates(puzzle.hits, layers, sectors, kmax),
    [puzzle.hits, layers, sectors, kmax]
  );

  const locked = progress.found;
  const active = useMemo(() => [...locked, ...placed], [locked, placed]);

  const usedHits = useMemo(() => {
    const s = new Set<string>();
    for (const t of active)
      for (const h of trackHits(t, layers, sectors)) s.add(hitKey(h.l, h.s));
    return s;
  }, [active, layers, sectors]);

  const say = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const flashFor = useCallback((f: Partial<Flash>, ms = 1400) => {
    setFlash({ missing: [], ghosts: [], trap: null, ...f });
    window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(
      () => setFlash({ missing: [], ghosts: [], trap: null }),
      ms
    );
  }, []);

  /** Fires particles along tracks; each one cleans itself up. */
  const fire = useCallback((items: Omit<Fx, 'id'>[]) => {
    if (items.length === 0) return;
    const add = items.map((f) => ({ ...f, id: ++fxId.current }));
    const ids = new Set(add.map((f) => f.id));
    setFx((p) => [...p, ...add]);
    const last = Math.max(...add.map((f) => f.delay ?? 0));
    window.setTimeout(
      () => setFx((p) => p.filter((f) => !ids.has(f.id))),
      last + 1300
    );
  }, []);

  const showCaption = useCallback((text: string, bad = false) => {
    const id = ++fxId.current;
    setCaption({ id, text, bad });
    window.setTimeout(
      () => setCaption((c) => (c && c.id === id ? null : c)),
      1700
    );
  }, []);

  const buzz = (ms: number) => {
    try {
      navigator.vibrate?.(ms);
    } catch {
      // not supported
    }
  };

  /** Tracks through the selected hit that fit with what is on the board. */
  const options = useMemo(() => {
    if (!selected) return [];
    return candidates.filter(
      (c) =>
        trackHits(c, layers, sectors).some(
          (h) => h.l === selected.l && h.s === selected.s
        ) && !active.some((t) => tracksConflict(t, c, layers, sectors))
    );
  }, [selected, candidates, active, layers, sectors]);

  const trackOwning = useCallback(
    (h: Hit, list: Track[]) =>
      list.find((t) =>
        trackHits(t, layers, sectors).some((p) => p.l === h.l && p.s === h.s)
      ) ?? null,
    [layers, sectors]
  );

  const tryConnect = useCallback(
    (a: Hit, b: Hit): boolean => {
      if (a.l === b.l) return false;
      const t = trackThrough(a, b, sectors, kmax);
      if (!t) {
        say('Too bent: no particle curls that much');
        flashFor({});
        return true;
      }
      const missing = trackHits(t, layers, sectors).filter(
        (h) => !hitSet.has(hitKey(h.l, h.s))
      );
      if (missing.length) {
        say(
          `No dot on ring ${missing.map((m) => m.l + 1).join(' and ')}, so no track there`
        );
        flashFor({ missing, trap: t });
        buzz(30);
        return true;
      }
      if (active.some((x) => tracksConflict(x, t, layers, sectors))) {
        say('That path uses a dot another track already has');
        flashFor({ trap: t });
        buzz(30);
        return true;
      }
      setPlaced((p) => [...p, t]);
      setSelected(null);
      fire([{ kind: 'placed', track: t }]);
      buzz(12);
      return true;
    },
    [sectors, kmax, layers, hitSet, active, say, flashFor, fire]
  );

  const onPointer = useCallback(
    (x: number, y: number, phase: 'down' | 'up') => {
      if (progress.done || busy) return;
      const h = nearestHit(puzzle.hits, sectors, x, y, 9);
      if (phase === 'down') {
        downHit.current = null;
        if (!h) {
          setSelected(null);
          return;
        }
        const lockedOwner = trackOwning(h, locked);
        if (lockedOwner) {
          say('Confirmed track: that one is real');
          return;
        }
        const owner = trackOwning(h, placed);
        if (owner) {
          setPlaced((p) => p.filter((t) => trackKey(t) !== trackKey(owner)));
          if (hinted === trackKey(owner)) setHinted(null);
          setSelected(null);
          say('Track removed');
          return;
        }
        if (
          selected &&
          (selected.l !== h.l || selected.s !== h.s) &&
          selected.l !== h.l
        ) {
          tryConnect(selected, h);
          return;
        }
        if (selected && selected.l === h.l && selected.s === h.s) {
          setSelected(null);
          return;
        }
        setSelected(h);
        downHit.current = h;
        return;
      }
      // drag from one hit to another
      const start = downHit.current;
      downHit.current = null;
      if (start && h && (start.l !== h.l || start.s !== h.s) && start.l !== h.l)
        tryConnect(start, h);
    },
    [
      progress.done,
      busy,
      puzzle.hits,
      sectors,
      trackOwning,
      locked,
      placed,
      hinted,
      selected,
      tryConnect,
      say,
    ]
  );

  const finishOnboarding = () => {
    if (training) return;
    setOnboarded(true);
    markOnboarded();
  };

  const submit = async () => {
    if (placed.length === 0 || busy) return;
    setBusy(true);
    setSelected(null);
    setScanning(!reducedMotion);
    try {
      // the trigger sweep runs for a moment, even on a fast connection
      const [res] = await Promise.all([
        source.attempt(placed, locked, progress.strikes, progress.checks),
        new Promise((r) => window.setTimeout(r, reducedMotion ? 0 : 700)),
      ]);
      setScanning(false);
      const solvedNow = res.progress.done && res.progress.solved;
      if (!solvedNow)
        fire(
          res.verdicts.map((v, i) => ({
            kind: v.real ? ('real' as const) : ('ghost' as const),
            track: v.track,
            delay: i * 90,
          }))
        );
      const ghosts = res.verdicts.filter((v) => !v.real).map((v) => v.track);
      const merged: Progress =
        user.loggedIn || session
          ? res.progress
          : {
              ...res.progress,
              rows: [...progress.rows, ...res.progress.rows],
              hintUsed: progress.hintUsed,
            };
      setProgress(merged);
      setPlaced([]);
      setHinted(null);
      setUser(res.user.loggedIn ? res.user : user);
      finishOnboarding();
      if (ghosts.length) {
        flashFor({ ghosts }, 1800);
        buzz(60);
        setShake(true);
        window.setTimeout(() => setShake(false), 420);
      }
      if (res.progress.done) {
        setSolution(res.solution);
        setStats(res.stats);
        if (solvedNow) {
          setCelebrate(true);
          setShock((n) => n + 1);
          fire(
            (res.solution ?? []).map((p, i) => ({
              kind: p.golden ? ('golden' as const) : ('real' as const),
              track: p.track,
              delay: 150 + i * 110,
            }))
          );
          showCaption('EVENT RECONSTRUCTED');
          buzz(40);
        } else {
          showCaption('EVENT LOST', true);
        }
        window.setTimeout(() => setShowResult(true), solvedNow ? 1900 : 1600);
      } else if (ghosts.length) {
        showCaption(ghosts.length === 1 ? 'GHOST TRACK' : 'GHOST TRACKS', true);
        const left = MAX_STRIKES - merged.strikes;
        if (!showLives) say('That was a ghost: its dots belong to real tracks');
        else
          say(
            `${ghosts.length === 1 ? 'A ghost track' : `${ghosts.length} ghost tracks`}! ${left} ${left === 1 ? 'life' : 'lives'} left`
          );
      } else {
        const real = res.verdicts.length;
        say(`${real === 1 ? 'Real track' : `All ${real} real`}: locked in`);
      }
    } catch (e) {
      say(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setScanning(false);
      setBusy(false);
    }
  };

  const askHint = async () => {
    if (progress.hintUsed || hinted || busy) return;
    setBusy(true);
    try {
      const res = await source.hint(locked);
      // The hinted track is confirmed. Drop drafts that clash with it.
      setPlaced((p) =>
        p.filter(
          (t) =>
            trackKey(t) !== trackKey(res.track) &&
            !tracksConflict(t, res.track, layers, sectors)
        )
      );
      setHinted(trackKey(res.track));
      fire([{ kind: 'real', track: res.track }]);
      setProgress((p) => ({
        ...p,
        hintUsed: true,
        found: [...p.found, res.track],
      }));
      say('Hint: this track is real, locked in');
    } catch (e) {
      say(e instanceof Error ? e.message : 'No hint available');
    } finally {
      setBusy(false);
    }
  };

  // ---------------------------------------------------------- what to draw

  const layersToDraw: TrackLayer[] = useMemo(() => {
    const out: TrackLayer[] = [];
    if (progress.done && solution) {
      for (const p of solution) {
        out.push({
          track: p.track,
          kind: p.golden ? 'golden' : 'real',
          label: p.symbol,
        });
      }
      if (stats?.topGhost)
        out.push({ track: stats.topGhost.track, kind: 'trap' });
      return out;
    }
    for (const t of options) out.push({ track: t, kind: 'preview' });
    if (flash.trap) out.push({ track: flash.trap, kind: 'missing' });
    for (const g of flash.ghosts) out.push({ track: g, kind: 'ghost' });
    for (const t of locked)
      out.push({ track: t, kind: trackKey(t) === hinted ? 'hint' : 'real' });
    for (const t of placed) out.push({ track: t, kind: 'placed' });
    return out;
  }, [progress.done, solution, stats, options, flash, locked, placed, hinted]);

  const coach = useMemo(() => {
    if (progress.done) return null;
    if (selected && options.length === 0)
      return 'No free track runs through this dot. It may be a stray dot.';
    if (training) return null;
    if (onboarded) return null;
    if (active.length === 0 && !selected)
      return 'Tap a dot. Dashed lines show every track that could pass through it.';
    if (active.length === 0 && selected)
      return 'Now tap another dot on a dashed line to draw that track.';
    if (active.length < nTracks)
      return `Draw all ${nTracks} tracks. They never share a dot, and some dots line up by accident: ghosts.`;
    return 'Drawing is free. Press Check: each ghost you check costs a life.';
  }, [
    training,
    progress.done,
    selected,
    options.length,
    onboarded,
    active.length,
    nTracks,
  ]);

  const remaining = nTracks - locked.length;
  const checkLabel =
    placed.length === 0 || placed.length === remaining
      ? 'Check'
      : `Check ${placed.length} track${placed.length === 1 ? '' : 's'}`;
  const eyebrow =
    mode.kind === 'training'
      ? `Training ${mode.step + 1}/${LESSONS.length} · ${mode.lesson.title}`
      : mode.kind === 'practice'
        ? `Practice · ${LEVELS[mode.level]?.name ?? ''}`
        : `#${puzzle.number} · ${puzzle.theme}`;

  return (
    <div className="screen game">
      <header className="topbar">
        {mode.kind !== 'daily' ? (
          <button className="text-btn" onClick={nav.daily}>
            {training ? 'Skip' : 'Today'}
          </button>
        ) : IS_WEB ? (
          <span className="icon-spacer" />
        ) : (
          <button
            className="icon-btn"
            aria-label="Close"
            onClick={(e) => exitExpandedMode(e.nativeEvent)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </button>
        )}
        <div className="title-block">
          <div className="eyebrow">{eyebrow}</div>
          <div className="title">Daily Collision</div>
        </div>
        <button
          className="icon-btn"
          aria-label="How to play"
          onClick={() => setSheet('help')}
        >
          ?
        </button>
      </header>

      <div className="statusbar">
        <span className="pill">
          <b>
            {active.length}/{nTracks}
          </b>{' '}
          tracks
        </span>
        {showLives && (
          <AttemptDots strikes={progress.strikes} max={MAX_STRIKES} />
        )}
        {!training && <LevelDots level={puzzle.level} />}
      </div>
      {IS_WEB && !training && (
        <div className="sim-note">
          Simulated event · the LHC is in Long Shutdown 3
        </div>
      )}

      {training && !progress.done && (
        <div className="lesson-card" role="note">
          {mode.lesson.text}
        </div>
      )}
      <main className={`board-wrap ${shake ? 'shake' : ''}`}>
        <Detector
          puzzle={puzzle}
          tracks={layersToDraw}
          selected={selected}
          usedHits={usedHits}
          missing={flash.missing}
          onPointer={onPointer}
          animateIn
          fx={fx}
          shock={shock}
          scanning={scanning}
          className={`${progress.done ? 'done' : ''} ${celebrate ? 'celebrate' : ''} ${scanning ? 'scanning' : ''}`}
          ariaLabel={`Event display: ${puzzle.hits.length} dots, find ${nTracks} tracks`}
        />
        {coach && <div className="coach">{coach}</div>}
        {caption && (
          <div
            key={caption.id}
            className={`fx-caption ${caption.bad ? 'bad' : ''}`}
            aria-hidden="true"
          >
            {caption.text}
          </div>
        )}
        <div className="sr-only" aria-live="polite">
          {toast ?? caption?.text ?? ''}
        </div>
        {toast && (
          <div className="toast" aria-hidden="true">
            {toast}
          </div>
        )}
      </main>

      {!progress.done ? (
        <footer className="actions">
          <button
            className="btn ghost-btn"
            disabled={placed.length === 0 || busy}
            onClick={() => {
              setPlaced([]);
              setSelected(null);
            }}
          >
            Clear
          </button>
          {!training && (
            <button
              className="btn ghost-btn"
              disabled={progress.hintUsed || busy || remaining <= 1}
              onClick={() => void askHint()}
              title="Reveal one real track (once per event)"
            >
              Hint
            </button>
          )}
          <button
            className={`btn primary ${active.length === nTracks ? 'ready' : ''}`}
            disabled={placed.length === 0 || busy}
            onClick={() => void submit()}
          >
            {busy ? 'Checking…' : checkLabel}
          </button>
        </footer>
      ) : (
        <footer className="actions">
          <button className="btn primary" onClick={() => setShowResult(true)}>
            See results
          </button>
        </footer>
      )}

      {showResult && progress.done && mode.kind !== 'daily' && (
        <SessionDone
          mode={mode}
          progress={progress}
          nav={nav}
          onClose={() => setShowResult(false)}
          onLevels={() => setSheet('practice')}
        />
      )}
      {showResult && progress.done && mode.kind === 'daily' && (
        <Result
          onPractice={() => setSheet('practice')}
          initial={initial}
          progress={progress}
          solution={solution ?? []}
          stats={stats}
          user={user}
          onClose={() => setShowResult(false)}
          onBoard={() => setSheet('board')}
          say={say}
        />
      )}
      {IS_WEB && (
        <footer className="credit">
          © 2026 {AUTHOR} ·{' '}
          <a href={REPO_URL} target="_blank" rel="noopener">
            GPL-3.0
          </a>
        </footer>
      )}
      {sheet === 'help' && (
        <Help
          nTracks={nTracks}
          onClose={() => setSheet('none')}
          onTraining={nav.training}
          onPractice={() => setSheet('practice')}
        />
      )}
      {sheet === 'practice' && (
        <PracticePicker
          onPick={nav.practice}
          onTraining={nav.training}
          onClose={() => setSheet('none')}
        />
      )}
      {sheet === 'board' && <Leaderboard onClose={() => setSheet('none')} />}
    </div>
  );
}

// ------------------------------------------------------------------ result

export function Result({
  onPractice,
  initial,
  progress,
  solution,
  stats,
  user,
  onClose,
  onBoard,
  say,
}: {
  initial: InitResponse;
  progress: Progress;
  solution: Particle[];
  stats: DayStats | null;
  user: UserSummary;
  onClose: () => void;
  onBoard: () => void;
  say: (m: string) => void;
  onPractice: () => void;
}) {
  const { puzzle } = initial;
  const [message, setMessage] = useState('');
  const [commenting, setCommenting] = useState(false);
  const [commented, setCommented] = useState(false);
  const [joined, setJoined] = useState(false);
  const [countdown, setCountdown] = useState(untilNextEvent());

  useEffect(() => {
    const id = window.setInterval(() => setCountdown(untilNextEvent()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const grid = progress.rows
    .map((r) => r.map((ok) => (ok ? '🟩' : '🟥')).join(''))
    .join('\n');
  const headline = progress.solved
    ? progress.strikes === 0
      ? 'Clean reconstruction!'
      : 'Event reconstructed'
    : 'The event got away';
  const score = progress.solved ? `${progress.strikes}` : 'X';

  const golden = solution.filter((p) => p.golden);
  const total = stats ? stats.dist.reduce((a, b) => a + b, 0) : 0;
  const maxBar = stats ? Math.max(1, ...stats.dist) : 1;

  const [shareLabel, setShareLabel] = useState('Share');
  const flashShare = (label: string) => {
    setShareLabel(label);
    window.setTimeout(() => setShareLabel('Share'), 2200);
  };
  const share = async () => {
    const summary = `Daily Collision #${puzzle.number} · ${puzzle.theme}\n${grid}\n${
      progress.solved
        ? `${progress.strikes} ghost${progress.strikes === 1 ? '' : 's'}`
        : 'Event lost'
    }${progress.seconds ? ` · ${formatTime(progress.seconds)}` : ''}`;
    const text = IS_WEB ? `${summary}\n${WEB_URL}` : summary;
    try {
      await showShareSheet({ title: 'Daily Collision', text });
      flashShare(IS_WEB ? 'Shared' : 'Link ready');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      flashShare(
        (await copyText(text)) ? 'Copied to clipboard' : 'Could not share'
      );
    }
  };

  const comment = async () => {
    setCommenting(true);
    try {
      const res = await api.comment(message);
      setCommented(true);
      say(res.message);
    } catch (e) {
      say(e instanceof Error ? e.message : 'Could not comment');
    } finally {
      setCommenting(false);
    }
  };

  const join = async () => {
    try {
      const res = await api.subscribe();
      setJoined(true);
      say(res.message);
    } catch (e) {
      say(e instanceof Error ? e.message : 'Could not join');
    }
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <section
        className="sheet result"
        onClick={(e) => e.stopPropagation()}
        aria-label="Results"
      >
        <button
          className="sheet-close"
          aria-label="Close results"
          onClick={onClose}
        >
          ×
        </button>
        <div className="eyebrow">
          #{puzzle.number} · {puzzle.theme}
        </div>
        <h2 className={progress.solved ? 'win' : 'lose'}>{headline}</h2>

        <div className="result-row">
          <pre className="grid" aria-label="Your attempts">
            {grid}
          </pre>
          <div className="numbers">
            <div>
              <b>{score}</b>
              <span>ghosts</span>
            </div>
            {progress.seconds !== null && (
              <div>
                <b>{formatTime(progress.seconds)}</b>
                <span>time</span>
              </div>
            )}
            {user.loggedIn && (
              <div>
                <b>{user.streak}</b>
                <span>day streak</span>
              </div>
            )}
          </div>
        </div>

        <div className="particles">
          {solution.map((p) => (
            <span
              key={trackKey(p.track)}
              className={`chip ${p.golden ? 'gold' : ''}`}
              title={p.name}
            >
              {p.symbol} <small>{p.pt} GeV</small>
            </span>
          ))}
        </div>
        {golden.length > 0 && (
          <p className="small muted">
            The{' '}
            {golden.length === 1
              ? 'gold track is a muon'
              : `${golden.length} gold tracks are muons`}
            : stiff, fast and straight. That is what a trigger looks for.
          </p>
        )}

        {stats && total > 0 && (
          <div className="community">
            <div className="section-title">
              {stats.players} {stats.players === 1 ? 'player' : 'players'} ·
              ghosts checked
            </div>
            <div className="bars">
              {(['0', '1', '2', 'X'] as const).map((label, i) => (
                <div className="bar" key={label}>
                  <span>{label}</span>
                  <div className="track">
                    <div
                      className="fill"
                      style={{
                        width: `${(100 * (stats.dist[i] ?? 0)) / maxBar}%`,
                      }}
                    />
                  </div>
                  <em>{Math.round((100 * (stats.dist[i] ?? 0)) / total)}%</em>
                </div>
              ))}
            </div>
            {stats.topGhost && stats.topGhost.pct > 0 && (
              <p className="small">
                <span className="ghost-swatch" /> {stats.topGhost.pct}% of
                players fell for the dashed red ghost on the board.
              </p>
            )}
          </div>
        )}

        {user.loggedIn ? (
          <p className="small muted">
            {IS_WEB ? 'Your rank' : 'Your flair'}: <b>{user.rank}</b>
            {user.nextRank
              ? ` · ${user.nextRank.at - user.solved} more solve(s) to ${user.nextRank.title}`
              : ''}
          </p>
        ) : (
          <p className="small">
            <button className="link" onClick={() => showLoginPrompt()}>
              Log in
            </button>{' '}
            to keep a streak and earn a flair rank.
          </p>
        )}

        {user.loggedIn && !commented && !IS_WEB && (
          <div className="comment-box">
            <input
              value={message}
              maxLength={300}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Add a thought (optional)"
              aria-label="Optional message"
            />
            <button
              className="btn"
              disabled={commenting}
              onClick={() => void comment()}
            >
              {commenting ? 'Posting…' : 'Comment my result'}
            </button>
          </div>
        )}

        <div className="result-actions">
          <button className="btn primary" onClick={onPractice}>
            Practice more
          </button>
          <button className="btn ghost-btn" onClick={() => void share()}>
            {shareLabel}
          </button>
          {IS_WEB ? (
            <a
              className="btn ghost-btn"
              href={REPO_URL}
              target="_blank"
              rel="noopener"
            >
              Source code
            </a>
          ) : (
            <button className="btn ghost-btn" onClick={onBoard}>
              Leaderboard
            </button>
          )}
          {IS_WEB && puzzle.number > 1 && (
            <a
              className="btn ghost-btn"
              href={`?date=${addDays(puzzle.date, -1)}`}
            >
              Previous event
            </a>
          )}
          {IS_WEB && !initial.isToday && (
            <a className="btn ghost-btn" href="./">
              Today’s event
            </a>
          )}
          {user.loggedIn && !joined && initial.subreddit && (
            <button className="btn ghost-btn" onClick={() => void join()}>
              Join r/{initial.subreddit}
            </button>
          )}
        </div>

        <p className="next">
          {initial.isToday
            ? 'Next event in'
            : 'Today’s event is live. A new one in'}{' '}
          <b>{countdown}</b>
        </p>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ help

/** A tiny drawing for the help steps. */
function MiniBoard({ kind }: { kind: 'dots' | 'curve' | 'ghost' }) {
  const ring = [10, 17, 24, 31, 38];
  const pt = (r: number, deg: number) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return [r * Math.cos(a), r * Math.sin(a)] as const;
  };
  const path = (start: number, bend: number) =>
    ring.map((r, i) => pt(r, start + bend * i));
  const tracks =
    kind === 'dots'
      ? [path(40, 0)]
      : kind === 'curve'
        ? [path(30, 14), path(200, -14)]
        : [path(20, 14), path(110, -14)];
  const ghost = kind === 'ghost' ? path(64, 0) : null;
  const line = (pts: (readonly [number, number])[]) =>
    `M0,0 L${pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' L')}`;
  return (
    <svg className="mini" viewBox="-44 -44 88 88" aria-hidden="true">
      {ring.map((r) => (
        <circle key={r} r={r} className="mini-ring" />
      ))}
      {ghost && <path d={line(ghost)} className="mini-ghost" />}
      {tracks.map((t, i) => (
        <path key={i} d={line(t)} className="mini-track" />
      ))}
      {[...tracks, ...(ghost ? [ghost] : [])].flat().map(([x, y], i) => (
        <rect
          key={i}
          x={x - 1.8}
          y={y - 1.8}
          width="3.6"
          height="3.6"
          rx="0.8"
          className="mini-dot"
        />
      ))}
      <circle r="3" className="mini-core" />
    </svg>
  );
}

export function Help({
  nTracks,
  onClose,
  onTraining,
  onPractice,
}: {
  nTracks: number;
  onClose: () => void;
  onTraining: () => void;
  onPractice: () => void;
}) {
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <section
        className="sheet"
        onClick={(e) => e.stopPropagation()}
        aria-label="How to play"
      >
        <button className="sheet-close" aria-label="Close" onClick={onClose}>
          ×
        </button>
        <h2>How to play</h2>
        <ol className="steps">
          <li>
            <MiniBoard kind="dots" />
            <div>
              <b>Connect the dots.</b> Two particles collided in the centre.
              Each piece that flew out left one <b className="hit-word">dot</b>{' '}
              on every ring. Tap two dots to draw its track.
            </div>
          </li>
          <li>
            <MiniBoard kind="curve" />
            <div>
              <b>Tracks curve evenly.</b> A track moves the same amount from
              ring to ring. Tap a dot and dashed lines show every track that
              fits.
            </div>
          </li>
          <li>
            <MiniBoard kind="ghost" />
            <div>
              <b>Watch for ghosts.</b> Some dots line up by accident. Today
              there are exactly {nTracks} real tracks and they never share a
              dot, so only one set fits.
            </div>
          </li>
        </ol>
        <p className="small">
          Drawing is free. <b>Check</b> locks real tracks in green; each check
          that holds a <b className="ghost-word">ghost</b> costs one of your{' '}
          {MAX_STRIKES} lives. One hint per event.
        </p>
        <div className="result-actions">
          <button className="btn ghost-btn" onClick={onTraining}>
            Replay training
          </button>
          <button className="btn ghost-btn" onClick={onPractice}>
            Practice levels
          </button>
        </div>
        <p className="small muted">
          A new event every day at 00:00 UTC. Monday is gentle; Higgs Sunday is
          not.
        </p>
        <hr />
        <p className="small muted">
          This is how physicists at CERN rebuild what happened in a collision:
          real software joins dots like these forty million times a second. The
          LHC has been in Long Shutdown 3 since June 2026, so every event here
          is simulated.
        </p>
        <p className="small muted">
          Made by{' '}
          <button className="link" onClick={() => navigateTo(AUTHOR_URL)}>
            {AUTHOR}
          </button>
          , a computing infrastructure engineer who keeps an LHC experiment’s
          data-acquisition cluster running. Fan project: not affiliated with or
          endorsed by CERN.{' '}
          <button className="link" onClick={() => navigateTo(REPO_URL)}>
            Source code (GPL-3.0)
          </button>
        </p>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ practice

export function PracticePicker({
  onPick,
  onTraining,
  onClose,
}: {
  onPick: (level: number) => void;
  onTraining: () => void;
  onClose: () => void;
}) {
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <section
        className="sheet"
        onClick={(e) => e.stopPropagation()}
        aria-label="Practice"
      >
        <button className="sheet-close" aria-label="Close" onClick={onClose}>
          ×
        </button>
        <h2>Practice</h2>
        <p className="small muted">
          Endless extra events. They don’t touch your streak or the leaderboard.
        </p>
        <div className="levels">
          {LEVELS.map((lv, i) => (
            <button
              key={lv.name}
              className="level-btn"
              onClick={() => onPick(i)}
            >
              <span className="level-name">{lv.name}</span>
              <span className="level-note">{lv.note}</span>
              <LevelDots level={[1, 3, 5][i] ?? 1} />
            </button>
          ))}
        </div>
        <button className="link" onClick={onTraining}>
          Replay the training
        </button>
      </section>
    </div>
  );
}

export function SessionDone({
  mode,
  progress,
  nav,
  onClose,
  onLevels,
}: {
  mode: Mode;
  progress: Progress;
  nav: Nav;
  onClose: () => void;
  onLevels: () => void;
}) {
  const last = mode.kind === 'training' && mode.step === LESSONS.length - 1;
  const headline = !progress.solved
    ? 'The event got away'
    : mode.kind === 'training'
      ? last
        ? 'Training complete!'
        : 'Nice!'
      : progress.strikes === 0
        ? 'Clean reconstruction!'
        : 'Event reconstructed';
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <section
        className="sheet result"
        onClick={(e) => e.stopPropagation()}
        aria-label="Results"
      >
        <button className="sheet-close" aria-label="Close" onClick={onClose}>
          ×
        </button>
        <div className="eyebrow">
          {mode.kind === 'training'
            ? `Training ${mode.step + 1}/${LESSONS.length}`
            : `Practice · ${LEVELS[mode.kind === 'practice' ? mode.level : 0]?.name}`}
        </div>
        <h2 className={progress.solved ? 'win' : 'lose'}>{headline}</h2>
        {mode.kind === 'training' ? (
          <p>{progress.solved ? mode.lesson.done : 'Try it once more.'}</p>
        ) : (
          <p className="small muted">
            {progress.strikes} ghost{progress.strikes === 1 ? '' : 's'} checked
            {progress.seconds ? ` · ${formatTime(progress.seconds)}` : ''}
          </p>
        )}
        <div className="result-actions">
          {mode.kind === 'training' ? (
            progress.solved ? (
              <button className="btn primary" onClick={nav.next}>
                {last ? 'Play today’s event' : 'Next lesson'}
              </button>
            ) : (
              <button className="btn primary" onClick={nav.retry}>
                Try again
              </button>
            )
          ) : (
            <>
              <button className="btn primary" onClick={nav.next}>
                Another one
              </button>
              <button className="btn ghost-btn" onClick={onLevels}>
                Change level
              </button>
              <button className="btn ghost-btn" onClick={nav.daily}>
                Today’s event
              </button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ leaderboard

export function Leaderboard({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api
      .leaderboard()
      .then(setData)
      .catch((e: unknown) =>
        setErr(e instanceof Error ? e.message : 'Could not load')
      );
  }, []);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <section
        className="sheet"
        onClick={(e) => e.stopPropagation()}
        aria-label="Leaderboard"
      >
        <button className="sheet-close" aria-label="Close" onClick={onClose}>
          ×
        </button>
        <h2>Today’s shift log</h2>
        <p className="small muted">Fewest ghosts first, then fastest time.</p>
        {err && <p className="muted">{err}</p>}
        {!data && !err && <div className="loader small" />}
        {data && data.top.length === 0 && (
          <p className="muted">No one has reconstructed this event yet.</p>
        )}
        {data && data.top.length > 0 && (
          <ol className="lb">
            {data.top.map((r) => (
              <li key={r.name} className={data.me?.name === r.name ? 'me' : ''}>
                <span className="rank">{r.rank}</span>
                <span className="name">u/{r.name}</span>
                <span className="tries">
                  {r.strikes === 0 ? 'clean' : `${r.strikes}👻`}
                </span>
                <span className="time">{formatTime(r.seconds)}</span>
              </li>
            ))}
          </ol>
        )}
        {data?.me && data.me.rank > 10 && (
          <p className="small">
            You: #{data.me.rank} of {data.total} · {data.me.strikes} ghosts ·{' '}
            {formatTime(data.me.seconds)}
          </p>
        )}
      </section>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
