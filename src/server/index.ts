import { serve } from '@hono/node-server';
import { context, createServer, getServerPort, reddit, redis } from '@devvit/web/server';
import type { UiResponse } from '@devvit/web/shared';
import { Hono } from 'hono';
import { createApi } from './api.js';

const app = new Hono();
app.route('/api', createApi({
  kv: redis,
  now: () => Date.now(),
  // Reddit sets this on every request; the browser cannot choose it.
  user: () => (context.userId && context.username ? { id: context.userId, name: context.username } : null),
}));

/** Moderator menu. Only Reddit can reach /internal. */
app.post('/internal/menu/create-post', async (c) => {
  try {
    const post = await reddit.submitCustomPost({
      subredditName: context.subredditName,
      title: 'PromptPunks Autochess: merge, battle, outlast',
      entry: 'default',
      textFallback: { text: 'PromptPunks Autochess is a quick merge-and-battle game with a new challenge every day. Open this post in the Reddit app or on reddit.com to play.' },
      styles: { backgroundColor: '#130A22FF', backgroundColorDark: '#130A22FF' },
    });
    return c.json<UiResponse>({ navigateTo: post });
  } catch (e) {
    console.error('could not create the post', e);
    return c.json<UiResponse>({ showToast: 'The post could not be created. Try again in a moment.' });
  }
});

serve({ fetch: app.fetch, createServer, port: getServerPort() });
