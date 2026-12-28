import { recordSyncedItem } from './offlineQueue';
import { pushServerWorkspaceOp } from './serverSync';

// Every local change is stored here until the server confirms it, so a dropped
// connection or a restarting server cannot lose it. IndexedDB holds the changes
// because photos quickly fill localStorage; localStorage is only the fallback
// (and still holds changes queued by older versions of the app).
const PREFIX = 'oqava_outbox_v1:';
const DB_NAME = 'oqava_outbox';
const STORE = 'ops';

export const OUTBOX_EVENT = 'oqava-outbox-changed';

export interface OutboxOp {
  owner: string;
  op: 'save' | 'patch' | 'delete';
  collection: string;
  id: string;
  payload?: Record<string, unknown>;
}

let owner = '';
let seq = 0;
let writing = 0;
let flushing: Promise<void> | null = null;
let flushAgain = false;
let dbPromise: Promise<IDBDatabase> | null = null;

function notifyChanged(): void {
  window.dispatchEvent(new Event(OUTBOX_EVENT));
}

export function setOutboxOwner(uid: string): void {
  if (owner === uid) return;
  owner = uid;
  notifyChanged();
}

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: 'key' }).createIndex('owner', 'owner');
    };
    req.onsuccess = () => {
      // Ask the browser not to evict unsent work when the tablet runs low on space
      void navigator.storage?.persist?.().catch(() => false);
      req.result.onclose = () => {
        dbPromise = null;
      };
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  }).catch((err) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    // "strict": finished means written to disk, even if the battery dies right after
    const tx = db.transaction(STORE, mode, { durability: 'strict' });
    const req = run(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error);
    tx.onerror = () => reject(tx.error);
  });
}

function readFallback(key: string): OutboxOp | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as OutboxOp) : null;
  } catch {
    return null;
  }
}

async function readOp(key: string): Promise<OutboxOp | null> {
  const fallback = readFallback(key);
  if (fallback) return fallback;
  return (await withStore<OutboxOp | undefined>('readonly', (s) => s.get(key))) ?? null;
}

async function removeOp(key: string): Promise<void> {
  if (localStorage.getItem(key) !== null) localStorage.removeItem(key);
  else await withStore('readwrite', (s) => s.delete(key));
}

async function pendingKeys(): Promise<string[]> {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (key?.startsWith(PREFIX) && readFallback(key)?.owner === owner) keys.push(key);
  }
  try {
    const stored = await withStore('readonly', (s) => s.index('owner').getAllKeys(owner));
    keys.push(...stored.map(String));
  } catch (err) {
    console.warn('Outbox database is unavailable:', err);
  }
  return keys.sort();
}

export async function hasPendingOps(): Promise<boolean> {
  const keys = await pendingKeys();
  return keys.length > 0 || writing > 0;
}

export async function listPendingOps(): Promise<(OutboxOp & { key: string })[]> {
  const out: (OutboxOp & { key: string })[] = [];
  for (const key of await pendingKeys()) {
    const op = await readOp(key);
    if (op) out.push({ ...op, key });
  }
  return out;
}

/** Resolves once the change is safely stored on this device; throws if it could not be stored. */
export async function enqueueServerOp(
  op: OutboxOp['op'],
  collection: string,
  id: string,
  payload?: Record<string, unknown>
): Promise<void> {
  seq += 1;
  const key = `${PREFIX}${Date.now()}_${String(seq).padStart(6, '0')}_${Math.random().toString(36).slice(2, 6)}`;
  const entry: OutboxOp = { owner, op, collection, id, payload };
  writing += 1;
  try {
    await withStore('readwrite', (s) => s.put({ ...entry, key }));
  } catch {
    try {
      localStorage.setItem(key, JSON.stringify(entry));
    } catch {
      throw new Error('Planshet xotirasi to‘la: amal SAQLANMADI. Joy bo‘shating va qayta urinib ko‘ring.');
    }
  } finally {
    writing -= 1;
  }
  notifyChanged();
  void flushOutbox();
}

async function drain(): Promise<void> {
  for (let keys = await pendingKeys(); keys.length > 0 && navigator.onLine; keys = await pendingKeys()) {
    const key = keys[0];
    const entry = await readOp(key);
    if (!entry) return;
    const res = await pushServerWorkspaceOp(entry.op, entry.collection, entry.id, entry.payload);
    if (!res.ok && res.retry) return;
    if (!res.ok) console.warn(`Server rejected ${entry.op} ${entry.collection}/${entry.id}:`, res.error);
    await removeOp(key);
    if (entry.collection === 'waterActions' && entry.op === 'save') {
      const p = entry.payload ?? {};
      recordSyncedItem({
        localId: entry.id,
        farmerName: String(p.farmerName ?? ''),
        contourNumber: String(p.contourNumber ?? ''),
        reason: String(p.reason ?? ''),
        ...(res.ok ? {} : { rejected: res.error || 'server qabul qilmadi' }),
      });
    }
    notifyChanged();
  }
}

async function runFlush(): Promise<void> {
  try {
    do {
      flushAgain = false;
      await drain();
    } while (flushAgain);
  } catch (err) {
    console.warn('Sending pending changes failed:', err);
  } finally {
    flushing = null;
  }
}

/** Sends pending changes in order; concurrent callers share one run. */
export function flushOutbox(): Promise<void> {
  if (flushing) flushAgain = true;
  else flushing = runFlush();
  return flushing;
}

/** True when the server has confirmed everything within the time limit. */
export async function waitForDelivery(timeoutMs = 6000): Promise<boolean> {
  if (!navigator.onLine) return false;
  await Promise.race([flushOutbox(), new Promise((resolve) => setTimeout(resolve, timeoutMs))]);
  return !(await hasPendingOps());
}
