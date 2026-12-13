// Adapter registry + two-way sync between the local store and Pinboard.
import none from './none.js';
import pinboardApp from './pinboard.js';
import * as store from '../store.js';

const adapters = { none, pinboard: pinboardApp };

export function registerAdapter(key, adapter) {
  adapters[key] = adapter;
}

export function getAdapter() {
  return adapters[process.env.PINBOARD_ADAPTER || 'none'] || none;
}

const state = { lastSync: null, lastError: null, running: false };

export function syncStatus() {
  const a = getAdapter();
  return {
    adapter: a.name,
    key: process.env.PINBOARD_ADAPTER || 'none',
    configured: a.configured ? a.configured() : a.isReady(),
    ready: a.isReady(),
    account: a.account ? a.account() : null,
    ...state,
  };
}

// Each side is judged by its own clock: Pinboard's updated_at against the last value we saw
// (remoteUpdatedAt), and local edits against the local syncedAt. That way clock drift between
// this machine and Pinboard's server can never cause a push/pull loop.
const localChanged = (t) => !t.syncedAt || new Date(t.updatedAt) > new Date(t.syncedAt);
const remoteChanged = (t, item) => item.updatedAt !== t.remoteUpdatedAt;

const fromRemote = (item) => ({ title: item.title, notes: item.notes, due: item.due, done: item.done });

function markSynced(id, item, extra = {}) {
  const now = new Date().toISOString();
  store.updateTodo(id, { ...extra, pinboardId: item.id, remoteUpdatedAt: item.updatedAt, syncedAt: now, updatedAt: now, _fromSync: true });
}

// Push one local change straight away so Pinboard updates without waiting for the timer.
export async function pushTodo(todo) {
  const a = getAdapter();
  if (!a.isReady()) return;
  try {
    if (todo.deleted) {
      if (todo.pinboardId) await a.remove(todo.pinboardId);
      return;
    }
    const item = todo.pinboardId ? await a.update(todo.pinboardId, todo) : await a.create(todo);
    // Take back what Pinboard stored: a finished repeating reminder comes back open with its next date.
    markSynced(todo.id, item, fromRemote(item));
  } catch (err) {
    state.lastError = err.message; // the full sync will retry
  }
}

// Full two-way sync. When both sides changed, the later edit wins.
export async function syncAll() {
  const a = getAdapter();
  if (!a.isReady() || state.running) return syncStatus();
  state.running = true;
  try {
    const remote = await a.list();
    const remoteById = new Map(remote.map((r) => [r.id, r]));

    // Pinboard -> app
    for (const item of remote) {
      const local = store.findByPinboardId(item.id);
      if (!local) {
        const created = store.createTodo({ title: item.title, notes: item.notes, due: item.due, completedAt: item.done ? item.updatedAt : null });
        markSynced(created.id, item);
      } else if (!local.deleted && remoteChanged(local, item)) {
        const keepLocal = localChanged(local) && new Date(local.updatedAt) > new Date(item.updatedAt);
        if (!keepLocal) markSynced(local.id, item, fromRemote(item));
      }
    }

    // App -> Pinboard
    for (const todo of store.allTodosIncludingDeleted()) {
      if (todo.deleted) {
        if (todo.pinboardId && remoteById.has(todo.pinboardId)) await a.remove(todo.pinboardId);
        continue;
      }
      if (!todo.pinboardId) await pushTodo(todo);
      else if (!remoteById.has(todo.pinboardId)) store.updateTodo(todo.id, { deleted: true, _fromSync: true }); // deleted in Pinboard
      else if (localChanged(todo)) await pushTodo(todo);
    }
    state.lastSync = new Date().toISOString();
    state.lastError = null;
  } catch (err) {
    state.lastError = err.message;
  } finally {
    state.running = false;
  }
  return syncStatus();
}

// Load and save everything sync touches: the to-do store and the adapter's own state.
export async function load() {
  const a = getAdapter();
  await Promise.all([store.load(), a.load ? a.load() : null]);
}

export async function flush() {
  const a = getAdapter();
  await Promise.all([store.flush(), a.flush ? a.flush() : null]);
}

// One full sync run with its own load and save, for the timer and the scheduled function.
export async function runSync() {
  await load();
  const status = await syncAll();
  await flush();
  return status;
}

// Local only: on Netlify the scheduled function does this.
export function startSyncLoop() {
  const minutes = Number(process.env.PINBOARD_SYNC_MINUTES || 5);
  runSync();
  return setInterval(runSync, Math.max(1, minutes) * 60000);
}
