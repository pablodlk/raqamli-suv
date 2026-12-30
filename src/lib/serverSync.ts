import type { CanalLogEntry, ManagedAccount, UserRole } from '../types';
import type { WeatherDay } from './forecast';
import type { LocalWorkspaceSnapshot } from './localStore';

const TOKEN_STORAGE_KEY = 'oqava_session_token';

function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const token = sessionStorage.getItem(TOKEN_STORAGE_KEY) || '';
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch {
    // Ignore storage issues
  }
  return headers;
}

export function getStoredSessionToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export const SESSION_EXPIRED_EVENT = 'oqava-session-expired';

function notifyIfExpired(status: number): void {
  if (status === 401) window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
}

export async function fetchServerWorkspace(): Promise<LocalWorkspaceSnapshot | null> {
  const res = await fetch('/api/workspace', {
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    notifyIfExpired(res.status);
    // null means "server has no workspace yet"; a failed request must not trigger seeding
    throw new Error(`Workspace request failed: ${res.status}`);
  }
  const json = (await res.json()) as { workspace: LocalWorkspaceSnapshot | null };
  return json.workspace ?? null;
}

export async function seedServerWorkspace(
  snapshot: LocalWorkspaceSnapshot
): Promise<LocalWorkspaceSnapshot | null> {
  const res = await fetch('/api/workspace/seed', {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify({ snapshot }),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { workspace: LocalWorkspaceSnapshot | null };
  return json.workspace ?? null;
}

export async function pushServerWorkspaceOp(
  op: 'save' | 'patch' | 'delete',
  collection: string,
  id: string,
  payload?: Record<string, unknown>
): Promise<{ ok: boolean; retry?: boolean; error?: string }> {
  try {
    const res = await fetch('/api/workspace/op', {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify({ op, collection, id, payload }),
    });
    if (!res.ok) {
      notifyIfExpired(res.status);
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      // 409: workspace not seeded yet. Other 4xx answers will never succeed on retry.
      const retry = res.status >= 500 || [401, 408, 409, 429].includes(res.status);
      return { ok: false, retry, error: err.error };
    }
    return { ok: true };
  } catch {
    return { ok: false, retry: true, error: 'Tarmoq aloqasi yo‘q.' };
  }
}

export function subscribeServerWorkspaceStream(onUpdate: () => void): () => void {
  const token = getStoredSessionToken();
  const url = token
    ? `/api/workspace/stream?token=${encodeURIComponent(token)}`
    : '/api/workspace/stream';
  let closed = false;
  let es: EventSource | null = null;
  let retryTimer: number | undefined;

  const connect = () => {
    if (closed) return;
    try {
      es = new EventSource(url, { withCredentials: true });
      // Fires on every (re)connect: catch up on updates missed while disconnected
      es.addEventListener('ready', () => {
        onUpdate();
      });
      es.addEventListener('workspace', () => {
        onUpdate();
      });
      es.onerror = () => {
        es?.close();
        es = null;
        if (!closed) {
          retryTimer = window.setTimeout(connect, 4000);
        }
      };
    } catch {
      if (!closed) {
        retryTimer = window.setTimeout(connect, 5000);
      }
    }
  };

  connect();

  return () => {
    closed = true;
    if (retryTimer) window.clearTimeout(retryTimer);
    es?.close();
  };
}

async function getJson<T>(url: string, pick: (json: never) => T): Promise<T | null> {
  try {
    const res = await fetch(url, { credentials: 'include', headers: getAuthHeaders() });
    return res.ok ? pick((await res.json()) as never) : null;
  } catch {
    return null;
  }
}

export interface TabletPresence {
  uid: string;
  batteryPercent: number | null;
  networkType: string;
  lat: number | null;
  lng: number | null;
  gpsAccuracy: number | null;
  lastSeen: number;
  isOnline: boolean;
}

export interface HistoryPoint {
  t: number;
  used: number;
  hp: Record<string, number>;
  /** Unaccounted water by control place, l/s; absent in readings from before it was recorded. */
  miss?: Record<string, number>;
}

export const fetchPresence = () =>
  getJson('/api/presence', (j: { presence: TabletPresence[] }) => j.presence);
export const fetchHistory = () =>
  getJson('/api/history', (j: { history: HistoryPoint[] }) => j.history);
export const fetchCanalLog = (from: number) =>
  getJson(`/api/canals/log?from=${Math.round(from)}`, (j: { log: CanalLogEntry[] }) => j.log);
export const fetchWeather = () => getJson('/api/weather', (j: { days: WeatherDay[] }) => j.days);

export async function sendHeartbeat(status: Record<string, unknown>): Promise<void> {
  try {
    const res = await fetch('/api/heartbeat', {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify(status),
    });
    notifyIfExpired(res.status);
  } catch {
    // Offline: the next heartbeat will report
  }
}

export interface ManagedAccounts {
  accounts: ManagedAccount[];
  /** False when the server has no disk of its own and forgets everything on a restart. */
  permanent: boolean;
}

export async function fetchManagedAccounts(): Promise<ManagedAccounts> {
  const res = await fetch('/api/accounts', {
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  return (await (await throwIfFailed(res)).json()) as ManagedAccounts;
}

export interface AccountCredential {
  id: string;
  displayName: string;
  phone: string;
  login: string;
  /** Null for logins made before passwords could be listed. */
  password: string | null;
  tabletId: string;
}

async function accountsRequest<T>(path: string, method: 'GET' | 'POST'): Promise<T> {
  const res = await fetch(`/api/accounts/${path}`, { method, credentials: 'include', headers: getAuthHeaders() });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error || 'Server bilan aloqa yo‘q.');
  return json;
}

export const fetchCredentials = async (): Promise<AccountCredential[]> =>
  (await accountsRequest<{ rows: AccountCredential[] }>('credentials', 'GET')).rows;

export const createMissingAccounts = async (): Promise<number> =>
  (await accountsRequest<{ created: number }>('bulk', 'POST')).created;

export async function createManagedAccount(input: {
  displayName: string;
  login: string;
  password: string;
  tabletId: string;
  assignedMassif: string;
  role: UserRole;
  /** Somebody already in the staff list. */
  staffUid?: string;
}): Promise<{ account?: ManagedAccount; error?: string }> {
  const res = await fetch('/api/accounts', {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(input),
  });
  const json = (await res.json().catch(() => ({}))) as {
    account?: ManagedAccount;
    error?: string;
  };
  if (!res.ok || !json.account) {
    return { error: json.error || 'Hisob yaratishda xatolik.' };
  }
  return { account: json.account };
}

export async function updateManagedAccount(
  id: string,
  patch: {
    login?: string;
    displayName?: string;
    tabletId?: string;
    assignedMassif?: string;
    disabled?: boolean;
    password?: string;
    resetDevice?: boolean;
  }
): Promise<{ account?: ManagedAccount; error?: string }> {
  const res = await fetch(`/api/accounts/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(patch),
  });
  const json = (await res.json().catch(() => ({}))) as {
    account?: ManagedAccount;
    error?: string;
  };
  if (!res.ok || !json.account) {
    return { error: json.error || 'Yangilashda xatolik.' };
  }
  return { account: json.account };
}

export async function deleteManagedAccount(id: string): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`/api/accounts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: json.error || 'O‘chirishda xatolik.' };
  }
  return { ok: true };
}

async function throwIfFailed(res: Response): Promise<Response> {
  if (res.ok) return res;
  notifyIfExpired(res.status);
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  throw new Error(json.error || 'Server so‘rovni bajarmadi.');
}

export async function downloadBackup(): Promise<Blob> {
  const res = await fetch('/api/backup', { credentials: 'include', headers: getAuthHeaders() });
  return (await throwIfFailed(res)).blob();
}

/** Replaces everything on the server with the contents of a backup file. */
export async function restoreBackup(json: string): Promise<void> {
  await throwIfFailed(
    await fetch('/api/backup/restore', {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: json,
    })
  );
}

export async function clearSampleData(): Promise<void> {
  await throwIfFailed(
    await fetch('/api/workspace/clear-samples', {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: '{}',
    })
  );
}

/** Gives a head of canals exactly these canals. */
export interface RegisterResult {
  staff: number;
  farmers: number;
  logins: number;
  /** Farmers who were there already, but without staff. */
  assigned: number;
}

/** Adds the staff and farmers of a register file; whatever is on the server already stays. */
export async function importRegister(json: string): Promise<RegisterResult> {
  const res = await fetch('/api/register/import', {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: json,
  });
  return (await (await throwIfFailed(res)).json()) as RegisterResult;
}

export async function assignCanals(uid: string, canals: number[]): Promise<void> {
  await throwIfFailed(
    await fetch('/api/canals/assign', {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify({ uid, canals }),
    })
  );
}

export async function sendTelegramAlert(
  text: string,
  chatId?: string
): Promise<{ ok: boolean; configured: boolean; message: string }> {
  try {
    const res = await fetch('/api/telegram/notify', {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify({ text, chatId }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      configured?: boolean;
      message?: string;
    };
    return {
      ok: Boolean(json.ok),
      configured: Boolean(json.configured),
      message: json.message || 'Telegram holati noma’lum.',
    };
  } catch {
    return { ok: false, configured: false, message: 'Server bilan bog‘lanib bo‘lmadi.' };
  }
}
