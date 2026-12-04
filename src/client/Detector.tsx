/*
 * Daily Collision: the event display.
 * Copyright (C) 2026 Brando Marzio Sabatini. Licensed under GPL-3.0-or-later.
 */
import {
  useEffect,
  useMemo,
  useRef,
  type PointerEvent as ReactPointerEvent,
} from 'react';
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
  DR,
  hitXY,
  R0,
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

/** A short-lived light effect: a particle running out along a track. */
export type Fx = {
  id: number;
  kind: 'placed' | 'real' | 'golden' | 'ghost';
  track: Track;
  delay?: number;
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
  /** Particles to fire along tracks. */
  fx?: Fx[];
  /** Changing this number fires a shock wave from the vertex. */
  shock?: number;
  /** The trigger sweep runs while a check is in flight. */
  scanning?: boolean;
};

/** Angle where a track meets the calorimeter. */
function caloAngle(t: Track, sectors: number): number {
  const step = (2 * Math.PI) / sectors;
  return sectorAngle(t.a, sectors) + (t.k * step * (CALO_IN - R0)) / DR;
}

const SWEEP = [0.34, 0.2, 0.12, 0.07, 0.04, 0.02];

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
  fx = [],
  shock = 0,
  scanning = false,
}: Props) {
  const { layers, sectors, hits } = puzzle;

  const modules = useMemo(() => {
    const out: { d: string; l: number }[] = [];
    const gap = 0.012;
    for (let l = 0; l < layers; l++) {
      const r = layerRadius(l);
      for (let s = 0; s < sectors; s++) {
        const a1 = sectorAngle(s, sectors) - Math.PI / sectors + gap;
        const a2 = sectorAngle(s, sectors) + Math.PI / sectors - gap;
        out.push({ d: wedgePath(r - 1.6, r + 1.6, a1, a2), l });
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
        <radialGradient id="dc-bloom" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.5" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <filter id="dc-soft" x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="0.9" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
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
        {modules.map((m, i) => (
          <path key={i} d={m.d} style={{ animationDelay: `${m.l * 70}ms` }} />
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
      <g key={`shock-${shock}`} className="dc-shock" aria-hidden="true">
        <circle r="10" className="dc-shock-ring" />
        <circle r="10" className="dc-shock-ring late" />
        <circle r="16" fill="url(#dc-core)" className="dc-shock-core" />
      </g>
      {scanning && (
        <g className="dc-scan" aria-hidden="true">
          {SWEEP.map((o, i) => (
            <path
              key={i}
              d={wedgePath(6, CALO_OUT, -0.09 * (i + 1), -0.09 * i)}
              style={{ opacity: o }}
            />
          ))}
          <line x1="6" y1="0" x2={CALO_OUT} y2="0" />
        </g>
      )}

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

      <g className="dc-fx" aria-hidden="true">
        {fx.map((f) => (
          <Comet key={f.id} fx={f} layers={layers} sectors={sectors} />
        ))}
      </g>

      <g className="dc-hits" filter="url(#dc-soft)">
        {hits.map((h, i) => {
          const [x, y] = hitXY(h, sectors);
          const k = hitKey(h.l, h.s);
          const owner = trackHitKeys.get(k);
          const isSel =
            selected !== null && selected.l === h.l && selected.s === h.s;
          const used = usedHits?.has(k) ?? false;
          return (
            <g key={k} transform={`translate(${x.toFixed(2)} ${y.toFixed(2)})`}>
              {isSel && (
                <>
                  <circle r="9" fill="url(#dc-bloom)" />
                  <circle r="5.2" className="dc-sel-ring" />
                </>
              )}
              <rect
                x="-1.9"
                y="-1.9"
                width="3.8"
                height="3.8"
                rx="0.8"
                className={`dc-hit ${owner ? `on-${owner}` : ''} ${used && !owner ? 'used' : ''} ${isSel ? 'sel' : ''}`}
                style={
                  animateIn
                    ? {
                        animationDelay: `${260 + h.l * 110 + ((h.s * 7 + i) % 5) * 12}ms`,
                      }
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

/** A particle that runs out along a track and lights the calorimeter. */
function Comet({
  fx,
  layers,
  sectors,
}: {
  fx: Fx;
  layers: number;
  sectors: number;
}) {
  const dot = useRef<SVGCircleElement>(null);
  const ghost = fx.kind === 'ghost';
  const delay = fx.delay ?? 0;
  const dur = ghost ? 520 : 620;
  const d = trackPath(
    fx.track,
    layers,
    sectors,
    CALO_IN - layerRadius(layers - 1)
  );

  useEffect(() => {
    // SMIL times are relative to the document, so start the motion by hand
    const anim = dot.current?.querySelector('animateMotion') as
      (SVGElement & { beginElementAt?: (s: number) => void }) | null;
    anim?.beginElementAt?.(delay / 1000);
  }, [delay]);

  const a = caloAngle(fx.track, sectors);
  const w = (Math.PI / sectors) * 1.6;
  return (
    <g className={`dc-comet dc-comet-${fx.kind}`}>
      <path
        d={d}
        className="dc-trail"
        style={{ animationDelay: `${delay}ms` }}
      />
      <g className="dc-dot" style={{ animationDelay: `${delay}ms` }}>
        <circle ref={dot} r={ghost ? 1.5 : 1.9} filter="url(#dc-soft)">
          <animateMotion
            begin="indefinite"
            dur={`${dur}ms`}
            fill="freeze"
            path={d}
            calcMode="spline"
            keyPoints={ghost ? '0;0.62' : '0;1'}
            keyTimes="0;1"
            keySplines="0.3 0 0.6 1"
          />
        </circle>
      </g>
      {!ghost && (
        <path
          className="dc-burst"
          d={wedgePath(CALO_IN - 1, CALO_OUT + 1, a - w, a + w)}
          style={{ animationDelay: `${delay + dur - 60}ms` }}
        />
      )}
    </g>
  );
}
