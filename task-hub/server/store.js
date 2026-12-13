// To-do store. Loaded per request (or per sync run) and flushed when it changes.
import { randomUUID } from 'node:crypto';
import { slot } from './kv.js';

const data = slot('todos', () => []);
const todos = () => data.get();

export const load = () => data.load();
export const flush = () => data.flush();

export function listTodos() {
  return todos().filter((t) => !t.deleted);
}

export function allTodosIncludingDeleted() {
  return todos();
}

export function getTodo(id) {
  return todos().find((t) => t.id === id);
}

export function findByPinboardId(pinboardId) {
  return todos().find((t) => t.pinboardId === pinboardId);
}

export function createTodo({ title, notes = '', due = null, pinboardId = null, completedAt = null }) {
  const now = new Date().toISOString();
  const todo = {
    id: randomUUID(),
    title: String(title).trim(),
    notes,
    due,
    done: Boolean(completedAt),
    completedAt,
    pinboardId,
    createdAt: now,
    updatedAt: now,
    syncedAt: null,
    remoteUpdatedAt: null,
    deleted: false,
  };
  todos().push(todo);
  data.touch();
  return todo;
}

export function updateTodo(id, patch) {
  const todo = getTodo(id);
  if (!todo) return null;
  const allowed = ['title', 'notes', 'due', 'done', 'pinboardId', 'syncedAt', 'remoteUpdatedAt', 'deleted'];
  for (const key of allowed) if (key in patch) todo[key] = patch[key];
  if ('done' in patch) todo.completedAt = patch.done ? todo.completedAt || new Date().toISOString() : null;
  if (!patch._fromSync) todo.updatedAt = new Date().toISOString();
  else if (patch.updatedAt) todo.updatedAt = patch.updatedAt;
  data.touch();
  return todo;
}

export function deleteTodo(id) {
  return updateTodo(id, { deleted: true });
}
