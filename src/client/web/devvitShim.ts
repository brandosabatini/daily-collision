/*
 * Daily Collision: stand-ins for @devvit/web/client in the web build.
 * Copyright (C) 2026 Brando Marzio Sabatini. Licensed under GPL-3.0-or-later.
 */
export const context = {
  username: undefined,
  postId: undefined,
  subredditName: undefined,
};

export function requestExpandedMode(_event: MouseEvent, _entry: string): void {
  // the web build is always full screen
}

export function exitExpandedMode(_event: MouseEvent): void {
  // nothing to exit
}

export function showLoginPrompt(): void {
  // no Reddit login on the web
}

export function navigateTo(url: string): void {
  window.open(url, '_blank', 'noopener');
}

export async function showShareSheet(opts: {
  title?: string;
  text?: string;
}): Promise<void> {
  if (navigator.share) {
    await navigator.share({ title: opts.title ?? '', text: opts.text ?? '' });
    return;
  }
  throw new Error('no share sheet');
}

export function showToast(_text: string): void {
  // the game shows its own toasts
}
