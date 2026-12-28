import { pushServerWorkspaceOp } from './serverSync';

// Every local change is stored here until the server confirms it, so a dropped
// connection or a restarting server cannot lose it. One localStorage key per
// change keeps several open tabs from overwriting each other's entries.
const PREFIX = 'oqava_outbox_v1:';

interface OutboxOp {
  owner: string;
  op: 'save' | 'patch' | 'delete';
  collection: string;
  id: string;
  payload?: Record<string, unknown>;
}

const memory = new Map<string, OutboxOp>(); // used when localStorage is full
let owner = '';
let seq = 0;
let flushing: Promise<void> | null = null;

export function setOutboxOwner(uid: string): void {
  owner = uid;
}

function readOp(key: string): OutboxOp | null {
  const inMemory = memory.get(key);
  if (inMemory) return inMemory;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as OutboxOp) : null;
  } catch {
    return null;
  }
}

function removeOp(key: string): void {
  memory.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage issues
  }
}

function pendingKeys(): string[] {
  const keys = new Set(memory.keys());
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key?.startsWith(PREFIX)) keys.add(key);
    }
  } catch {
    // Ignore storage issues
  }
  return [...keys].filter((k) => readOp(k)?.owner === owner).sort();
}

export function hasPendingOps(): boolean {
  return pendingKeys().length > 0;
}

export function enqueueServerOp(
  op: OutboxOp['op'],
  collection: string,
  id: string,
  payload?: Record<string, unknown>
): void {
  seq += 1;
  const key = `${PREFIX}${Date.now()}_${String(seq).padStart(6, '0')}_${Math.random().toString(36).slice(2, 6)}`;
  const entry: OutboxOp = { owner, op, collection, id, payload };
  try {
    localStorage.setItem(key, JSON.stringify(entry));
  } catch {
    memory.set(key, entry);
  }
  void flushOutbox();
}

async function drain(): Promise<void> {
  for (let keys = pendingKeys(); keys.length > 0 && navigator.onLine; keys = pendingKeys()) {
    const key = keys[0];
    const entry = readOp(key);
    if (!entry) return;
    const res = await pushServerWorkspaceOp(entry.op, entry.collection, entry.id, entry.payload);
    if (!res.ok && res.retry) return;
    if (!res.ok) console.warn(`Server rejected ${entry.op} ${entry.collection}/${entry.id}:`, res.error);
    removeOp(key);
  }
}

/** Sends pending changes in order; concurrent callers share one run. */
export function flushOutbox(): Promise<void> {
  flushing ??= drain().finally(() => {
    flushing = null;
  });
  return flushing;
}
