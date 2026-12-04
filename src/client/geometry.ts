/*
 * Daily Collision: drawing the detector.
 * Copyright (C) 2026 Brando Marzio Sabatini. Licensed under GPL-3.0-or-later.
 */
import type { Hit, Track } from '../shared/puzzle';

export const R0 = 27;
export const DR = 15.5;
export const CALO_IN = 92.5;
export const CALO_OUT = 99;

export const layerRadius = (l: number): number => R0 + l * DR;

export const sectorAngle = (s: number, sectors: number): number =>
  -Math.PI / 2 + (2 * Math.PI * (s + 0.5)) / sectors;

export function hitXY(h: Hit, sectors: number): [number, number] {
  const r = layerRadius(h.l);
  const a = sectorAngle(h.s, sectors);
  return [r * Math.cos(a), r * Math.sin(a)];
}

/**
 * A track as an SVG path: it starts at the collision point and bends at a
 * constant rate, passing through the centre of each of its hits.
 */
export function trackPath(
  t: Track,
  layers: number,
  sectors: number,
  extend = 0
): string {
  const step = (2 * Math.PI) / sectors;
  const a0 = sectorAngle(t.a, sectors);
  const rEnd = layerRadius(layers - 1) + extend;
  const pts: string[] = [];
  const n = 48;
  for (let i = 0; i <= n; i++) {
    const r = (rEnd * i) / n;
    const ang = a0 + (t.k * step * (r - R0)) / DR;
    // fade in the spiral near the vertex so every track starts at (0, 0)
    const rr = r;
    pts.push(
      `${(rr * Math.cos(ang)).toFixed(2)},${(rr * Math.sin(ang)).toFixed(2)}`
    );
  }
  return `M${pts.join(' L')}`;
}

/** Annular sector, used for silicon modules and calorimeter cells. */
export function wedgePath(
  r1: number,
  r2: number,
  a1: number,
  a2: number
): string {
  const p = (r: number, a: number) =>
    `${(r * Math.cos(a)).toFixed(2)},${(r * Math.sin(a)).toFixed(2)}`;
  const large = a2 - a1 > Math.PI ? 1 : 0;
  return `M${p(r1, a1)} L${p(r2, a1)} A${r2},${r2} 0 ${large} 1 ${p(r2, a2)} L${p(r1, a2)} A${r1},${r1} 0 ${large} 0 ${p(r1, a1)} Z`;
}

export function nearestHit(
  hits: Hit[],
  sectors: number,
  x: number,
  y: number,
  maxDist: number
): Hit | null {
  let best: Hit | null = null;
  let bestD = maxDist * maxDist;
  for (const h of hits) {
    const [hx, hy] = hitXY(h, sectors);
    const d = (hx - x) ** 2 + (hy - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = h;
    }
  }
  return best;
}
