import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  createAutomation,
  tashkentIso,
  verifyActionLocation,
  type AutomationState,
  type TelegramResult,
} from './server/automation.ts';
import { MAX_FLOW_LPS, postStatus } from './src/lib/balance.ts';
import { CANAL_COUNT, canalPatch, ensureCanals, needsPhoto, populationPart } from './src/lib/canals.ts';
import type { CanalLogEntry, CanalShare, Hydropost } from './src/types.ts';
import { canalLogEntry, followPosts, logSince } from './server/canalLog.ts';
import { farmerNames, fieldFromTablet, isNewPlace } from './server/fieldEntry.ts';
import {
  addCorrection,
  decideCorrection,
  prepareCorrection,
  type CorrectionLists,
  type CorrectionRequest,
} from './src/lib/corrections.ts';
import { createPasswordVault, newLogin, staffPassword } from './server/credentials.ts';
import { mergeRegister, parseRegister } from './server/register.ts';
import { BUILT_IN_REGISTER_VERSION, builtInRegister, chiefByUid } from './server/registerData.ts';
import { BACKUP_FORMAT, backupStamp, parseBackup, withoutSamples } from './server/backup.ts';

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production' || process.argv.includes('--prod');
const ROOT_DIR = import.meta.dirname;
// On Render point DATA_DIR at a persistent disk; the default filesystem is wiped on every deploy.
const DATA_DIR = path.resolve(process.env.DATA_DIR?.trim() || path.join(ROOT_DIR, 'data'));
const WORKSPACE_FILE = path.resolve(DATA_DIR, 'workspace.json');
const ACCOUNTS_FILE = path.resolve(DATA_DIR, 'accounts.json');
const AUTOMATION_FILE = path.resolve(DATA_DIR, 'automation.json');
const CANAL_LOG_FILE = path.resolve(DATA_DIR, 'canal-log.json');
const PHOTOS_DIR = path.resolve(DATA_DIR, 'photos');
const vault = createPasswordVault(path.resolve(DATA_DIR, 'passwords.key'));
const COOKIE_NAME = 'oqava_session';

function ensureSafeDataPath(target: string): string {
  const resolved = path.resolve(target);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid data path');
  }
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  return resolved;
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  const safe = ensureSafeDataPath(filePath);
  const tmp = `${safe}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
  fs.renameSync(tmp, safe);
}

function readJsonSafe<T>(filePath: string): T | null {
  // Filesystem errors must stop startup: treating them as "no data" would overwrite real data later.
  const safe = ensureSafeDataPath(filePath);
  if (!fs.existsSync(safe)) return null;
  const raw = fs.readFileSync(safe, 'utf8');
  try {
    return JSON.parse(raw) as T;
  } catch {
    const backup = `${safe}.corrupt-${Date.now()}`;
    fs.renameSync(safe, backup);
    console.error(`Corrupt data file preserved as ${backup}`);
    return null;
  }
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const key = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${key}`;
}

function normalizeSecretHash(raw: string | undefined, fallbackHash: string): string {
  const trimmed = raw?.trim();
  if (!trimmed) return fallbackHash;
  const parts = trimmed.split(':');
  if (
    parts.length === 2 &&
    parts[0].length > 0 &&
    /^[0-9a-f]{32,}$/i.test(parts[1]) &&
    parts[1].length % 2 === 0
  ) {
    return trimmed;
  }
  return hashPassword(trimmed);
}

// The fallback passwords below are published with the source code, so they are for development only
if (isProd) {
  const missing = ['DASHBOARD_ADMIN_PASSWORD_HASH', 'TABLET_PASSWORD_HASH'].filter((k) => !process.env[k]?.trim());
  if (missing.length > 0) {
    console.error(`Server not started. Set these environment variables first: ${missing.join(', ')}`);
    process.exit(1);
  }
}

const CONFIGURED_LOGIN = process.env.TABLET_LOGIN?.trim() || 'planshet#1';
const CONFIGURED_PASSWORD_HASH = normalizeSecretHash(
  process.env.TABLET_PASSWORD_HASH,
  '8e7026209eac8f5b0484a69754dfbcd7:51da818e8d755eea8c22a35cffce8633abc70ee940820a0f067ce401d921fd4d762b1765d2569a6e77807cc07316f9f9bf7408746b3f3d1c57b42cb6e034f548'
);

const DEFAULT_ADMIN_LOGIN = 'admin#suv';
const ENV_ADMIN_LOGIN = process.env.DASHBOARD_ADMIN_LOGIN?.trim() || '';
const DASHBOARD_ADMIN_LOGIN = ENV_ADMIN_LOGIN || DEFAULT_ADMIN_LOGIN;
const DASHBOARD_ADMIN_PASSWORD_HASH = normalizeSecretHash(
  process.env.DASHBOARD_ADMIN_PASSWORD_HASH,
  '0f3efb6db9e6ca6315b603f5bfbce871:44841e590938de8347416b234a2034dd33febd83dfc505c2710f1bfd85a3ba983e07c575f5f91c33cb08944ae949201beffdbe63ace348eb69e1a4482e2e060e'
);

if (ENV_ADMIN_LOGIN && ENV_ADMIN_LOGIN.toLowerCase() !== DEFAULT_ADMIN_LOGIN.toLowerCase()) {
  console.warn(
    'Note: DASHBOARD_ADMIN_LOGIN differs from default admin#suv; both logins are verified against DASHBOARD_ADMIN_PASSWORD_HASH.'
  );
}

const SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

if (isProd && !process.env.SESSION_SECRET) {
  console.warn('SESSION_SECRET is not set: every restart will sign all users out.');
}

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7;

type UserRole = 'admin' | 'dispatcher' | 'operator';

interface SessionPayload {
  uid: string;
  displayName: string;
  role: UserRole;
  tabletId: string;
  assignedMassif: string;
  exp: number;
}

interface StoredAccount {
  id: string;
  uid: string;
  login: string;
  passwordHash: string;
  /** Encrypted copy for the list the administrator hands out. */
  passwordSealed?: string;
  displayName: string;
  role: UserRole;
  tabletId: string;
  assignedMassif: string;
  disabled: boolean;
  deviceId?: string;
  createdAt: string;
  updatedAt: string;
}

interface WorkspaceRecord {
  id: string;
  [key: string]: unknown;
}

interface ServerWorkspaceSnapshot {
  version: number;
  dataVersion: number;
  updatedAt: string;
  farmers: WorkspaceRecord[];
  operators: WorkspaceRecord[];
  hydroposts: WorkspaceRecord[];
  incidents: WorkspaceRecord[];
  waterActions: WorkspaceRecord[];
  photoProofs: WorkspaceRecord[];
  notifications: WorkspaceRecord[];
  auditLogs: WorkspaceRecord[];
  schedules: WorkspaceRecord[];
  corrections: WorkspaceRecord[];
  settings: Record<string, unknown>;
}

const attempts = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  if (attempts.size > 5000) {
    for (const [k, v] of attempts) if (now > v.resetAt) attempts.delete(k);
  }
  const entry = attempts.get(key);
  if (!entry || now > entry.resetAt) {
    attempts.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 20) return false;
  entry.count += 1;
  return true;
}

function verifyPassword(input: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const expected = Buffer.from(expectedHex, 'hex');
  const derived = crypto.scryptSync(input, salt, expected.length);
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function safeEqualText(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

function signSession(payload: SessionPayload): string {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(data)
    .digest('base64url');
  return `${data}.${sig}`;
}

function verifySession(token: string | undefined): SessionPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  if (!data || !sig) return null;
  const expected = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(data)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const chunk of header.split(';')) {
    const idx = chunk.indexOf('=');
    if (idx === -1) continue;
    const k = chunk.slice(0, idx).trim();
    const v = chunk.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      // Ignore malformed cookies set by anything else on this domain
    }
  }
  return out;
}

const BUILT_IN_UIDS = new Set(['admin_local_01', 'tablet_local_01']);

