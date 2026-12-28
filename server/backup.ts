// Backup files: what they contain, and checking one before it replaces live data.
import crypto from 'node:crypto';

export const BACKUP_FORMAT = 'raqamli-suv-backup';

type Rec = { id: string; [key: string]: unknown };

export const WORKSPACE_LISTS = [
  'farmers',
  'operators',
  'hydroposts',
  'incidents',
  'waterActions',
  'photoProofs',
  'notifications',
  'auditLogs',
  'schedules',
] as const;

export interface ParsedBackup {
  workspace: Record<(typeof WORKSPACE_LISTS)[number], Rec[]> & {
    dataVersion: number;
    settings: Record<string, unknown>;
  };
  /** Null when the file carries no accounts; the current ones stay then. */
  accounts: Rec[] | null;
  photos: Map<string, Buffer>;
}

const ID_RE = /^[a-zA-Z0-9_-]{1,96}$/;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isRecord = (v: unknown): v is Rec => isObject(v) && typeof v.id === 'string' && ID_RE.test(v.id);

function isAccount(v: unknown): v is Rec {
  return (
    isRecord(v) &&
    ['uid', 'login', 'displayName', 'tabletId', 'assignedMassif'].every((k) => typeof v[k] === 'string') &&
    typeof v.passwordHash === 'string' &&
    /^[0-9a-f]+:[0-9a-f]{32,}$/i.test(v.passwordHash) &&
    ['admin', 'dispatcher', 'operator'].includes(String(v.role)) &&
    typeof v.disabled === 'boolean'
  );
}

/** Returns null unless the whole file is sound: half a restore would be worse than none. */
export function parseBackup(raw: unknown): ParsedBackup | null {
  if (!isObject(raw) || raw.format !== BACKUP_FORMAT || !isObject(raw.workspace)) return null;
  const source = raw.workspace;
  if (!isObject(source.settings)) return null;
  const lists = {} as Record<(typeof WORKSPACE_LISTS)[number], Rec[]>;
  for (const key of WORKSPACE_LISTS) {
    const list = source[key] ?? [];
    if (!Array.isArray(list) || !list.every(isRecord)) return null;
    lists[key] = list;
  }
  if (raw.accounts !== undefined && !(Array.isArray(raw.accounts) && raw.accounts.every(isAccount))) return null;
  const photos = new Map<string, Buffer>();
  if (raw.photos !== undefined) {
    if (!isObject(raw.photos)) return null;
    for (const [id, data] of Object.entries(raw.photos)) {
      if (!ID_RE.test(id) || typeof data !== 'string') return null;
      photos.set(id, Buffer.from(data, 'base64'));
    }
  }
  return {
    workspace: { ...lists, dataVersion: Number(source.dataVersion) || 2, settings: source.settings },
    accounts: (raw.accounts as Rec[] | undefined) ?? null,
    photos,
  };
}

// The sample records every new installation used to start with
const SAMPLE_FARMERS = new Set([
  'farm_bahrom_412',
  'farm_jumanazar_208',
  'farm_azamat_115',
  'farm_shavkat_341',
  'farm_shoira_089',
]);
const SAMPLE_OPERATORS = new Set(['op_jasur_18', 'op_farhod_07']);
const SAMPLE_INCIDENTS = new Set(['inc_2408', 'inc_2407', 'inc_2405']);
const SAMPLE_FLOWS: Record<string, number> = {
  hp_boston_pk0: 1840,
  hp_boston_pk24: 820,
  hp_boston_pk42: 610,
  hp_oqoltin_pk12: 980,
  hp_yangiyer_pk08: 600,
};

type Lists = { [K in (typeof WORKSPACE_LISTS)[number]]: Rec[] };

export function withoutSamples<W extends Lists>(ws: W): W {
  const real = (r: Rec) => !SAMPLE_FARMERS.has(String(r.farmerId));
  return {
    ...ws,
    farmers: ws.farmers.filter((f) => !SAMPLE_FARMERS.has(f.id)),
    operators: ws.operators.filter((o) => !SAMPLE_OPERATORS.has(o.id)),
    incidents: ws.incidents.filter((i) => !SAMPLE_INCIDENTS.has(i.id)),
    schedules: ws.schedules.filter(real),
    waterActions: ws.waterActions.filter(real),
    photoProofs: ws.photoProofs.filter(real),
    notifications: ws.notifications.filter((n) => ![...SAMPLE_FARMERS].some((id) => n.id.startsWith(`ntf_limit_${id}_`))),
    // The posts themselves stay; only readings nobody has replaced yet are cleared
    hydroposts: ws.hydroposts.map((h) =>
      SAMPLE_FLOWS[h.id] !== undefined && h.flowRateLps === SAMPLE_FLOWS[h.id]
        ? { ...h, flowRateLps: 0, waterLevelCm: 0, pressureBar: 0, gateOpenPercent: 0, status: 'normal' }
        : h
    ),
  };
}

export const backupStamp = (): string =>
  `${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(2).toString('hex')}`;
