import type { Farmer, WaterAction } from '../types';

/** One irrigation: from opening the gate to its final close. Pauses do not split it. */
export interface Irrigation {
  startMs: number;
  /** Final close, or the last pause / now while it is unfinished. */
  endMs: number;
  state: 'running' | 'paused' | 'done';
  /** Null when the opening was never recorded, so the volume is unknown. */
  volumeM3: number | null;
  operatorName: string;
  reason: string;
}

export type IrrigationPeriod = 'today' | '7d' | '30d' | 'season';

export interface FarmerIrrigation {
  farmer: Farmer;
  /** Irrigations that took place, at least partly, within the period; newest first. */
  irrigations: Irrigation[];
  count: number;
  /** Water received within the period. */
  volumeM3: number;
  /** Season total including water flowing right now. */
  seasonM3: number;
  lastMs: number | null;
}

/** The season total plus what an open field has received since it was opened. */
export function liveSeasonM3(f: Farmer, now: number): number {
  if (f.status !== 'open' || !f.sessionStartMs) return f.usedM3 || 0;
  const seconds = Math.max(0, (now - f.sessionStartMs) / 1000);
  return (f.usedM3 || 0) + (seconds * Math.max(1, f.flowRateLps || 36)) / 1000;
}

export function periodStartMs(period: IrrigationPeriod, now: number): number {
  if (period === 'season') return 0;
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  if (period === '7d') midnight.setDate(midnight.getDate() - 6);
  if (period === '30d') midnight.setDate(midnight.getDate() - 29);
  return midnight.getTime();
}

/** `actions` must belong to this farmer and run from oldest to newest. */
function buildIrrigations(farmer: Farmer, actions: WaterAction[], now: number): Irrigation[] {
  const out: Irrigation[] = [];
  let current: Irrigation | null = null;
  let startVolume: number | null = null;

  for (const a of actions) {
    const at = Date.parse(a.createdAt);
    if (!current) {
      const opened = a.actionType === 'open';
      current = {
        startMs: opened ? at : at - (a.durationSeconds || 0) * 1000,
        endMs: at,
        state: 'running',
        volumeM3: null,
        operatorName: a.operatorName,
        reason: a.reason,
      };
      startVolume = opened ? a.volumeM3 : null;
      out.push(current);
    }
    current.endMs = at;
    // volumeM3 of an action is the season reading at that moment
    if (startVolume !== null) current.volumeM3 = Math.max(0, a.volumeM3 - startVolume);
    current.state = a.actionType === 'close' ? 'done' : a.actionType === 'pause' ? 'paused' : 'running';
    if (a.actionType === 'close') current = null;
  }

  if (farmer.status === 'open') {
    if (!current) {
      startVolume = farmer.usedM3 || 0;
      current = {
        startMs: farmer.sessionStartMs || now,
        endMs: now,
        state: 'running',
        volumeM3: 0,
        operatorName: farmer.assignedOperatorName,
        reason: farmer.lastReason ?? '',
      };
      out.push(current);
    }
    current.endMs = now;
    current.state = 'running';
    if (startVolume !== null) current.volumeM3 = Math.max(0, liveSeasonM3(farmer, now) - startVolume);
  }
  return out;
}

/** The opening, pauses and closing of the irrigation this action belongs to, oldest first. */
export function sameIrrigation(action: WaterAction, actions: WaterAction[]): WaterAction[] {
  const own = actions
    .filter((a) => a.farmerId === action.farmerId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const at = own.findIndex((a) => a.id === action.id);
  let from = at;
  while (from > 0 && own[from - 1].actionType !== 'close') from -= 1;
  let to = at;
  while (to < own.length - 1 && own[to].actionType !== 'close') to += 1;
  return own.slice(from, to + 1);
}

/** Season reading at a moment, interpolated between the recorded readings. */
function readingAt(readings: { t: number; v: number }[], t: number): number {
  const next = readings.findIndex((r) => r.t > t);
  if (next === -1) return readings.at(-1)?.v ?? 0;
  if (next === 0) return readings[0].v;
  const a = readings[next - 1];
  const b = readings[next];
  return a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t);
}

export function summarizeIrrigation(
  farmers: Farmer[],
  waterActions: WaterAction[],
  period: IrrigationPeriod,
  now = Date.now()
): FarmerIrrigation[] {
  const byFarmer = new Map<string, WaterAction[]>();
  for (const a of waterActions) {
    if (!a.createdAt) continue;
    const list = byFarmer.get(a.farmerId);
    if (list) list.push(a);
    else byFarmer.set(a.farmerId, [a]);
  }
  const from = periodStartMs(period, now);

  return farmers.map((farmer) => {
    const actions = (byFarmer.get(farmer.id) ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const all = buildIrrigations(farmer, actions, now);
    const irrigations = all.filter((i) => i.endMs >= from).reverse();
    const seasonM3 = liveSeasonM3(farmer, now);

    const readings = actions.map((a) => ({ t: Date.parse(a.createdAt), v: a.volumeM3 }));
    if (farmer.status === 'open' && farmer.sessionStartMs) {
      readings.push({ t: farmer.sessionStartMs, v: farmer.usedM3 || 0 }, { t: now, v: seasonM3 });
      readings.sort((a, b) => a.t - b.t);
    }
    return {
      farmer,
      irrigations,
      // The server keeps only recent actions; its counter also covers the older ones
      count: period === 'season' ? Math.max(all.length, farmer.irrigationCount ?? 0) : irrigations.length,
      volumeM3:
        period === 'season' ? seasonM3 : Math.max(0, readingAt(readings, now) - readingAt(readings, from)),
      seasonM3,
      lastMs: all.at(-1)?.endMs ?? null,
    };
  });
}

/** Nothing in the period, and for the whole season no recorded water either. */
export function isNotIrrigated(row: FarmerIrrigation): boolean {
  return row.count === 0 && row.volumeM3 <= 0;
}

export type RoundState = 'done' | 'now' | 'waiting';

/** Where a field stands with its n-th irrigation of the season; `row` must be a season summary. */
export function roundState(row: FarmerIrrigation, n: number): { state: RoundState; irrigation?: Irrigation } {
  if (n > row.count) return { state: 'waiting' };
  // Newest first; the oldest ones may be counted by the server but no longer kept in detail
  const irrigation = row.irrigations[row.count - n];
  const unfinished = n === row.count && irrigation !== undefined && irrigation.state !== 'done';
  return { state: unfinished ? 'now' : 'done', irrigation };
}