function getRequestSession(req: Request): SessionPayload | null {
  const cookies = parseCookies(req.headers.cookie);
  const authHeader = req.headers.authorization;
  const bearer =
    typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : undefined;
  const queryToken =
    typeof req.query.token === 'string' && req.query.token.length > 10
      ? req.query.token
      : undefined;
  const session =
    verifySession(cookies[COOKIE_NAME]) ?? verifySession(bearer) ?? verifySession(queryToken);
  if (!session || BUILT_IN_UIDS.has(session.uid)) return session;
  // Managed accounts: blocking, deleting or editing one takes effect immediately
  const account = accountsCache.find((a) => a.uid === session.uid);
  if (!account || account.disabled) return null;
  return {
    ...session,
    displayName: account.displayName,
    role: account.role,
    tabletId: account.tabletId,
    assignedMassif: account.assignedMassif,
  };
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const forwardedProto = req.headers['x-forwarded-proto'];
  const isHttps = req.secure || forwardedProto === 'https' || isProd;
  const flags = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
    isHttps ? 'Secure' : '',
    isHttps ? 'Partitioned' : '',
  ].filter(Boolean);
  res.setHeader('Set-Cookie', flags.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const forwardedProto = req.headers['x-forwarded-proto'];
  const isHttps = req.secure || forwardedProto === 'https' || isProd;
  const flags = [
    `${COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
    isHttps ? 'Secure' : '',
    isHttps ? 'Partitioned' : '',
  ].filter(Boolean);
  res.setHeader('Set-Cookie', flags.join('; '));
}

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,96}$/;
const BANNED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeRecordObject(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (BANNED_KEYS.has(k)) continue;
    out[k] = v;
  }
  return out;
}

const OPERATOR_FARMER_PATCH_KEYS = new Set([
  'status',
  'sessionStartMs',
  'accumulatedSeconds',
  'plannedDurationDays',
  'plannedEndMs',
  'cropType',
  'cropPlots',
  'todayUsedM3',
  'usedM3',
  'flowRateLps',
  'lastReason',
  'updatedAt',
]);

const COLLECTION_MAP: Record<string, keyof ServerWorkspaceSnapshot> = {
  farmers: 'farmers',
  operators: 'operators',
  hydroposts: 'hydroposts',
  incidents: 'incidents',
  waterActions: 'waterActions',
  photoProofs: 'photoProofs',
  notifications: 'notifications',
  auditLogs: 'auditLogs',
  schedules: 'schedules',
  corrections: 'corrections',
};

let accountsCache: StoredAccount[] = readJsonSafe<StoredAccount[]>(ACCOUNTS_FILE) ?? [];
let workspaceCache: ServerWorkspaceSnapshot | null = readJsonSafe<ServerWorkspaceSnapshot>(WORKSPACE_FILE);

// Payments go through the bank; drop the invoices older versions stored
if (workspaceCache) delete (workspaceCache as { invoices?: unknown }).invoices;
if (workspaceCache && !Array.isArray(workspaceCache.schedules)) {
  workspaceCache.schedules = [];
}
if (workspaceCache && !Array.isArray(workspaceCache.corrections)) {
  workspaceCache.corrections = [];
}
if (workspaceCache) withCanals(workspaceCache);

let canalLog: CanalLogEntry[] = readJsonSafe<CanalLogEntry[]>(CANAL_LOG_FILE) ?? [];

function saveCanalLog(next: CanalLogEntry[]): void {
  if (next === canalLog) return;
  canalLog = next;
  writeJsonAtomic(CANAL_LOG_FILE, canalLog);
}

/** Brings the log in line with the canals as they stand. */
function syncCanalLog(log: CanalLogEntry[] = canalLog): void {
  saveCanalLog(followPosts(log, (workspaceCache?.hydroposts ?? []) as unknown as Hydropost[], new Date().toISOString()));
}
syncCanalLog();

function saveAccounts(): void {
  writeJsonAtomic(ACCOUNTS_FILE, accountsCache);
}

function publicAccount(a: StoredAccount) {
  return {
    id: a.id,
    uid: a.uid,
    login: a.login,
    displayName: a.displayName,
    role: a.role,
    tabletId: a.tabletId,
    assignedMassif: a.assignedMassif,
    disabled: a.disabled,
    deviceBound: Boolean(a.deviceId),
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  };
}

// Connected SSE listeners for live Dashboard <-> Tablet sync
const sseClients = new Set<Response>();

function broadcastWorkspaceUpdate(version: number, updatedAt: string): void {
  const payload = `event: workspace\ndata: ${JSON.stringify({ version, updatedAt })}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

function photoPath(id: string): string {
  return path.join(PHOTOS_DIR, `${id}.img`);
}

/** Moves inline images to files, so every sync does not resend all photos to every device. */
function storePhotoFile(photo: WorkspaceRecord): WorkspaceRecord {
  const match =
    typeof photo.dataUrl === 'string'
      ? /^data:image\/(?:jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(photo.dataUrl)
      : null;
  if (!match || !SAFE_ID_RE.test(photo.id)) return photo;
  fs.mkdirSync(PHOTOS_DIR, { recursive: true });
  fs.writeFileSync(photoPath(photo.id), Buffer.from(match[1], 'base64'));
  return { ...photo, dataUrl: `/api/photos/${photo.id}` };
}

/** Opening a closed field starts a new irrigation; resuming after a pause does not. */
function countIrrigation(before: WorkspaceRecord, after: WorkspaceRecord, actions: WorkspaceRecord[]): void {
  if (after.status !== 'open' || before.status === 'open' || before.status === 'paused') return;
  const finished =
    typeof before.irrigationCount === 'number'
      ? before.irrigationCount
      : actions.filter((a) => a.farmerId === after.id && a.actionType === 'close').length;
  after.irrigationCount = finished + 1;
}

const MAX_PHOTOS = 2000;

/** The main canal and the 90 it feeds are always there. */
function withCanals(ws: ServerWorkspaceSnapshot): void {
  ws.hydroposts = ensureCanals(ws.hydroposts as unknown as Hydropost[]) as unknown as WorkspaceRecord[];
}

/** Tells the workers of the fields what the head of a canal has just given them or taken away. */
function canalMessages(
  post: WorkspaceRecord,
  shares: CanalShare[],
  flow: number,
  paused: boolean,
  farmers: WorkspaceRecord[],
  sender: { uid: string; displayName: string },
  at: string
): WorkspaceRecord[] {
  const before = new Map(((post.shares as CanalShare[] | undefined) ?? []).map((s) => [s.farmerId, s.lps]));
  const wasOpen = Number(post.flowRateLps) > 0;
  const lines = new Map<string, { tabletId: string; parts: string[] }>();
  for (const f of farmers) {
    const lps = flow > 0 ? (shares.find((s) => s.farmerId === f.id)?.lps ?? 0) : 0;
    let part = '';
    if (lps > 0 && (!wasOpen || lps !== before.get(f.id))) part = `${String(f.name)} (${String(f.contourNumber)}) — ${lps} l/s`;
    else if (flow === 0 && wasOpen && f.hydropostId === post.id && f.status === 'open') part = `${String(f.name)} (${String(f.contourNumber)})`;
    if (!part) continue;
    for (const [who, tablet] of [[f.assignedOperatorUid, f.assignedTabletId], [f.secondOperatorUid, '']]) {
      const uid = String(who ?? '');
      if (!uid || uid === sender.uid) continue;
      const line = lines.get(uid) ?? { tabletId: String(tablet ?? ''), parts: [] };
      line.parts.push(part);
      lines.set(uid, line);
    }
  }
  return [...lines].map(([uid, { tabletId, parts }]) => ({
    id: `ntf_canal_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    targetUid: uid,
    targetTabletId: tabletId,
    senderUid: sender.uid,
    senderName: sender.displayName,
    kind: 'task',
    body:
      flow > 0
        ? `${String(post.name)}dan suv berildi: ${parts.join(', ')}. Dalaga borib oching.`
        : `${String(post.name)} ${paused ? 'to‘xtatildi' : 'yopildi'}. Dalada suvni ${paused ? 'to‘xtating' : 'yoping'}: ${parts.join(', ')}.`,
    read: false,
    createdAt: at,
  }));
}

/** Writes a worker's tablet number and name on the fields they look after. */
function withTablet(farmers: WorkspaceRecord[], uid: string, tabletId: string, name?: string): WorkspaceRecord[] {
  return farmers.map((f) =>
    f.assignedOperatorUid === uid
      ? { ...f, assignedTabletId: tabletId, ...(name ? { assignedOperatorName: name } : {}) }
      : f.secondOperatorUid === uid && name
        ? { ...f, secondOperatorName: name }
        : f
  );
}

function saveWorkspace(next: ServerWorkspaceSnapshot): void {
  withCanals(next);
  next.photoProofs = next.photoProofs.map(storePhotoFile);
  if (next.photoProofs.length > MAX_PHOTOS) {
    for (const old of next.photoProofs.slice(MAX_PHOTOS)) {
      if (SAFE_ID_RE.test(old.id)) fs.rmSync(photoPath(old.id), { force: true });
    }
    next.photoProofs = next.photoProofs.slice(0, MAX_PHOTOS);
  }
  if (next.waterActions.length > 2000) {
    next.waterActions = next.waterActions.slice(0, 2000);
  }
  if (next.auditLogs.length > 200) {
    next.auditLogs = next.auditLogs.slice(0, 200);
  }
  next.version = (workspaceCache?.version ?? 0) + 1;
  next.updatedAt = new Date().toISOString();
  workspaceCache = next;
  writeJsonAtomic(WORKSPACE_FILE, workspaceCache);
  broadcastWorkspaceUpdate(workspaceCache.version, workspaceCache.updatedAt);
}

/** Creates the login and puts its owner on the staff list, or completes the entry already there. */
function addAccount(
  input: { login: string; password: string; displayName: string; role: UserRole; tabletId: string; assignedMassif: string },
  member?: WorkspaceRecord
): StoredAccount {
  const { login, password, displayName, role, tabletId, assignedMassif } = input;
  const now = new Date().toISOString();
  const id = member ? member.id : `op_${Date.now()}`;
  const account: StoredAccount = {
    id,
    uid: id,
    login,
    passwordHash: hashPassword(password),
    ...(role === 'admin' ? {} : { passwordSealed: vault.seal(password) }),
    displayName: displayName.slice(0, 80),
    role,
    tabletId: tabletId.slice(0, 40),
    assignedMassif: assignedMassif.slice(0, 80),
    disabled: false,
    createdAt: now,
    updatedAt: now,
  };
  accountsCache = [account, ...accountsCache];
  saveAccounts();

  if (workspaceCache) {
    const nextOp: WorkspaceRecord = {
      ...member,
      id: account.uid,
      uid: account.uid,
      displayName: account.displayName,
      role: account.role,
      tabletId: account.tabletId,
      assignedMassif: account.assignedMassif,
      batteryPercent: 100,
      isOnline: false,
      networkType: '4G LTE',
      lastLat: 40.053658,
      lastLng: 65.637634,
      gpsAccuracy: 3.0,
      todayActionsCount: 0,
      assignedFarmersCount: 0,
      lastSyncAt: now,
      createdAt: now,
      updatedAt: now,
    };
    saveWorkspace({
      ...workspaceCache,
      operators: member
        ? workspaceCache.operators.map((o) => (o.id === member.id ? nextOp : o))
        : [nextOp, ...workspaceCache.operators],
      farmers: withTablet(workspaceCache.farmers, account.uid, account.tabletId, account.displayName),
    });
  }
  return account;
}

const loginTaken = (login: string): boolean =>
  [DEFAULT_ADMIN_LOGIN, DASHBOARD_ADMIN_LOGIN, CONFIGURED_LOGIN, ...accountsCache.map((a) => a.login)].some(
    (x) => x.toLowerCase() === login.toLowerCase()
  );

/** One login and password for everybody of the staff list who has none, also when only the logins were lost. */
function addMissingAccounts(): number {
  const waiting = (workspaceCache?.operators ?? []).filter(
    (o) => o.role === 'operator' && (!o.tabletId || o.registered) && !accountsCache.some((a) => a.uid === o.uid)
  );
  const names = (workspaceCache?.operators ?? []).map((o) => ({ uid: o.uid, name: String(o.displayName) }));
  let no = 1;
  for (const member of waiting) {
    const used = new Set((workspaceCache?.operators ?? []).map((o) => String(o.tabletId ?? '').toLowerCase()));
    while (used.has(`planshet-${String(no).padStart(2, '0')}`)) no += 1;
    const others = names.filter((n) => n.uid !== member.uid).map((n) => n.name);
    const chief = chiefByUid.get(String(member.uid));
    addAccount(
      {
        login: chief && !loginTaken(chief.login) ? chief.login : newLogin(String(member.displayName), others, loginTaken),
        password: staffPassword(process.env.SESSION_SECRET, String(member.uid)),
        displayName: String(member.displayName),
        role: 'operator',
        tabletId: String(member.tabletId || chief?.tabletId || `Planshet-${String(no).padStart(2, '0')}`),
        assignedMassif: String(member.assignedMassif ?? ''),
      },
      member
    );
  }
  return waiting.length;
}

/** The first logins had passwords of eight digits; everybody in the field gets a stronger one instead. */
function renewPasswords(): number {
  const now = new Date().toISOString();
  let renewed = 0;
  accountsCache = accountsCache.map((a) => {
    if (a.role !== 'operator') return a;
    renewed += 1;
    const password = staffPassword(process.env.SESSION_SECRET, a.uid);
    return { ...a, passwordHash: hashPassword(password), passwordSealed: vault.seal(password), updatedAt: now };
  });
  if (renewed > 0) saveAccounts();
  return renewed;
}

/** Adds the staff and farmers written in the code, once per version, so that whoever is deleted later stays deleted. */
function applyBuiltInRegister(): void {
  if (!workspaceCache) return;
  const since = Number(workspaceCache.settings?.registerVersion) || 0;
  if (since >= BUILT_IN_REGISTER_VERSION) return;
  writeServerBackup(`before-register-${backupStamp()}`);
  const { uidOf: _uidOf, addedStaff, addedFarmers, assigned, ...lists } = mergeRegister(workspaceCache, builtInRegister(since), new Date().toISOString());
  saveWorkspace({ ...workspaceCache, ...lists });
  syncCanalLog();
  const renewed = renewPasswords();
  const logins = addMissingAccounts();
  // Marked last: if the server stops halfway, the next start finishes the work
  saveWorkspace({ ...workspaceCache, settings: { ...workspaceCache.settings, registerVersion: BUILT_IN_REGISTER_VERSION } });
  console.log(`Built-in register: ${addedStaff} staff, ${addedFarmers} farmers, ${logins} logins added, ${renewed} passwords renewed, ${assigned} farmers assigned.`);
}

function recordAudit(session: { uid: string; displayName: string }, action: string, target: string, summary: string): void {
  if (!workspaceCache) return;
  const entry = {
    id: `aud_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    actorUid: session.uid,
    actorName: session.displayName,
    action,
    target: `accounts/${target}`,
    summary,
    createdAt: new Date().toISOString(),
  };
  saveWorkspace({ ...workspaceCache, auditLogs: [entry, ...workspaceCache.auditLogs] });
}

const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const DAILY_BACKUPS = 14;

/** Copy on the server's own disk, against mistakes and damaged files. Photos stay in their folder. */
function writeServerBackup(name: string): void {
  if (!workspaceCache) return;
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  writeJsonAtomic(path.join(BACKUP_DIR, `${name}.json`), {
    format: BACKUP_FORMAT,
    createdAt: new Date().toISOString(),
    workspace: workspaceCache,
    accounts: accountsCache,
    history: automation.storedHistory(),
    canalLog,
  });
}

function dailyBackup(): void {
  const name = `daily-${tashkentIso(Date.now()).slice(0, 10)}`;
  if (!workspaceCache || fs.existsSync(path.join(BACKUP_DIR, `${name}.json`))) return;
  writeServerBackup(name);
  const old = fs
    .readdirSync(BACKUP_DIR)
    .filter((x) => /^daily-\d{4}-\d{2}-\d{2}\.json$/.test(x))
    .sort()
    .slice(0, -DAILY_BACKUPS);
  for (const x of old) fs.rmSync(path.join(BACKUP_DIR, x), { force: true });
}

async function callTelegram(method: string, body: FormData | Record<string, unknown>): Promise<boolean> {
  const isForm = body instanceof FormData;
  const resp = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN?.trim()}/${method}`, {
    method: 'POST',
    headers: isForm ? undefined : { 'Content-Type': 'application/json' },
    body: isForm ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  return resp.ok;
}

async function sendTelegramPhoto(chatId: string, photoId: string, caption: string): Promise<TelegramResult> {
  if (process.env.TELEGRAM_BOT_TOKEN?.trim() && SAFE_ID_RE.test(photoId) && fs.existsSync(photoPath(photoId))) {
    try {
      const form = new FormData();
      form.set('chat_id', chatId);
      form.set('caption', caption.slice(0, 1000));
      form.set('photo', new Blob([fs.readFileSync(photoPath(photoId))], { type: 'image/jpeg' }), 'foto.jpg');
      if (await callTelegram('sendPhoto', form)) {
        return { ok: true, configured: true, message: 'Telegram xabari yuborildi.' };
      }
    } catch {
      // Fall back to a plain text message below
    }
  }
  return sendTelegramMessage(chatId, caption);
}

async function sendTelegramMessage(chatId: string, text: string): Promise<TelegramResult> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    return {
      ok: false,
      configured: false,
      message: 'Telegram bot tokeni (TELEGRAM_BOT_TOKEN) server sozlamalariga kiritilmagan.',
    };
  }
  if (!/^(-?\d{5,20}|@[a-zA-Z0-9_]{5,32})$/.test(chatId)) {
    return {
      ok: false,
      configured: true,
      message: 'Telegram Group/Chat ID noto‘g‘ri formatda (masalan: -1001234567890).',
    };
  }
  try {
    if (!(await callTelegram('sendMessage', { chat_id: chatId, text: text.slice(0, 2000) }))) {
      return { ok: false, configured: true, message: 'Telegram serveri xabar yuborishni rad etdi.' };
    }
    return { ok: true, configured: true, message: 'Telegram xabari yuborildi.' };
  } catch {
    return { ok: false, configured: true, message: 'Telegram bilan bog‘lanishda xatolik.' };
  }
}

const automation = createAutomation<ServerWorkspaceSnapshot>({
  getWorkspace: () => workspaceCache,
  saveWorkspace,
  loadState: () => readJsonSafe<AutomationState>(AUTOMATION_FILE),
  saveState: (state) => writeJsonAtomic(AUTOMATION_FILE, state),
  sendText: sendTelegramMessage,
  sendPhoto: sendTelegramPhoto,
});

const WEBHOOK_SECRET = crypto.createHmac('sha256', SESSION_SECRET).update('telegram-webhook').digest('hex');

/** Lets the bot answer /start with the chat ID a dispatcher needs to link a farmer. */
async function registerTelegramWebhook(): Promise<void> {
  const publicUrl = process.env.RENDER_EXTERNAL_URL;
  if (!publicUrl || !process.env.TELEGRAM_BOT_TOKEN?.trim()) return;
  try {
    const ok = await callTelegram('setWebhook', {
      url: `${publicUrl}/api/telegram/webhook`,
      secret_token: WEBHOOK_SECRET,
      allowed_updates: ['message'],
    });
    if (!ok) console.warn('Telegram rejected the webhook; check TELEGRAM_BOT_TOKEN.');
  } catch {
    console.warn('Telegram webhook could not be registered.');
  }
}

let weatherCache: { at: number; days: unknown[] } | null = null;

/** 7-day evapotranspiration and rain for Paxtachi (Open-Meteo, no key), cached for 3 hours. */
async function getWeather(): Promise<unknown[]> {
  if (weatherCache && Date.now() - weatherCache.at < 3 * 3_600_000) return weatherCache.days;
  const resp = await fetch(
    'https://api.open-meteo.com/v1/forecast?latitude=40.05&longitude=65.64&daily=et0_fao_evapotranspiration,precipitation_sum,temperature_2m_max&timezone=Asia%2FTashkent&forecast_days=7',
    { signal: AbortSignal.timeout(10_000) }
  );
  if (!resp.ok) throw new Error(`Weather request failed: ${resp.status}`);
  const { daily } = (await resp.json()) as { daily: Record<string, (number | string | null)[]> };
  const days = daily.time.map((date, i) => ({
    date,
    et0: Number(daily.et0_fao_evapotranspiration[i]) || 0,
    rain: Number(daily.precipitation_sum[i]) || 0,
    tMax: Number(daily.temperature_2m_max[i]) || 0,
  }));
  weatherCache = { at: Date.now(), days };
  return days;
}

/** False on Render without a disk: there everything is erased by the next deploy. */
function isStoragePermanent(): boolean {
  if (!process.env.RENDER) return true;
  try {
    const { dev } = fs.statSync(DATA_DIR);
    return dev !== fs.statSync('/').dev && dev !== fs.statSync(ROOT_DIR).dev;
  } catch {
    return false;
  }
}

async function start() {
  applyBuiltInRegister();

  const app = express();
  app.set('trust proxy', 1);

  const adminOnly = (req: Request, res: Response, next: NextFunction): void => {
    const session = getRequestSession(req);
    if (session?.role === 'admin') {
      next();
      return;
    }
    res.status(session ? 403 : 401).json({ error: 'Faqat administrator uchun.' });
  };

  // Registered before the general parser: a backup with photos is far larger than other requests
  app.post('/api/backup/restore', adminOnly, express.json({ limit: '200mb' }), (req: Request, res: Response) => {
    const backup = parseBackup(req.body);
    if (!backup) {
      res.status(400).json({ error: 'Bu zaxira fayli emas yoki u buzilgan. Hech narsa o‘zgartirilmadi.' });
      return;
    }
    writeServerBackup(`before-restore-${backupStamp()}`);
    fs.mkdirSync(PHOTOS_DIR, { recursive: true });
    for (const [id, image] of backup.photos) fs.writeFileSync(photoPath(id), image);
    if (backup.accounts) {
      accountsCache = backup.accounts as unknown as StoredAccount[];
      saveAccounts();
    }
    saveWorkspace({ ...backup.workspace, version: 0, updatedAt: '' });
    if (backup.history) automation.replaceHistory(backup.history);
    syncCanalLog(backup.canalLog ?? []);
    applyBuiltInRegister();
    res.json({ ok: true });
  });

  app.use(express.json({ limit: '8mb' }));

  app.get('/api/backup', adminOnly, (_req: Request, res: Response) => {
    if (!workspaceCache) {
      res.status(409).json({ error: 'Serverda hali ma’lumot yo‘q.' });
      return;
    }
    const photos: Record<string, string> = {};
    for (const { id } of workspaceCache.photoProofs) {
      if (SAFE_ID_RE.test(id) && fs.existsSync(photoPath(id))) {
        photos[id] = fs.readFileSync(photoPath(id)).toString('base64');
      }
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      format: BACKUP_FORMAT,
      createdAt: new Date().toISOString(),
      workspace: workspaceCache,
      accounts: accountsCache,
      history: automation.storedHistory(),
      canalLog,
      photos,
    });
  });

  app.post('/api/workspace/clear-samples', adminOnly, (_req: Request, res: Response) => {
    if (!workspaceCache) {
      res.status(409).json({ error: 'Serverda hali ma’lumot yo‘q.' });
      return;
    }
    writeServerBackup(`before-clear-${backupStamp()}`);
    // Photo files stay on disk, so that copy can still be restored in full
    saveWorkspace(withoutSamples(workspaceCache));
    if (workspaceCache.farmers.length === 0) automation.replaceHistory([]);
    syncCanalLog(canalLog.filter((e) => !e.demo));
    res.json({ ok: true });
  });

  /** Gives one head of canals exactly these canals; the ones not listed are taken from them. */
  app.post('/api/canals/assign', adminOnly, (req: Request, res: Response) => {
    const body = sanitizeRecordObject(req.body);
    const numbers = new Set(Array.isArray(body.canals) ? body.canals : []);
    const chief = workspaceCache?.operators.find((o) => o.uid === body.uid && o.role === 'operator');
    if (!workspaceCache || !chief || [...numbers].some((n) => !Number.isInteger(n) || Number(n) < 1 || Number(n) > CANAL_COUNT)) {
      res.status(400).json({ error: 'Kanal boshlig‘i yoki kanal raqami noto‘g‘ri.' });
      return;
    }
    const now = new Date().toISOString();
    const to = (h: WorkspaceRecord, uid: unknown, name: unknown) => ({
      ...h,
      responsibleUid: uid,
      responsibleName: name,
      previousUid: h.responsibleUid ?? '',
      responsibleSince: now,
      updatedAt: now,
    });
    const next = {
      ...workspaceCache,
      hydroposts: workspaceCache.hydroposts.map((h) =>
        numbers.has(h.canalNo) && h.responsibleUid !== chief.uid
          ? to(h, chief.uid, chief.displayName)
          : h.canalNo && !numbers.has(h.canalNo) && h.responsibleUid === chief.uid
            ? to(h, '', '')
            : h
      ),
    };
    saveWorkspace(next);
    syncCanalLog();
    res.json({ ok: true });
  });

  app.get('/healthz', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(clientIp)) {
      res.status(429).json({ error: 'Urinishlar juda ko‘p. Bir daqiqadan so‘ng urinib ko‘ring.' });
      return;
    }

    const body = (req.body ?? {}) as { login?: unknown; password?: unknown };
    const login = typeof body.login === 'string' ? body.login.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!login || !password) {
      res.status(400).json({ error: 'Login va parolni kiriting.' });
      return;
    }

    const normalizedLogin = login.toLowerCase();
    const isAdminLogin =
      safeEqualText(normalizedLogin, DASHBOARD_ADMIN_LOGIN.toLowerCase()) ||
      safeEqualText(normalizedLogin, DEFAULT_ADMIN_LOGIN.toLowerCase());
    const isAdminMatch =
      isAdminLogin && verifyPassword(password, DASHBOARD_ADMIN_PASSWORD_HASH);
    const isTabletMatch =
      safeEqualText(normalizedLogin, CONFIGURED_LOGIN.toLowerCase()) &&
      verifyPassword(password, CONFIGURED_PASSWORD_HASH);

    const managedMatch = !isAdminMatch && !isTabletMatch
      ? accountsCache.find(
          (a) =>
            !a.disabled &&
            safeEqualText(normalizedLogin, a.login.toLowerCase()) &&
            // Copied from the list, a password often brings a space along
            (verifyPassword(password, a.passwordHash) ||
              (password !== password.trim() && verifyPassword(password.trim(), a.passwordHash)))
        )
      : undefined;

    if (!isAdminMatch && !isTabletMatch && !managedMatch) {
      res.status(401).json({ error: 'Login yoki parol noto‘g‘ri.' });
      return;
    }

    if (managedMatch?.role === 'operator' && workspaceCache?.settings.deviceBindingEnabled) {
      const rawDevice = (req.body as { deviceId?: unknown }).deviceId;
      const deviceId = typeof rawDevice === 'string' && SAFE_ID_RE.test(rawDevice) ? rawDevice : '';
      if (!deviceId || (managedMatch.deviceId && managedMatch.deviceId !== deviceId)) {
        res.status(403).json({
          error: 'Bu hisob boshqa planshetga bog‘langan. Administrator bog‘lanishni bekor qilishi kerak.',
        });
        return;
      }
      if (!managedMatch.deviceId) {
        managedMatch.deviceId = deviceId;
        saveAccounts();
      }
    }

    const session: SessionPayload = isAdminMatch
      ? {
          uid: 'admin_local_01',
          displayName: 'Bosh Dispetcher',
          role: 'admin',
          tabletId: 'Markaziy-01',
          assignedMassif: 'Paxtachi tumani',
          exp: Date.now() + SESSION_TTL_MS,
        }
      : managedMatch
        ? {
            uid: managedMatch.uid,
            displayName: managedMatch.displayName,
            role: managedMatch.role,
            tabletId: managedMatch.tabletId,
            assignedMassif: managedMatch.assignedMassif,
            exp: Date.now() + SESSION_TTL_MS,
          }
        : {
            uid: 'tablet_local_01',
            displayName: 'Alisher Karimov',
            role: 'operator',
            tabletId: 'Planshet-01',
            assignedMassif: 'Ziyovuddin massivi',
            exp: Date.now() + SESSION_TTL_MS,
          };

    const token = signSession(session);
    setSessionCookie(req, res, token);
    res.json({ session, token });
  });

  app.get('/api/auth/session', (req: Request, res: Response) => {
    const session = getRequestSession(req);
    res.status(200).json({ session: session ?? null });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // ---- Shared Real-Time Workspace Sync API ----
  app.get('/api/workspace', (req: Request, res: Response) => {
    const session = getRequestSession(req);
    if (!session) {
      res.status(401).json({ error: 'Avval tizimga kiring.' });
      return;
    }
    res.json({ workspace: workspaceCache });
  });

  app.post('/api/workspace/seed', (req: Request, res: Response) => {
    const session = getRequestSession(req);
    if (!session) {
      res.status(401).json({ error: 'Avval tizimga kiring.' });
      return;
    }
    if (workspaceCache) {
      res.json({ workspace: workspaceCache, seeded: false });
      return;
    }
    if (session.role !== 'admin') {
      // Otherwise any tablet could fill an empty server with its own old copy
      res.status(403).json({ error: 'Bazani administrator yaratadi.' });
      return;
    }
    const body = sanitizeRecordObject(req.body);
    const snap = sanitizeRecordObject(body.snapshot);
    const now = new Date().toISOString();
    const initial: ServerWorkspaceSnapshot = {
      version: 1,
      dataVersion: Number(snap.dataVersion) || 2,
      updatedAt: now,
      farmers: Array.isArray(snap.farmers) ? (snap.farmers as WorkspaceRecord[]) : [],
      operators: Array.isArray(snap.operators) ? (snap.operators as WorkspaceRecord[]) : [],
      hydroposts: Array.isArray(snap.hydroposts) ? (snap.hydroposts as WorkspaceRecord[]) : [],
      incidents: Array.isArray(snap.incidents) ? (snap.incidents as WorkspaceRecord[]) : [],
      waterActions: Array.isArray(snap.waterActions) ? (snap.waterActions as WorkspaceRecord[]) : [],
      photoProofs: Array.isArray(snap.photoProofs) ? (snap.photoProofs as WorkspaceRecord[]) : [],
      notifications: Array.isArray(snap.notifications) ? (snap.notifications as WorkspaceRecord[]) : [],
      auditLogs: Array.isArray(snap.auditLogs) ? (snap.auditLogs as WorkspaceRecord[]) : [],
      schedules: Array.isArray(snap.schedules) ? (snap.schedules as WorkspaceRecord[]) : [],
      corrections: Array.isArray(snap.corrections) ? (snap.corrections as WorkspaceRecord[]) : [],
      settings: sanitizeRecordObject(snap.settings),
    };
    saveWorkspace(initial);
    applyBuiltInRegister();
    // The browser's copy may already carry the register's version, while the logins are gone from the server
    addMissingAccounts();
    res.json({ workspace: workspaceCache, seeded: true });
  });

  app.post('/api/workspace/op', (req: Request, res: Response) => {
    const session = getRequestSession(req);
    if (!session) {
      res.status(401).json({ error: 'Avval tizimga kiring.' });
      return;
    }
    if (!workspaceCache) {
      res.status(409).json({ error: 'Ish maydoni hali yaratilmagan.' });
      return;
    }

    const body = req.body as {
      op?: unknown;
      collection?: unknown;
      id?: unknown;
      payload?: unknown;
    };
    const op = typeof body.op === 'string' ? body.op : '';
    const coll = typeof body.collection === 'string' ? body.collection : '';
    const id = typeof body.id === 'string' ? body.id.trim() : '';

    if (!['save', 'patch', 'delete'].includes(op) || !SAFE_ID_RE.test(id)) {
      res.status(400).json({ error: 'Noto‘g‘ri so‘rov parametrlari.' });
      return;
    }

    const isAdmin = session.role === 'admin';
    const isStaff = isAdmin || session.role === 'dispatcher';
    const payload = sanitizeRecordObject(body.payload);
    const next: ServerWorkspaceSnapshot = {
      ...workspaceCache,
      farmers: [...workspaceCache.farmers],
      operators: [...workspaceCache.operators],
      hydroposts: [...workspaceCache.hydroposts],
      incidents: [...workspaceCache.incidents],
      waterActions: [...workspaceCache.waterActions],
      photoProofs: [...workspaceCache.photoProofs],
      notifications: [...workspaceCache.notifications],
      auditLogs: [...workspaceCache.auditLogs],
      schedules: [...(workspaceCache.schedules ?? [])],
      corrections: [...workspaceCache.corrections],
      settings: { ...workspaceCache.settings },
    };

    if (coll === 'settings') {
      if (!isAdmin || op !== 'save') {
        res.status(403).json({ error: 'Faqat administrator sozlamalarni o‘zgartira oladi.' });
        return;
      }
      next.settings = { ...next.settings, ...payload, updatedAt: new Date().toISOString() };
      saveWorkspace(next);
      res.json({ ok: true, version: next.version, updatedAt: next.updatedAt });
      return;
    }

    const key = COLLECTION_MAP[coll];
    if (!key || !Array.isArray(next[key])) {
      res.status(400).json({ error: 'Noma’lum to‘plam.' });
      return;
    }

    const canalIds = new Set(next.hydroposts.filter((h) => h.canalNo).map((h) => h.id));
    /** Tells the admin that a worker has put a field on the map. */
    const announceField = (farmer: WorkspaceRecord) => {
      const at = new Date().toISOString();
      const summary = `${String(farmer.name)}: ${String(farmer.contourNumber)}, ${String(farmer.areaHa)} ga, ${String(farmer.cropType)}`;
      next.auditLogs.unshift({
        id: `aud_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        actorUid: session.uid,
        actorName: session.displayName,
        action: 'DALA_QO‘SHILDI',
        target: `farmers/${farmer.id}`,
        summary,
        createdAt: at,
      });
      next.notifications.unshift({
        id: `ntf_field_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        targetUid: 'admin_local_01',
        targetTabletId: 'Admin',
        senderUid: session.uid,
        senderName: session.displayName,
        kind: 'message',
        body: `Xaritadan yangi dala qo‘shildi. ${summary}`,
        read: false,
        createdAt: at,
      });
    };

    /** Work done offline before a canal went to somebody else still counts. */
    const ownsCanal = (post: WorkspaceRecord, at: unknown): boolean =>
      post.responsibleUid === session.uid ||
      (post.previousUid === session.uid && String(at ?? '9') < String(post.responsibleSince ?? ''));

    if (coll === 'hydroposts' && op !== 'patch') {
      res.status(403).json({ error: 'Kanallar ro‘yxati o‘zgarmaydi.' });
      return;
    }

    // A correction changes readings, so its rules are applied here and never taken from the tablet
    if (coll === 'corrections' && op !== 'delete') {
      const lists = next as unknown as CorrectionLists;
      if (op === 'save') {
        if (lists.corrections.some((c) => c.id === id)) {
          res.json({ ok: true, version: workspaceCache.version, updatedAt: workspaceCache.updatedAt });
          return;
        }
        const at = new Date(Math.min(Date.now(), Date.parse(String(payload.createdAt)) || Date.now())).toISOString();
        const request = { ...payload, id, after: sanitizeRecordObject(payload.after), createdAt: at } as unknown as CorrectionRequest;
        const record = prepareCorrection(lists, request, {
          uid: session.uid,
          name: session.displayName,
          tabletId: session.tabletId,
        });
        if (typeof record === 'string') {
          res.status(400).json({ error: record });
          return;
        }
        Object.assign(next, addCorrection(lists, record));
      } else {
        if (!isAdmin) {
          res.status(403).json({ error: 'Tuzatishni faqat administrator tasdiqlaydi.' });
          return;
        }
        const request = lists.corrections.find((c) => c.id === id);
        const status = payload.status;
        if (request?.status !== 'pending' || (status !== 'approved' && status !== 'rejected')) {
          res.status(400).json({ error: 'Bu so‘rov allaqachon ko‘rib chiqilgan.' });
          return;
        }
        Object.assign(next, decideCorrection(lists, id, status, session.displayName));
        next.notifications.unshift({
          id: `ntf_${id}`.slice(0, 96),
          targetUid: request.operatorUid,
          targetTabletId: request.tabletId,
          senderUid: session.uid,
          senderName: session.displayName,
          kind: 'message',
          body: `${request.farmerName} (${request.contourNumber}): tuzatish so‘rovingiz ${status === 'approved' ? 'tasdiqlandi' : 'rad etildi'}. ${request.before.flowRateLps} → ${request.after.flowRateLps} l/s`,
          read: false,
          createdAt: new Date().toISOString(),
        });
      }
      saveWorkspace(next);
      res.json({ ok: true, version: next.version, updatedAt: next.updatedAt });
      return;
    }

    // RBAC checks per operation and collection
    if (op === 'delete') {
      if (!isAdmin && !(isStaff && coll === 'schedules')) {
        res.status(403).json({ error: 'O‘chirish huquqi yo‘q.' });
        return;
      }
      (next[key] as WorkspaceRecord[]) = (next[key] as WorkspaceRecord[]).filter((r) => r.id !== id);
      saveWorkspace(next);
      res.json({ ok: true, version: next.version, updatedAt: next.updatedAt });
      return;
    }

    if (op === 'save') {
      if (!isStaff && coll === 'farmers') {
        if (next.farmers.some((f) => f.id === id)) {
          // A resend after a lost response
          res.json({ ok: true, version: workspaceCache.version, updatedAt: workspaceCache.updatedAt });
          return;
        }
        const names = farmerNames(payload);
        const field = names.name.length < 3 ? 'Dala egasining ismini yozing.' : fieldFromTablet(payload, next.farmers, canalIds, id);
        if (typeof field === 'string') {
          res.status(400).json({ error: field });
          return;
        }
        const at = new Date().toISOString();
        const farmer: WorkspaceRecord = {
          id,
          ...names,
          ...field,
          assignedOperatorUid: session.uid,
          assignedOperatorName: session.displayName,
          assignedTabletId: session.tabletId,
          usedM3: 0,
          todayUsedM3: 0,
          flowRateLps: 0,
          status: 'closed',
          sessionStartMs: 0,
          accumulatedSeconds: 0,
          lastReason: '',
          addedBy: session.displayName,
          createdAt: at,
          updatedAt: at,
        };
        next.farmers.push(farmer);
        announceField(farmer);
        saveWorkspace(next);
        res.json({ ok: true, version: next.version, updatedAt: next.updatedAt });
        return;
      }
      if (!isStaff && !['waterActions', 'photoProofs', 'incidents'].includes(coll)) {
        res.status(403).json({ error: 'Ushbu ma’lumotni yozish huquqi yo‘q.' });
        return;
      }
      const list = next[key] as WorkspaceRecord[];
      let record: WorkspaceRecord = { ...payload, id };
      const existingIdx = list.findIndex((r) => r.id === id);
      if (existingIdx >= 0 && !isStaff) {
        // A resend after a lost response. Field staff may add evidence but never rewrite it.
        res.json({ ok: true, version: workspaceCache.version, updatedAt: workspaceCache.updatedAt });
        return;
      }
      if (!isStaff) {
        const author = coll === 'incidents' ? 'responsible' : 'operator';
        record[`${author}Uid`] = session.uid;
        record[`${author}Name`] = session.displayName;
        record.tabletId = session.tabletId;
      }
      if (coll === 'waterActions') record = verifyActionLocation(record, workspaceCache);
      const previous = existingIdx >= 0 ? list[existingIdx] : undefined;
      if (existingIdx >= 0) {
        list[existingIdx] = record;
      } else if (['waterActions', 'photoProofs', 'incidents', 'notifications', 'auditLogs'].includes(coll)) {
        list.unshift(record);
      } else {
        list.push(record);
      }
      saveWorkspace(next);
      if (!previous) automation.onCreated(coll, record);
      res.json({ ok: true, version: next.version, updatedAt: next.updatedAt });
      return;
    }

    if (op === 'patch') {
      let safePatch = payload;
      if (!isStaff) {
        if (coll === 'farmers') {
          safePatch = {};
          for (const [k, v] of Object.entries(payload)) {
            if (OPERATOR_FARMER_PATCH_KEYS.has(k)) safePatch[k] = v;
          }
          const farmer = next.farmers.find((f) => f.id === id);
          if (farmer && isNewPlace(farmer, payload)) {
            if (![farmer.assignedOperatorUid, farmer.secondOperatorUid].includes(session.uid)) {
              res.status(403).json({ error: 'Bu fermer sizga biriktirilmagan.' });
              return;
            }
            const field = fieldFromTablet(payload, next.farmers, canalIds, id);
            if (typeof field === 'string') {
              res.status(400).json({ error: field });
              return;
            }
            safePatch = { ...field, addedBy: session.displayName, updatedAt: new Date().toISOString() };
            announceField({ ...farmer, ...field });
          }
        } else if (coll === 'hydroposts') {
          // Only the head of a canal opens and closes it; the main canal is the administrator's
          const reading = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_FLOW_LPS;
          if (!reading(payload.flowRateLps) || !reading(payload.populationLps)) {
            res.status(400).json({ error: 'Suv o‘lchovi noto‘g‘ri kiritilgan.' });
            return;
          }
          const post = next.hydroposts.find((h) => h.id === id);
          if (!post?.canalNo || !ownsCanal(post, payload.measuredAt)) {
            res.status(403).json({ error: 'Bu kanal sizga biriktirilmagan.' });
            return;
          }
          const flow = payload.flowRateLps as number;
          // The part of the population is fixed, and all of the rest must belong to somebody
          const population = populationPart(flow);
          const asked = (Array.isArray(payload.shares) ? payload.shares : []).reduce((s, x) => s + (Number((x as CanalShare | null)?.lps) || 0), 0);
          if (flow > 0 && Math.abs(asked - (flow - population)) > 0.15) {
            res.status(400).json({ error: 'Suvning 25 foizi aholiga, qolgan hammasi tanlangan fermerlarga berilishi kerak.' });
            return;
          }
          const photo = next.photoProofs.find((p) => p.id === payload.photoId && p.canalId === id && p.operatorUid === session.uid);
          if (needsPhoto(post, flow, payload.paused === true) && (!photo || photo.id === post.photoId)) {
            res.status(400).json({ error: 'Kanalning jonli rasmi yo‘q. Rasmga olib, qayta saqlang.' });
            return;
          }
          const shares: CanalShare[] = [];
          for (const raw of Array.isArray(payload.shares) ? payload.shares.slice(0, 200) : []) {
            const { farmerId, lps } = sanitizeRecordObject(raw);
            const farmer = next.farmers.find((f) => f.id === farmerId);
            if (!farmer || shares.some((s) => s.farmerId === farmerId)) continue;
            const other = next.hydroposts.find((h) => h.canalNo && h.id !== id && h.id === farmer.hydropostId);
            if (!reading(lps) || (other?.responsibleUid && !ownsCanal(other, payload.measuredAt))) {
              res.status(400).json({
                error: reading(lps) ? `${String(farmer.name)}: bu dala boshqa boshliqning kanalida.` : 'Suv o‘lchovi noto‘g‘ri kiritilgan.',
              });
              return;
            }
            shares.push({ farmerId: farmer.id, lps: lps as number });
          }
          const at = new Date(Math.min(Date.now(), Date.parse(String(payload.measuredAt)) || Date.now())).toISOString();
          const given = { flowRateLps: flow, populationLps: population, paused: payload.paused === true, shares };
          safePatch = {
            ...canalPatch(post as unknown as Hydropost, given, session.displayName, at),
            status: postStatus(flow, Number(post.maxFlowRateLps) || 0),
            ...(photo ? { photoId: photo.id } : {}),
          };
          for (const h of next.hydroposts) {
            // A farmer takes water from one canal at a time
            if (h.id !== id && Array.isArray(h.shares) && h.shares.some((s: CanalShare) => shares.some((x) => x.farmerId === s.farmerId)))
              h.shares = h.shares.filter((s: CanalShare) => !shares.some((x) => x.farmerId === s.farmerId));
          }
          next.farmers = next.farmers.map((f) => (shares.some((s) => s.farmerId === f.id) ? { ...f, hydropostId: id } : f));
          next.notifications.unshift(...canalMessages(post, shares, flow, payload.paused === true, next.farmers, session, at));
          next.auditLogs.unshift({
              id: `aud_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
              actorUid: session.uid,
              actorName: session.displayName,
              action: 'SUV_O‘LCHOVI',
              target: `hydroposts/${id}`,
              summary: `${String(post.name)}: ${Number(post.flowRateLps) || 0} → ${flow} l/s, aholiga ${population} l/s, ${shares.length} ta fermerga`,
              createdAt: at,
          });
        } else if (coll === 'schedules') {
          safePatch = {};
          if (typeof payload.status === 'string') safePatch.status = payload.status;
          safePatch.updatedAt = new Date().toISOString();
        } else if (coll === 'notifications') {
          safePatch = { read: Boolean(payload.read) };
        } else {
          res.status(403).json({ error: 'Tahrirlash huquqi yo‘q.' });
          return;
        }
      }
      if (isStaff && coll === 'hydroposts') {
        const main = !next.hydroposts.find((h) => h.id === id)?.canalNo;
        const allowed = ['lossReason', 'lossReasonLps', 'lossReasonBy', 'updatedAt'];
        if (main) allowed.push('flowRateLps', 'populationLps', 'maxFlowRateLps', 'status', 'measuredAt', 'measuredBy', 'demo');
        const bad = ['flowRateLps', 'populationLps', 'maxFlowRateLps'].some(
          (k) => k in payload && !(typeof payload[k] === 'number' && payload[k] >= 0 && payload[k] <= MAX_FLOW_LPS)
        );
        if ('flowRateLps' in payload && !(main && isAdmin)) {
          res.status(403).json({
            error: main ? 'Bosh kanal suvini faqat administrator kiritadi.' : 'Kanalni faqat uning boshlig‘i planshetdan boshqaradi.',
          });
          return;
        }
        if (bad) {
          res.status(400).json({ error: 'Suv o‘lchovi noto‘g‘ri kiritilgan.' });
          return;
        }
        safePatch = Object.fromEntries(Object.entries(payload).filter(([k]) => allowed.includes(k)));
      }
      const list = next[key] as WorkspaceRecord[];
      const idx = list.findIndex((r) => r.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'Yozuv topilmadi.' });
        return;
      }
      const previous = list[idx];
      list[idx] = { ...previous, ...safePatch, id };
      if (coll === 'farmers') countIrrigation(previous, list[idx], next.waterActions);
      saveWorkspace(next);
      if (coll === 'hydroposts') {
        const post = list[idx] as unknown as Hydropost;
        const entry = isStaff ? null : canalLogEntry(post, Number(previous.flowRateLps) || 0, String(post.measuredAt));
        // Farmers who moved to this canal have left the shares of another one
        syncCanalLog(entry ? [...canalLog, entry] : canalLog);
      }
      res.json({ ok: true, version: next.version, updatedAt: next.updatedAt });
      return;
    }
  });

  app.get('/api/workspace/stream', (req: Request, res: Response) => {
    const session = getRequestSession(req);
    if (!session) {
      res.status(401).end();
      return;
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(`event: ready\ndata: ${JSON.stringify({ version: workspaceCache?.version ?? 0 })}\n\n`);
    sseClients.add(res);

    const ping = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(ping);
        sseClients.delete(res);
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(ping);
      sseClients.delete(res);
    });
  });

  // ---- Live tablet status, usage history, weather, photos ----
  app.post('/api/heartbeat', (req: Request, res: Response) => {
    const session = getRequestSession(req);
    if (!session) {
      res.status(401).json({ error: 'Avval tizimga kiring.' });
      return;
    }
    automation.heartbeat(session.uid, session.displayName, session.tabletId, sanitizeRecordObject(req.body));
    res.json({ ok: true });
  });

  const staffOnly = (req: Request, res: Response): boolean => {
    const session = getRequestSession(req);
    if (session && session.role !== 'operator') return true;
    res.status(session ? 403 : 401).json({ error: session ? 'Ruxsat yo‘q.' : 'Avval tizimga kiring.' });
    return false;
  };

  app.get('/api/presence', (req: Request, res: Response) => {
    if (staffOnly(req, res)) res.json({ presence: automation.getPresence() });
  });

  app.get('/api/history', (req: Request, res: Response) => {
    if (staffOnly(req, res)) res.json({ history: automation.getHistory() });
  });

  app.get('/api/canals/log', (req: Request, res: Response) => {
    if (!staffOnly(req, res)) return;
    const from = Number(req.query.from);
    res.json({ log: from > 0 ? logSince(canalLog, new Date(Math.min(from, Date.now())).toISOString()) : canalLog });
  });

  app.get('/api/weather', async (req: Request, res: Response) => {
    if (!staffOnly(req, res)) return;
    try {
      res.json({ days: await getWeather() });
    } catch {
      res.status(502).json({ error: 'Ob-havo ma’lumoti olinmadi.' });
    }
  });

  app.get('/api/photos/:id', (req: Request, res: Response) => {
    if (!getRequestSession(req)) {
      res.status(401).end();
      return;
    }
    const id = String(req.params.id);
    if (!SAFE_ID_RE.test(id) || !fs.existsSync(photoPath(id))) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=604800');
    res.send(fs.readFileSync(photoPath(id)));
  });

  app.post('/api/telegram/webhook', (req: Request, res: Response) => {
    if (!safeEqualText(String(req.headers['x-telegram-bot-api-secret-token'] ?? ''), WEBHOOK_SECRET)) {
      res.status(403).end();
      return;
    }
    const message = (req.body as { message?: { text?: unknown; chat?: { id?: unknown } } } | undefined)?.message;
    if (typeof message?.text === 'string' && message.text.startsWith('/start') && message.chat?.id) {
      void sendTelegramMessage(
        String(message.chat.id),
        `Assalomu alaykum! Chat ID: ${message.chat.id}\nSuv ochilishi va yopilishi haqida xabar olish uchun shu raqamni dispetcherga bering.`
      );
    }
    res.json({ ok: true });
  });

  // ---- Managed Operator Accounts API ----
  app.get('/api/accounts', (req: Request, res: Response) => {
    const session = getRequestSession(req);
    if (!session) {
      res.status(401).json({ error: 'Avval tizimga kiring.' });
      return;
    }
    if (session.role !== 'admin' && session.role !== 'dispatcher') {
      res.status(403).json({ error: 'Ruxsat yo‘q.' });
      return;
    }
    res.json({ accounts: accountsCache.map(publicAccount), permanent: isStoragePermanent() });
  });

  /** Adds the staff and farmers of a register file, with a login for everybody. */
  app.post('/api/register/import', adminOnly, (req: Request, res: Response) => {
    const register = parseRegister(req.body, CANAL_COUNT);
    if (!register) {
      res.status(400).json({ error: 'Bu ro‘yxat fayli emas yoki u buzilgan. Hech narsa o‘zgartirilmadi.' });
      return;
    }
    if (!workspaceCache) {
      res.status(409).json({ error: 'Serverda hali ma’lumot yo‘q.' });
      return;
    }
    writeServerBackup(`before-register-${backupStamp()}`);
    const { uidOf, addedStaff, addedFarmers, assigned, ...lists } = mergeRegister(workspaceCache, register, new Date().toISOString());
    saveWorkspace({ ...workspaceCache, ...lists });
    syncCanalLog();
    let logins = 0;
    for (const s of register.staff) {
      const member = workspaceCache.operators.find((o) => o.uid === uidOf.get(s.id));
      if (!s.login || !member || member.tabletId || loginTaken(s.login) || accountsCache.some((a) => a.uid === member.uid)) continue;
      addAccount(
        {
          login: s.login,
          password: s.password,
          displayName: String(member.displayName),
          role: 'operator',
          tabletId: s.tabletId || s.login,
          assignedMassif: '',
        },
        member
      );
      logins += 1;
    }
    logins += addMissingAccounts();
    const session = getRequestSession(req);
    if (session) recordAudit(session, 'RO‘YXAT_YUKLANDI', 'all', `${addedStaff} ta xodim, ${addedFarmers} ta fermer, ${logins} ta login, ${assigned} ta fermer biriktirildi`);
    res.json({ staff: addedStaff, farmers: addedFarmers, logins, assigned });
  });

  app.post('/api/accounts/bulk', adminOnly, (req: Request, res: Response) => {
    const created = addMissingAccounts();
    const session = getRequestSession(req);
    if (session && created > 0) recordAudit(session, 'LOGIN_YARATILDI', 'all', `${created} ta xodimga login va parol yaratildi`);
    res.json({ created });
  });

  app.get('/api/accounts/credentials', adminOnly, (req: Request, res: Response) => {
    const order = new Map((workspaceCache?.operators ?? []).map((o, i) => [o.uid, { i, phone: String(o.phone ?? '') }]));
    const rows = accountsCache
      .filter((a) => a.role !== 'admin')
      .sort((a, b) => (order.get(a.uid)?.i ?? 9999) - (order.get(b.uid)?.i ?? 9999))
      .map((a) => ({
        id: a.id,
        displayName: a.displayName,
        phone: order.get(a.uid)?.phone ?? '',
        login: a.login,
        password: vault.open(a.passwordSealed),
        tabletId: a.tabletId,
      }));
    const session = getRequestSession(req);
    if (session) recordAudit(session, 'PAROLLAR_KO‘RILDI', 'all', `${rows.length} ta login va parol ko‘rildi`);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ rows });
  });

  app.post('/api/accounts', (req: Request, res: Response) => {
    const session = getRequestSession(req);
    if (!session || session.role !== 'admin') {
      res.status(403).json({ error: 'Faqat administrator xodim yarata oladi.' });
      return;
    }
    const body = req.body as {
      login?: unknown;
      password?: unknown;
      displayName?: unknown;
      tabletId?: unknown;
      assignedMassif?: unknown;
      role?: unknown;
      staffUid?: unknown;
    };
    const login = typeof body.login === 'string' ? body.login.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
    const tabletId = typeof body.tabletId === 'string' ? body.tabletId.trim() : '';
    const assignedMassif =
      typeof body.assignedMassif === 'string' ? body.assignedMassif.trim() : 'Ziyovuddin massivi';
    const role: UserRole =
      body.role === 'dispatcher' || body.role === 'admin' ? body.role : 'operator';

    if (login.length < 3 || password.length < 6 || !displayName || !tabletId) {
      res.status(400).json({ error: 'Login (kamida 3), parol (kamida 6), ism va planshet ID ni kiriting.' });
      return;
    }
    if (login.includes('@')) {
      // The login screen sends anything containing "@" to Firebase, so such an account could never sign in
      res.status(400).json({ error: 'Loginda "@" belgisi bo‘lmasligi kerak.' });
      return;
    }
    if (loginTaken(login)) {
      res.status(409).json({ error: 'Bu login allaqachon band.' });
      return;
    }

    // A login for somebody already in the staff register keeps their fields and canals
    const member = body.staffUid ? workspaceCache?.operators.find((o) => o.uid === body.staffUid && !o.tabletId) : undefined;
    if (body.staffUid && (!member || role !== 'operator' || accountsCache.some((a) => a.uid === body.staffUid))) {
      res.status(400).json({ error: 'Bu xodimga login ochib bo‘lmaydi.' });
      return;
    }

    const account = addAccount({ login, password, displayName, role, tabletId, assignedMassif }, member);
    recordAudit(session, 'LOGIN_YARATILDI', account.id, `${account.displayName}: ${account.login}`);
    res.status(201).json({ account: publicAccount(account) });
  });

  app.patch('/api/accounts/:id', (req: Request, res: Response) => {
    const session = getRequestSession(req);
    if (!session || session.role !== 'admin') {
      res.status(403).json({ error: 'Faqat administrator o‘zgartira oladi.' });
      return;
    }
    const id = String(req.params.id || '');
    const idx = accountsCache.findIndex((a) => a.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Hisob topilmadi.' });
      return;
    }
    const body = req.body as {
      login?: unknown;
      password?: unknown;
      disabled?: unknown;
      displayName?: unknown;
      tabletId?: unknown;
      assignedMassif?: unknown;
      resetDevice?: unknown;
    };
    const prev = accountsCache[idx];
    const login = typeof body.login === 'string' ? body.login.trim() : prev.login;
    if (login !== prev.login) {
      if (login.length < 3 || login.length > 60 || login.includes('@')) {
        res.status(400).json({ error: 'Login kamida 3 belgi bo‘lsin va unda "@" bo‘lmasin.' });
        return;
      }
      if (login.toLowerCase() !== prev.login.toLowerCase() && loginTaken(login)) {
        res.status(409).json({ error: 'Bu login allaqachon band.' });
        return;
      }
    }
    if (typeof body.password === 'string' && body.password.length < 6) {
      res.status(400).json({ error: 'Parol kamida 6 ta belgidan iborat bo‘lishi kerak.' });
      return;
    }
    const updated: StoredAccount = {
      ...prev,
      login,
      displayName:
        typeof body.displayName === 'string' && body.displayName.trim()
          ? body.displayName.trim().slice(0, 80)
          : prev.displayName,
      tabletId:
        typeof body.tabletId === 'string' && body.tabletId.trim()
          ? body.tabletId.trim().slice(0, 40)
          : prev.tabletId,
      assignedMassif:
        typeof body.assignedMassif === 'string' && body.assignedMassif.trim()
          ? body.assignedMassif.trim().slice(0, 80)
          : prev.assignedMassif,
      disabled: typeof body.disabled === 'boolean' ? body.disabled : prev.disabled,
      deviceId: body.resetDevice === true ? undefined : prev.deviceId,
      passwordHash:
        typeof body.password === 'string' && body.password.length >= 6
          ? hashPassword(body.password)
          : prev.passwordHash,
      passwordSealed:
        typeof body.password === 'string' && body.password.length >= 6 && prev.role !== 'admin'
          ? vault.seal(body.password)
          : prev.passwordSealed,
      updatedAt: new Date().toISOString(),
    };
    accountsCache[idx] = updated;
    saveAccounts();

    if (workspaceCache) {
      saveWorkspace({
        ...workspaceCache,
        farmers: withTablet(workspaceCache.farmers, updated.uid, updated.tabletId, updated.displayName),
        operators: workspaceCache.operators.map((o) =>
          o.id === updated.uid
            ? {
                ...o,
                displayName: updated.displayName,
                tabletId: updated.tabletId,
                assignedMassif: updated.assignedMassif,
                isOnline: updated.disabled ? false : o.isOnline,
                updatedAt: updated.updatedAt,
              }
            : o
        ),
      });
    }

    res.json({ account: publicAccount(updated) });
  });

  app.delete('/api/accounts/:id', (req: Request, res: Response) => {
    const session = getRequestSession(req);
    if (!session || session.role !== 'admin') {
      res.status(403).json({ error: 'Faqat administrator o‘chira oladi.' });
      return;
    }
    const id = String(req.params.id || '');
    const target = accountsCache.find((a) => a.id === id);
    if (!target) {
      res.status(404).json({ error: 'Hisob topilmadi.' });
      return;
    }
    accountsCache = accountsCache.filter((a) => a.id !== id);
    saveAccounts();
    if (workspaceCache) {
      saveWorkspace({
        ...workspaceCache,
        // Somebody from the staff register only loses the login, not their place in the list
        operators: workspaceCache.operators.flatMap((o) =>
          o.id !== target.uid ? [o] : o.registered ? [{ ...o, tabletId: '', isOnline: false }] : []
        ),
        farmers: withTablet(workspaceCache.farmers, target.uid, ''),
      });
    }
    res.json({ ok: true });
  });

  // ---- Server-Side Telegram Alert Proxy ----
  app.post('/api/telegram/notify', async (req: Request, res: Response) => {
    const session = getRequestSession(req);
    if (!session || session.role === 'operator') {
      res.status(403).json({ ok: false, configured: false, message: 'Ruxsat yo‘q.' });
      return;
    }
    const body = req.body as { chatId?: unknown; text?: unknown };
    const cfgChatId =
      typeof workspaceCache?.settings?.telegramGroupId === 'string'
        ? workspaceCache.settings.telegramGroupId.trim()
        : '';
    const chatId =
      typeof body.chatId === 'string' && body.chatId.trim() ? body.chatId.trim() : cfgChatId;
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!chatId || !text) {
      res.status(400).json({ ok: false, configured: false, message: 'Chat ID va xabar matni kerak.' });
      return;
    }
    const result = await sendTelegramMessage(chatId, text);
    res.json(result);
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Topilmadi.' });
  });

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const status = Number((err as { status?: number } | null)?.status) || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({
      error: status === 413 ? 'Yuborilgan ma’lumot hajmi juda katta.' : status < 500 ? 'Noto‘g‘ri so‘rov.' : 'Server xatosi.',
    });
  });

  if (!isProd) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });

  const runTick = async () => {
    try {
      dailyBackup();
    } catch (err) {
      console.error('Daily backup failed:', err);
    }
    await automation.tick().catch((err) => console.error('Automation failed:', err));
  };
  void runTick();
  setInterval(runTick, 60_000);
  void registerTelegramWebhook();
}

start().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
