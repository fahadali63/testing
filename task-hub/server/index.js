import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import * as g from './google.js';
import * as store from './store.js';
import * as pinboard from './pinboard/index.js';

const app = express();
const PORT = Number(process.env.PORT || 4000);
const root = path.dirname(fileURLToPath(import.meta.url));

app.use(express.json());
app.use(express.static(path.join(root, '..', 'public')));

const wrap = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((err) => {
    const status = err.status || (err.code === 401 ? 401 : 500);
    console.error(err.message);
    res.status(status).json({ error: err.message });
  });

// ---------- Google OAuth ----------
let oauthState = null;

app.get('/auth/google', (req, res) => {
  if (!g.isConfigured()) return res.status(400).send('Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env first.');
  oauthState = randomBytes(16).toString('hex');
  res.redirect(g.authUrl(oauthState));
});

app.get('/auth/google/callback', wrap(async (req, res) => {
  if (req.query.error) return res.redirect('/?google=denied');
  if (!req.query.state || req.query.state !== oauthState) return res.status(400).send('OAuth state mismatch. Try connecting again.');
  oauthState = null;
  const tokens = await g.handleCallback(String(req.query.code));
  let pinboardResult = '';
  const adapter = pinboard.getAdapter();
  if (adapter.connectWithGoogleIdToken && tokens.id_token) {
    try {
      await adapter.connectWithGoogleIdToken(tokens.id_token);
      pinboard.syncAll();
      pinboardResult = '&pinboard=connected';
    } catch (err) {
      console.error('Pinboard sign-in failed:', err.message);
      pinboardResult = '&pinboard=failed&reason=' + encodeURIComponent(err.message);
    }
  }
  res.redirect('/?google=connected' + pinboardResult);
}));

app.post('/auth/google/disconnect', (req, res) => {
  g.disconnect();
  res.json({ ok: true });
});

// ---------- API ----------
app.get('/api/status', wrap(async (req, res) => {
  const connected = g.isConnected();
  let profile = null;
  if (connected) profile = await g.getProfile().catch(() => null);
  res.json({ google: { configured: g.isConfigured(), connected, profile }, pinboard: pinboard.syncStatus() });
}));

// One call that feeds the whole dashboard. Each Google source fails on its own so one bad scope never blanks the page.
app.get('/api/dashboard', wrap(async (req, res) => {
  const connected = g.isConnected();
  const settle = async (fn) => {
    if (!connected) return { items: [], error: null };
    try { return { items: await fn(), error: null }; } catch (err) { return { items: [], error: err.message }; }
  };
  const [events, tasks, mail] = await Promise.all([settle(g.getEvents), settle(g.getTasks), settle(g.getMailTasks)]);
  res.json({
    connected,
    todos: store.listTodos(),
    events: events.items,
    googleTasks: tasks.items,
    mail: mail.items,
    errors: { events: events.error, tasks: tasks.error, mail: mail.error },
    pinboard: pinboard.syncStatus(),
  });
}));

app.post('/api/todos', wrap(async (req, res) => {
  const { title, notes, due } = req.body || {};
  if (!title || !String(title).trim()) return res.status(400).json({ error: 'Title is required' });
  const todo = store.createTodo({ title, notes, due: due || null });
  await pinboard.pushTodo(todo);
  res.status(201).json(store.getTodo(todo.id));
}));

app.patch('/api/todos/:id', wrap(async (req, res) => {
  const todo = store.updateTodo(req.params.id, req.body || {});
  if (!todo) return res.status(404).json({ error: 'Not found' });
  await pinboard.pushTodo(todo);
  res.json(store.getTodo(todo.id));
}));

app.delete('/api/todos/:id', wrap(async (req, res) => {
  const todo = store.deleteTodo(req.params.id);
  if (!todo) return res.status(404).json({ error: 'Not found' });
  await pinboard.pushTodo(todo);
  res.json({ ok: true });
}));

app.patch('/api/google-tasks/:listId/:taskId', wrap(async (req, res) => {
  await g.setTaskDone(req.params.listId, req.params.taskId, Boolean(req.body?.done));
  res.json({ ok: true });
}));

app.post('/api/pinboard/disconnect', (req, res) => {
  const adapter = pinboard.getAdapter();
  if (adapter.disconnect) adapter.disconnect();
  res.json({ ok: true });
});

app.post('/api/pinboard/sync', wrap(async (req, res) => {
  res.json(await pinboard.syncAll());
}));

app.listen(PORT, () => {
  console.log(`Task Hub running at http://localhost:${PORT}`);
  if (!g.isConfigured()) console.log('Google is not set up yet. See README.md > Google setup.');
  pinboard.startSyncLoop();
});
