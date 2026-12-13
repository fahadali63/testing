// HTTP routes. Runs locally (server/local.js) and on Netlify (netlify/functions/api.mjs).
import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { randomBytes } from 'node:crypto';
import * as g from './google.js';
import * as store from './store.js';
import * as pinboard from './pinboard/index.js';

const app = new Hono();
const onNetlify = () => typeof globalThis.Netlify !== 'undefined';
const origin = (c) => new URL(c.req.url).origin;

// On Netlify the site sits behind Netlify team login, which sets context.user.
// If that protection is ever turned off, refuse rather than expose your inbox.
app.use('*', async (c, next) => {
  if (onNetlify() && !c.env?.netlify?.user) {
    return c.json({ error: 'Sign in to Netlify to use Task Hub. Turn on team login for this project in Netlify.' }, 401);
  }
  await Promise.all([g.load(), pinboard.load()]);
  await next();
  await Promise.all([g.flush(), pinboard.flush()]);
});

app.onError((err, c) => {
  console.error(err.message);
  const status = err.status || (err.code === 401 ? 401 : 500);
  return c.json({ error: err.message }, status);
});

// ---------- Google OAuth ----------
app.get('/auth/google', (c) => {
  if (!g.isConfigured()) return c.text('Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET first.', 400);
  const state = randomBytes(16).toString('hex');
  setCookie(c, 'th_oauth_state', state, { httpOnly: true, secure: origin(c).startsWith('https'), sameSite: 'Lax', path: '/auth', maxAge: 600 });
  return c.redirect(g.authUrl(origin(c), state));
});

app.get('/auth/google/callback', async (c) => {
  if (c.req.query('error')) return c.redirect('/?google=denied');
  const expected = getCookie(c, 'th_oauth_state');
  deleteCookie(c, 'th_oauth_state', { path: '/auth' });
  if (!expected || c.req.query('state') !== expected) return c.text('OAuth state mismatch. Try connecting again.', 400);

  const tokens = await g.handleCallback(origin(c), c.req.query('code'));
  let pinboardResult = '';
  const adapter = pinboard.getAdapter();
  if (adapter.connectWithGoogleIdToken && tokens.id_token) {
    try {
      await adapter.connectWithGoogleIdToken(tokens.id_token);
      await pinboard.syncAll();
      pinboardResult = '&pinboard=connected';
    } catch (err) {
      console.error('Pinboard sign-in failed:', err.message);
      pinboardResult = '&pinboard=failed&reason=' + encodeURIComponent(err.message);
    }
  }
  return c.redirect('/?google=connected' + pinboardResult);
});

app.post('/auth/google/disconnect', (c) => {
  g.disconnect();
  return c.json({ ok: true });
});

// ---------- API ----------
app.get('/api/status', async (c) => {
  const connected = g.isConnected();
  const profile = connected ? await g.getProfile().catch(() => null) : null;
  return c.json({ google: { configured: g.isConfigured(), connected, profile }, pinboard: pinboard.syncStatus() });
});

// One call that feeds the whole dashboard. Each Google source fails on its own so one bad scope never blanks the page.
app.get('/api/dashboard', async (c) => {
  const connected = g.isConnected();
  const settle = async (fn) => {
    if (!connected) return { items: [], error: null };
    try { return { items: await fn(), error: null }; } catch (err) { return { items: [], error: err.message }; }
  };
  const [events, tasks, mail] = await Promise.all([settle(g.getEvents), settle(g.getTasks), settle(g.getMailTasks)]);
  return c.json({
    connected,
    todos: store.listTodos(),
    events: events.items,
    googleTasks: tasks.items,
    mail: mail.items,
    errors: { events: events.error, tasks: tasks.error, mail: mail.error },
    pinboard: pinboard.syncStatus(),
  });
});

app.post('/api/todos', async (c) => {
  const { title, notes, due } = await c.req.json().catch(() => ({}));
  if (!title || !String(title).trim()) return c.json({ error: 'Title is required' }, 400);
  const todo = store.createTodo({ title, notes, due: due || null });
  await pinboard.pushTodo(todo);
  return c.json(store.getTodo(todo.id), 201);
});

app.patch('/api/todos/:id', async (c) => {
  const todo = store.updateTodo(c.req.param('id'), await c.req.json().catch(() => ({})));
  if (!todo) return c.json({ error: 'Not found' }, 404);
  await pinboard.pushTodo(todo);
  return c.json(store.getTodo(todo.id));
});

app.delete('/api/todos/:id', async (c) => {
  const todo = store.deleteTodo(c.req.param('id'));
  if (!todo) return c.json({ error: 'Not found' }, 404);
  await pinboard.pushTodo(todo);
  return c.json({ ok: true });
});

app.patch('/api/google-tasks/:listId/:taskId', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  await g.setTaskDone(c.req.param('listId'), c.req.param('taskId'), Boolean(body.done));
  return c.json({ ok: true });
});

app.post('/api/pinboard/disconnect', (c) => {
  const adapter = pinboard.getAdapter();
  if (adapter.disconnect) adapter.disconnect();
  return c.json({ ok: true });
});

app.post('/api/pinboard/sync', async (c) => c.json(await pinboard.syncAll()));

export default app;
