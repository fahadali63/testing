// Adapter for Pinboard (github.com/fahadali63/pinboard), which stores reminders in Supabase.
//
// Task Hub signs in to Pinboard's Supabase as you, using the Google ID token from the
// Task Hub Google sign-in. Every request runs under Pinboard's row level security,
// so Task Hub can only see and change your own reminders. No service-role key needed.
//
// Mapping: a Pinboard top-level reminder (parent_id is null) is one Task Hub to-do.
// Subtasks, lists, flags and priorities stay in Pinboard untouched.
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { nextDue } from './vendor/recur.js';
import { localParts, zonedToUtc, ymdOf, guessTimezone } from './vendor/time.js';

const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
const SESSION_FILE = path.join(DATA_DIR, 'pinboard-session.json');
const URL_ = () => (process.env.PINBOARD_SUPABASE_URL || '').replace(/\/+$/, '');
const KEY = () => process.env.PINBOARD_SUPABASE_ANON_KEY || '';
const FIELDS = 'id,title,notes,due_at,all_day,repeat,completed_at,updated_at';

let session = existsSync(SESSION_FILE) ? JSON.parse(readFileSync(SESSION_FILE, 'utf8')) : null;
let timezone = null;

function saveSession(s) {
  session = s;
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(SESSION_FILE, JSON.stringify(s, null, 2), { mode: 0o600 });
}

const configured = () => Boolean(URL_() && KEY());

async function authCall(grant, body) {
  const res = await fetch(`${URL_()}/auth/v1/token?grant_type=${grant}`, {
    method: 'POST',
    headers: { apikey: KEY(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.msg || json.error_description || json.message || `Pinboard sign-in failed (${res.status})`);
  return {
    access_token: json.access_token,
    refresh_token: json.refresh_token,
    expires_at: json.expires_at || Math.floor(Date.now() / 1000) + (json.expires_in || 3600),
    user: { id: json.user?.id, email: json.user?.email },
  };
}

async function token() {
  if (!session) throw new Error('Pinboard is not connected');
  if (session.expires_at - 60 < Date.now() / 1000) {
    try {
      saveSession(await authCall('refresh_token', { refresh_token: session.refresh_token }));
    } catch (err) {
      // A dead refresh token means the user has to connect again.
      rmSync(SESSION_FILE, { force: true });
      session = null;
      throw new Error(`Pinboard sign-in expired. Connect again. (${err.message})`);
    }
  }
  return session.access_token;
}

async function rest(pathAndQuery, { method = 'GET', body } = {}) {
  const res = await fetch(`${URL_()}/rest/v1/${pathAndQuery}`, {
    method,
    headers: {
      apikey: KEY(),
      Authorization: `Bearer ${await token()}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(json?.message || `Pinboard request failed (${res.status})`);
  return json;
}

// Pinboard keeps the user's timezone on their profile; dates must be read in it.
async function tz() {
  if (timezone) return timezone;
  try {
    const rows = await rest(`profiles?select=timezone&id=eq.${session.user.id}`);
    timezone = rows?.[0]?.timezone || guessTimezone();
  } catch {
    timezone = guessTimezone();
  }
  return timezone;
}

async function toItem(r) {
  return {
    id: r.id,
    title: r.title,
    notes: r.notes || '',
    due: r.due_at ? ymdOf(localParts(new Date(r.due_at), await tz())) : null,
    done: Boolean(r.completed_at),
    updatedAt: r.updated_at,
    repeats: Boolean(r.repeat),
  };
}

// A due date with no time becomes an all-day reminder at 9:00 local, the same as Pinboard does.
async function dueAt(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return zonedToUtc(y, m, d, 9, 0, await tz()).toISOString();
}

export default {
  name: 'Pinboard',
  isReady: () => configured() && Boolean(session),
  configured,
  account: () => (session ? session.user : null),

  async connectWithGoogleIdToken(idToken) {
    if (!configured()) throw new Error('Set PINBOARD_SUPABASE_URL and PINBOARD_SUPABASE_ANON_KEY first');
    saveSession(await authCall('id_token', { provider: 'google', id_token: idToken }));
    timezone = null;
    return session.user;
  },

  disconnect() {
    rmSync(SESSION_FILE, { force: true });
    session = null;
    timezone = null;
  },

  async list() {
    const rows = await rest(`reminders?select=${FIELDS}&parent_id=is.null&order=created_at`);
    return Promise.all(rows.map(toItem));
  },

  async create(todo) {
    const body = {
      title: todo.title,
      notes: todo.notes || null,
      due_at: todo.due ? await dueAt(todo.due) : null,
      all_day: Boolean(todo.due),
      completed_at: todo.done ? todo.completedAt || new Date().toISOString() : null,
      source: 'app',
    };
    const [row] = await rest('reminders', { method: 'POST', body });
    return toItem(row);
  },

  async update(id, todo) {
    const [current] = await rest(`reminders?select=${FIELDS}&id=eq.${id}`);
    if (!current) throw new Error('Reminder no longer exists in Pinboard');
    const zone = await tz();
    const patch = { title: todo.title, notes: todo.notes || null };

    const currentDay = current.due_at ? ymdOf(localParts(new Date(current.due_at), zone)) : null;
    if ((todo.due || null) !== currentDay) {
      patch.due_at = todo.due ? await dueAt(todo.due) : null;
      patch.all_day = Boolean(todo.due);
      if (!todo.due) patch.repeat = null;
    }

    const wasDone = Boolean(current.completed_at);
    if (todo.done && !wasDone && current.repeat && current.due_at) {
      // Completing a repeating reminder moves it to the next date instead, like in Pinboard.
      const next = nextDue(current.due_at, current.repeat, zone);
      if (next) patch.due_at = next.toISOString();
      else patch.completed_at = new Date().toISOString();
    } else if (todo.done !== wasDone) {
      patch.completed_at = todo.done ? todo.completedAt || new Date().toISOString() : null;
    }

    const [row] = await rest(`reminders?id=eq.${id}`, { method: 'PATCH', body: patch });
    return toItem(row);
  },

  async remove(id) {
    await rest(`reminders?id=eq.${id}`, { method: 'DELETE' });
  },
};
