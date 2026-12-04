/*
 * Daily Collision: server entry point.
 * Copyright (C) 2026 Brando Marzio Sabatini. Licensed under GPL-3.0-or-later.
 */
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { createServer, getServerPort } from '@devvit/web/server';
import { api } from './routes/api';
import { internal } from './routes/internal';

const app = new Hono();
app.route('/api', api);
app.route('/internal', internal);

serve({ fetch: app.fetch, createServer, port: getServerPort() });
