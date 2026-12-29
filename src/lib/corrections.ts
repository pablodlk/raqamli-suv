import type { Farmer, FlowCorrection, FlowEntry, WaterAction } from '../types';
import { flowEnteredBy } from './balance.ts';
import { sameIrrigation } from './irrigation.ts';

// Shared with the server, which decides; a tablet runs the same rules to work without internet.

const MAX_ENTRY_LPS = 5000;
const DAY_MS = 86_400_000;

export interface CorrectionLists {
  farmers: Farmer[];
  waterActions: WaterAction[];
  corrections: FlowCorrection[];
}

export interface CorrectionRequest {
  id: string;
  actionId: string;
  after: FlowEntry;
  note: string;
  createdAt: string;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/** The reason without the crop the tablet adds after it. */
export const plainReason = (reason: string): string => reason.split(' · ')[0];

const entryOf = (a: WaterAction, f: Farmer): FlowEntry => ({
  flowRateLps: a.flowRateLps,
  plannedDurationDays: a.plannedDurationDays || f.plannedDurationDays || 0,
  reason: plainReason(a.reason),
});

/** The entry a worker can still correct on this field, and what has been corrected in that irrigation. */
export function correctable(farmer: Farmer, ws: Pick<CorrectionLists, 'waterActions' | 'corrections'>) {
  const action = flowEnteredBy(farmer.id, ws.waterActions);
  if (!action) return null;
  const steps = new Set(sameIrrigation(action, ws.waterActions).map((a) => a.id));
  const earlier = ws.corrections
    .filter((c) => steps.has(c.actionId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { action, entry: entryOf(action, farmer), earlier, free: earlier.length === 0 };
}

/** Checks a worker's correction: the first of an irrigation counts at once, later ones wait for the admin. */
export function prepareCorrection(
  ws: CorrectionLists,
  request: CorrectionRequest,
  author: { uid: string; name: string; tabletId: string }
): FlowCorrection | string {
  const target = ws.waterActions.find((a) => a.id === request.actionId);
  const farmer = target && ws.farmers.find((f) => f.id === target.farmerId);
  const current = farmer && correctable(farmer, ws);
  if (!target || !farmer || current?.action.id !== target.id) return 'Bu yozuv endi oxirgisi emas, uni tuzatib bo‘lmaydi.';
  if (current.earlier.some((c) => c.status === 'pending')) return 'Oldingi so‘rov hali ko‘rib chiqilmagan.';
  const { flowRateLps, plannedDurationDays, reason } = request.after;
  const days = Number(plannedDurationDays);
  if (!(typeof flowRateLps === 'number' && flowRateLps > 0 && flowRateLps <= MAX_ENTRY_LPS)) return 'Suv oqimi noto‘g‘ri kiritilgan.';
  if (!(Number.isInteger(days) && days >= 0 && days <= 365)) return 'Muddat noto‘g‘ri kiritilgan.';
  const after: FlowEntry = {
    flowRateLps: round1(flowRateLps),
    plannedDurationDays: days,
    reason: plainReason(String(reason ?? '')).trim().slice(0, 200) || current.entry.reason,
  };
  return {
    id: request.id,
    farmerId: farmer.id,
    farmerName: farmer.name,
    farmName: farmer.farmName,
    contourNumber: farmer.contourNumber,
    massif: farmer.massif,
    actionId: target.id,
    operatorUid: author.uid,
    operatorName: author.name,
    tabletId: author.tabletId,
    before: current.entry,
    after,
    note: String(request.note ?? '').trim().slice(0, 240),
    status: current.free ? 'applied' : 'pending',
    createdAt: request.createdAt,
  };
}

/** The action being corrected with the readings after it, oldest first. */
function following(c: FlowCorrection, actions: WaterAction[]): WaterAction[] {
  const own = actions.filter((a) => a.farmerId === c.farmerId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const from = own.findIndex((a) => a.id === c.actionId);
  return from < 0 ? [] : own.slice(from);
}

/** How the season total changes: only the water that flowed under the wrong figure is counted again. */
export function correctionDeltaM3(c: FlowCorrection, ws: Pick<CorrectionLists, 'farmers' | 'waterActions'>, now: number): number {
  const [target, next] = following(c, ws.waterActions);
  if (!target || !(target.flowRateLps > 0)) return 0;
  if (next) return (next.volumeM3 - target.volumeM3) * (c.after.flowRateLps / target.flowRateLps - 1);
  const farmer = ws.farmers.find((f) => f.id === c.farmerId);
  if (farmer?.status !== 'open' || !farmer.sessionStartMs) return 0;
  return ((c.after.flowRateLps - target.flowRateLps) * Math.max(0, now - farmer.sessionStartMs)) / 1_000_000;
}

function applyCorrection<W extends CorrectionLists>(ws: W, c: FlowCorrection, now: number): W {
  const [target, ...later] = following(c, ws.waterActions);
  const farmer = ws.farmers.find((f) => f.id === c.farmerId);
  if (!target || !farmer) return ws;
  const next = later[0];
  const delta = next ? correctionDeltaM3(c, ws, now) : 0;
  const shifted = new Set(later.map((a) => a.id));
  const tail = target.reason.split(' · ').slice(1);
  const reason =
    target.actionType === 'measure'
      ? target.reason.replace(/→ [\d.]+ l\/s$/, `→ ${c.after.flowRateLps} l/s`)
      : [c.after.reason, ...tail].join(' · ');

  const nextFarmer: Farmer = { ...farmer, usedM3: Math.max(0, round1(farmer.usedM3 + delta)), updatedAt: new Date(now).toISOString() };
  if (next) {
    const midnight = new Date(now).setHours(0, 0, 0, 0);
    const from = Date.parse(target.createdAt);
    const to = Date.parse(next.createdAt);
    const todayShare = to > from ? Math.max(0, to - Math.max(from, midnight)) / (to - from) : 0;
    nextFarmer.todayUsedM3 = Math.max(0, round1(farmer.todayUsedM3 + delta * todayShare));
    if (farmer.status === 'closed' || farmer.status === 'over_limit')
      nextFarmer.status = farmer.seasonalLimitM3 > 0 && nextFarmer.usedM3 > farmer.seasonalLimitM3 ? 'over_limit' : 'closed';
  } else if (farmer.status === 'open') {
    // Still running: the open part is always counted from its start at the current flow
    nextFarmer.flowRateLps = c.after.flowRateLps;
    if (target.actionType === 'open') nextFarmer.lastReason = reason;
    const days = c.after.plannedDurationDays;
    if (days > 0 && days !== c.before.plannedDurationDays) {
      nextFarmer.plannedDurationDays = days;
      nextFarmer.plannedEndMs = (farmer.plannedEndMs || now) + (days - c.before.plannedDurationDays) * DAY_MS;
    }
  }
  return {
    ...ws,
    farmers: ws.farmers.map((f) => (f.id === farmer.id ? nextFarmer : f)),
    waterActions: ws.waterActions.map((a) =>
      a.id === target.id
        ? { ...a, flowRateLps: c.after.flowRateLps, plannedDurationDays: c.after.plannedDurationDays, reason }
        : shifted.has(a.id)
          ? { ...a, volumeM3: Math.max(0, round1(a.volumeM3 + delta)) }
          : a
    ),
  };
}

export function addCorrection<W extends CorrectionLists>(ws: W, c: FlowCorrection, now = Date.now()): W {
  const next = { ...ws, corrections: [c, ...ws.corrections.filter((x) => x.id !== c.id)] };
  return c.status === 'applied' ? applyCorrection(next, c, now) : next;
}

export function decideCorrection<W extends CorrectionLists>(
  ws: W,
  id: string,
  status: 'approved' | 'rejected',
  decidedBy: string,
  now = Date.now()
): W {
  const c = ws.corrections.find((x) => x.id === id);
  if (c?.status !== 'pending') return ws;
  const decided: FlowCorrection = { ...c, status, decidedBy, decidedAt: new Date(now).toISOString() };
  const next = { ...ws, corrections: ws.corrections.map((x) => (x.id === id ? decided : x)) };
  return status === 'approved' ? applyCorrection(next, decided, now) : next;
}
