/* global __DC_WEB__ */
/*
 * Daily Collision: which build is running.
 * Copyright (C) 2026 Brando Marzio Sabatini. Licensed under GPL-3.0-or-later.
 */
export const IS_WEB: boolean = typeof __DC_WEB__ !== 'undefined' && __DC_WEB__;

export const AUTHOR = 'Brando Marzio Sabatini';
export const AUTHOR_URL = 'https://www.linkedin.com/in/brandosabatini/';
export const REPO_URL = 'https://github.com/brandosabatini/daily-collision';
export const WEB_URL = 'https://brandosabatini.github.io/daily-collision/';

/** Copies text, with a fallback for browsers without the async clipboard. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let ok: boolean;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}
