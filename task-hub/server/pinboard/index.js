// Adapter registry + two-way sync between the local store and Pinboard.
import none from './none.js';
import * as store from '../store.js';

const adapters = { none };

export function registerAdapter(key, adapter) {
  adapters[key] = adapter;
}

export function getAdapter() {
  return adapters[process.env.PINBOARD_ADAPTER || 'none'] || none;
}

const state = { lastSync: null, lastError: null, running: false };

export function syncStatus() {
  const a = getAdapter();
  return { adapter: a.name, ready: a.isReady(), ...state };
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
    if (!todo.pinboardId) {
      const item = await a.create(todo);
      store.updateTodo(todo.id, { pinboardId: item.id, syncedAt: new Date().toISOString(), _fromSync: true });
    } else {
      await a.update(todo.pinboardId, todo);
      store.updateTodo(todo.id, { syncedAt: new Date().toISOString(), _fromSync: true });
    }
  } catch (err) {
    state.lastError = err.message; // the full sync will retry
  }
}

// Full two-way sync. Newest updatedAt wins on conflicts.
export async function syncAll() {
  const a = getAdapter();
  if (!a.isReady() || state.running) return syncStatus();
  state.running = true;
  try {
    const remote = await a.list();
    const remoteIds = new Set(remote.map((r) => r.id));

    // Pinboard -> app
    for (const item of remote) {
      const local = store.findByPinboardId(item.id);
      if (!local) {
        const created = store.createTodo({
          title: item.title,
          notes: item.notes,
          due: item.due,
          pinboardId: item.id,
          completedAt: item.done ? item.updatedAt : null,
        });
        store.updateTodo(created.id, { syncedAt: new Date().toISOString(), _fromSync: true });
      } else if (!local.deleted && new Date(item.updatedAt) > new Date(local.updatedAt)) {
        store.updateTodo(local.id, {
          title: item.title, notes: item.notes, due: item.due, done: item.done,
          syncedAt: new Date().toISOString(), updatedAt: item.updatedAt, _fromSync: true,
        });
      }
    }

    // App -> Pinboard
    for (const todo of store.allTodosIncludingDeleted()) {
      if (todo.deleted) {
        if (todo.pinboardId && remoteIds.has(todo.pinboardId)) await a.remove(todo.pinboardId);
        continue;
      }
      if (!todo.pinboardId) {
        await pushTodo(todo);
      } else if (!remoteIds.has(todo.pinboardId)) {
        // Deleted in Pinboard since we last synced
        store.updateTodo(todo.id, { deleted: true, _fromSync: true });
      } else if (!todo.syncedAt || new Date(todo.updatedAt) > new Date(todo.syncedAt)) {
        await pushTodo(todo);
      }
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

export function startSyncLoop() {
  const minutes = Number(process.env.PINBOARD_SYNC_MINUTES || 5);
  syncAll();
  return setInterval(syncAll, Math.max(1, minutes) * 60000);
}
