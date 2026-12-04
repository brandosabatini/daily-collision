/*
 * Daily Collision: creating the daily post and its pinned comment.
 * Copyright (C) 2026 Brando Marzio Sabatini. Licensed under GPL-3.0-or-later.
 */
import { context, reddit, redis } from '@devvit/web/server';
import { generatePuzzle } from '../../shared/puzzle';
import { keys, today } from './game';

type T1 = `t1_${string}`;
type T3 = `t3_${string}`;

const isT1 = (id: string): id is T1 => id.startsWith('t1_');
const isT3 = (id: string): id is T3 => id.startsWith('t3_');

function prettyDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * Post the event for a date, once. Returns the existing post if the
 * date already has one, unless `force` is set.
 */
export async function createDailyPost(
  date = today(),
  force = false
): Promise<{ id: string; created: boolean }> {
  const existing = await redis.get(keys.dayPost(date));
  if (existing && !force) return { id: existing, created: false };

  const { puzzle } = generatePuzzle(date);
  const post = await reddit.submitCustomPost({
    title: `Daily Collision #${puzzle.number}: ${puzzle.theme} (${prettyDate(date)})`,
    entry: 'default',
    postData: { date },
    textFallback: {
      text:
        `Daily Collision #${puzzle.number}: ${puzzle.theme}. ` +
        `Reconstruct ${puzzle.nTracks} particle tracks from today's collision. ` +
        'Open this post in the Reddit app or on new Reddit to play.',
    },
  });
  await Promise.all([
    redis.set(keys.dayPost(date), post.id),
    redis.set(keys.postDate(post.id), date),
  ]);
  try {
    await ensurePinnedComment(post.id);
  } catch (err) {
    console.error('could not pin the results comment', err);
  }
  return { id: post.id, created: true };
}

/** One stickied comment per post that collects score-only replies. */
export async function ensurePinnedComment(postId: string): Promise<T1 | T3> {
  const stored = await redis.get(keys.pin(postId));
  if (stored && isT1(stored)) return stored;
  if (!isT3(postId)) throw new Error(`not a post id: ${postId}`);
  const comment = await reddit.submitComment({
    id: postId,
    text:
      '**Results thread.** Finished today’s event? Tap “Comment my result” in the game to reply here. ' +
      'Use the main thread to talk strategy, ghost tracks that fooled you, or physics questions.',
    runAs: 'APP',
  });
  await comment.distinguish(true);
  await redis.set(keys.pin(postId), comment.id);
  return comment.id;
}

export function subredditUrl(postId: string): string {
  return `https://reddit.com/r/${context.subredditName ?? ''}/comments/${postId.replace(/^t3_/, '')}`;
}

export { isT1, isT3 };
