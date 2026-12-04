/*
 * Daily Collision: the event display.
 * Copyright (C) 2026 Brando Marzio Sabatini. Licensed under GPL-3.0-or-later.
 */
import { useMemo, type PointerEvent as ReactPointerEvent } from 'react';
import {
  hitKey,
  trackHits,
  trackKey,
  type Hit,
  type PublicPuzzle,
  type Track,
} from '../shared/puzzle';
import {
  CALO_IN,
  CALO_OUT,
  hitXY,
  layerRadius,
  sectorAngle,
  trackPath,
  wedgePath,
} from './geometry';

export type TrackLayer = {
  track: Track;
  kind:
    | 'placed'
    | 'real'
    | 'ghost'
    | 'preview'
    | 'hint'
    | 'golden'
    | 'missing'
    | 'trap';
  label?: string;
};

type Props = {
  puzzle: PublicPuzzle;
  tracks?: TrackLayer[];
  selected?: Hit | null;
  /** Hits drawn dimmer because a track already uses them. */
  usedHits?: Set<string>;
  /** Positions with no hit, flagged red for a moment. */
  missing?: Hit[];
  onPointer?: (x: number, y: number, phase: 'down' | 'up') => void;
  animateIn?: boolean;
  className?: string;
  ariaLabel?: string;
};

export function Detector({
  puzzle,
  tracks = [],
  selected = null,
  usedHits,
  missing = [],
  onPointer,
  animateIn = false,
  className,
  ariaLabel,
}: Props) {
  const { layers, sectors, hits } = puzzle;

  const modules = useMemo(() => {
    const out: string[] = [];
    const gap = 0.012;
    for (let l = 0; l < layers; l++) {
      const r = layerRadius(l);
      for (let s = 0; s < sectors; s++) {
        const a1 = sectorAngle(s, sectors) - Math.PI / sectors + gap;
        const a2 = sectorAngle(s, sectors) + Math.PI / sectors - gap;
        out.push(wedgePath(r - 1.6, r + 1.6, a1, a2));
      }
    }
    return out;
  }, [layers, sectors]);

  // Calorimeter towers light up where the outer layer has hits. It looks
  // like a real event display and gives away nothing the hits do not.
  const towers = useMemo(() => {
    const outer = hits.filter((h) => h.l === layers - 1);
    return outer.map((h) => {
      const a = sectorAngle(h.s, sectors);
      const w = Math.PI / sectors - 0.02;
      const height = 2.5 + ((h.s * 37 + puzzle.number * 11) % 5);
      return {
        key: h.s,
        d: wedgePath(
          CALO_IN,
          Math.min(CALO_OUT, CALO_IN + height),
          a - w,
          a + w
        ),
      };
    });
  }, [hits, layers, sectors, puzzle.number]);

  const handle = (
    e: ReactPointerEvent<SVGSVGElement>,
    phase: 'down' | 'up'
  ) => {
    if (!onPointer) return;
    const svg = e.currentTarget;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return;
    const p = pt.matrixTransform(ctm.inverse());
    onPointer(p.x, p.y, phase);
  };

  const trackHitKeys = useMemo(() => {
    const m = new Map<string, TrackLayer['kind']>();
    for (const t of tracks) {
      if (t.kind === 'preview' || t.kind === 'missing' || t.kind === 'trap')
        continue;
      for (const h of trackHits(t.track, layers, sectors))
        m.set(hitKey(h.l, h.s), t.kind);
    }
    return m;
  }, [tracks, layers, sectors]);

  const ordered = useMemo(() => {
    const order: Record<TrackLayer['kind'], number> = {
      trap: 0,
      preview: 1,
      missing: 2,
      ghost: 3,
      placed: 4,
      hint: 5,
      real: 6,
      golden: 7,
    };
    return [...tracks].sort((a, b) => order[a.kind] - order[b.kind]);
  }, [tracks]);

  return (
    <svg
      className={`detector ${animateIn ? 'animate-in' : ''} ${className ?? ''}`}
      viewBox="-101 -101 202 202"
      role="img"
      aria-label={ariaLabel ?? `Event display with ${hits.length} hits`}
      onPointerDown={(e) => handle(e, 'down')}
      onPointerUp={(e) => handle(e, 'up')}
    >
      <defs>
        <radialGradient id="dc-core" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="35%" stopColor="#ffd38a" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#ffd38a" stopOpacity="0" />
        </radialGradient>
        <filter id="dc-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="1.4" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      <circle r="100" className="dc-bg" />
      <g className="dc-modules">
        {modules.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
      <g className="dc-calo">
        <circle r={CALO_IN - 0.6} className="dc-calo-ring" />
        {towers.map((t) => (
          <path key={t.key} d={t.d} />
        ))}
      </g>
      <circle r="5" className="dc-beampipe" />
      <circle r="9" fill="url(#dc-core)" className="dc-vertex" />

      <g className="dc-tracks">
        {ordered.map((t) => (
          <path
            key={`${t.kind}-${trackKey(t.track)}`}
            d={trackPath(
              t.track,
              layers,
              sectors,
              t.kind === 'golden' || t.kind === 'real' ? 6 : 0
            )}
            className={`dc-track dc-${t.kind}`}
            filter={
              t.kind === 'real' || t.kind === 'golden' || t.kind === 'placed'
                ? 'url(#dc-glow)'
                : undefined
            }
          />
        ))}
      </g>

      <g className="dc-hits">
        {hits.map((h, i) => {
          const [x, y] = hitXY(h, sectors);
          const k = hitKey(h.l, h.s);
          const owner = trackHitKeys.get(k);
          const isSel =
            selected !== null && selected.l === h.l && selected.s === h.s;
          const used = usedHits?.has(k) ?? false;
          return (
            <g key={k} transform={`translate(${x.toFixed(2)} ${y.toFixed(2)})`}>
              {isSel && <circle r="5.2" className="dc-sel-ring" />}
              <rect
                x="-1.9"
                y="-1.9"
                width="3.8"
                height="3.8"
                rx="0.8"
                className={`dc-hit ${owner ? `on-${owner}` : ''} ${used && !owner ? 'used' : ''} ${isSel ? 'sel' : ''}`}
                style={
                  animateIn
                    ? { animationDelay: `${120 + i * 14}ms` }
                    : undefined
                }
              />
            </g>
          );
        })}
      </g>

      <g className="dc-missing">
        {missing.map((h) => {
          const [x, y] = hitXY(h, sectors);
          return (
            <g
              key={hitKey(h.l, h.s)}
              transform={`translate(${x.toFixed(2)} ${y.toFixed(2)})`}
            >
              <path d="M-2.4,-2.4 L2.4,2.4 M2.4,-2.4 L-2.4,2.4" />
            </g>
          );
        })}
      </g>

      <g className="dc-labels">
        {tracks
          .filter((t) => t.label)
          .map((t) => {
            const end = trackHits(t.track, layers, sectors)[layers - 1];
            if (!end) return null;
            const ang = sectorAngle(end.s, sectors);
            const r = CALO_IN - 7;
            const x = r * Math.cos(ang);
            const y = r * Math.sin(ang);
            return (
              <text
                key={`lbl-${trackKey(t.track)}`}
                x={x}
                y={y}
                className={`dc-label dc-label-${t.kind}`}
              >
                {t.label}
              </text>
            );
          })}
      </g>
    </svg>
  );
}
