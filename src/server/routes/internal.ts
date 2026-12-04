/*
 * Daily Collision: menu actions, triggers and the daily scheduler.
 * Copyright (C) 2026 Brando Marzio Sabatini. Licensed under GPL-3.0-or-later.
 */
import { Hono } from 'hono';
import type { UiResponse, TriggerResponse } from '@devvit/web/shared';
import type { TaskResponse } from '@devvit/web/server';
import { createDailyPost, subredditUrl } from '../core/post';
import { today } from '../core/game';

export const internal = new Hono();

// Moderator menu: post today's event now (or open it if it exists).
internal.post('/menu/post-today', async (c) => {
  try {
    const { id, created } = await createDailyPost(today());
    return c.json<UiResponse>({
      showToast: created
        ? 'Today’s event is live'
        : 'Today’s event already exists, opening it',
      navigateTo: subredditUrl(id),
    });
  } catch (err) {
    console.error('post-today failed', err);
    return c.json<UiResponse>({ showToast: 'Could not create the post' }, 400);
  }
});

// Moderator menu: post a fresh copy of today's event (for demos).
internal.post('/menu/post-demo', async (c) => {
  try {
    const { id } = await createDailyPost(today(), true);
    return c.json<UiResponse>({
      showToast: 'Demo post created',
      navigateTo: subredditUrl(id),
    });
  } catch (err) {
    console.error('post-demo failed', err);
    return c.json<UiResponse>({ showToast: 'Could not create the post' }, 400);
  }
});

internal.post('/triggers/on-app-install', async (c) => {
  try {
    const { id } = await createDailyPost(today());
    return c.json<TriggerResponse>({
      status: 'success',
      message: `Daily Collision installed, post ${id}`,
    });
  } catch (err) {
    console.error('install post failed', err);
    return c.json<TriggerResponse>(
      { status: 'error', message: 'Failed to create the first post' },
      400
    );
  }
});

// Runs at 00:00 UTC every day: a new event, a new post.
internal.post('/scheduler/daily-post', async (c) => {
  try {
    const { id, created } = await createDailyPost(today());
    console.log(`daily post ${created ? 'created' : 'already there'}: ${id}`);
  } catch (err) {
    console.error('daily post failed', err);
  }
  return c.json<TaskResponse>({ status: 'ok' });
});
