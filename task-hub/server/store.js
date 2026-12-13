// Local to-do store. A JSON file is enough for one person and keeps setup at zero.
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
const FILE = path.join(DATA_DIR, 'todos.json');

function load() {
  if (!existsSync(FILE)) return [];
  try {
    return JSON.parse(readFileSync(FILE, 'utf8'));
  } catch {
    return [];
  }
}

let todos = load();

function save() {
  mkdirSync(DATA_DIR, { recursive: true });
  const tmp = FILE + '.tmp';
  writeFileSync(tmp, JSON.stringify(todos, null, 2));
  renameSync(tmp, FILE);
}

export function listTodos() {
  return todos.filter((t) => !t.deleted);
}

export function allTodosIncludingDeleted() {
  return todos;
}

export function getTodo(id) {
  return todos.find((t) => t.id === id);
}

export function findByPinboardId(pinboardId) {
  return todos.find((t) => t.pinboardId === pinboardId);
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
  todos.push(todo);
  save();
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
  save();
  return todo;
}

export function deleteTodo(id) {
  return updateTodo(id, { deleted: true });
}
