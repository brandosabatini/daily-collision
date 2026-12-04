/*
 * Daily Collision: small shared UI pieces.
 * Copyright (C) 2026 Brando Marzio Sabatini. Licensed under GPL-3.0-or-later.
 */
export function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Time until the next 00:00 UTC, as h:mm:ss. */
export function untilNextEvent(now = Date.now()): string {
  const next = new Date(now);
  next.setUTCHours(24, 0, 0, 0);
  const s = Math.max(0, Math.floor((next.getTime() - now) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function LevelDots({ level }: { level: number }) {
  return (
    <span
      className="level"
      aria-label={`Difficulty ${level} of 5`}
      title={`Difficulty ${level} of 5`}
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <i key={i} className={i <= level ? 'on' : ''} />
      ))}
    </span>
  );
}

/** Lives: one per ghost the player may check before the event is lost. */
export function AttemptDots({
  strikes,
  max,
}: {
  strikes: number;
  max: number;
}) {
  return (
    <span
      className="tries"
      aria-label={`${max - strikes} of ${max} lives left`}
      title="Lives"
    >
      {Array.from({ length: max }, (_, i) => (
        <i key={i} className={i < max - strikes ? 'live' : 'used'} />
      ))}
    </span>
  );
}
