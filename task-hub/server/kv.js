// Tiny JSON key/value layer. On Netlify it uses Netlify Blobs; locally it uses files in data/.
import { readFile, writeFile, mkdir, rm, rename } from 'node:fs/promises';
import path from 'node:path';

const onNetlify = () => typeof globalThis.Netlify !== 'undefined';
const dir = () => path.resolve(process.env.DATA_DIR || 'data');

let blobStore = null;
async function blobs() {
  if (!blobStore) {
    const { getStore } = await import('@netlify/blobs');
    // Strong consistency: a write must be visible to the very next request.
    blobStore = getStore({ name: 'taskhub', consistency: 'strong' });
  }
  return blobStore;
}

export async function getJSON(key) {
  if (onNetlify()) return (await blobs()).get(key, { type: 'json' });
  try {
    return JSON.parse(await readFile(path.join(dir(), `${key}.json`), 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

export async function setJSON(key, value) {
  if (onNetlify()) return (await blobs()).setJSON(key, value);
  await mkdir(dir(), { recursive: true });
  const file = path.join(dir(), `${key}.json`);
  await writeFile(file + '.tmp', JSON.stringify(value, null, 2), { mode: 0o600 });
  await rename(file + '.tmp', file);
}

export async function remove(key) {
  if (onNetlify()) return (await blobs()).delete(key);
  await rm(path.join(dir(), `${key}.json`), { force: true });
}

// A value that is loaded at the start of a request and written back at the end if it changed.
export function slot(key, fallback) {
  let value = fallback();
  let dirty = false;
  return {
    async load() { value = (await getJSON(key)) ?? fallback(); dirty = false; },
    get: () => value,
    set(v) { value = v; dirty = true; },
    touch() { dirty = true; },
    async flush() {
      if (!dirty) return;
      dirty = false;
      if (value === null) await remove(key);
      else await setJSON(key, value);
    },
  };
}
