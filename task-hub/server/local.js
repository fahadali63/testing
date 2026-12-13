// Run Task Hub on your own machine: node server/local.js (or npm start)
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import api from './app.js';
import * as g from './google.js';
import { startSyncLoop } from './pinboard/index.js';

const PORT = Number(process.env.PORT || 4000);
const root = new Hono();
root.route('/', api);
root.use('/*', serveStatic({ root: './public' }));

serve({ fetch: root.fetch, port: PORT }, () => {
  console.log(`Task Hub running at http://localhost:${PORT}`);
  if (!g.isConfigured()) console.log('Google is not set up yet. See README.md > Google setup.');
  startSyncLoop();
});
