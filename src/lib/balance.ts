import type { Farmer, Hydropost, WaterAction } from '../types';

// The server imports this file as it is: only type imports are allowed here.

/** Share of the arrived water that may go missing before it is reported. */
export const DEFAULT_LOSS_NORM = 10;
/** A written cause covers small changes of the same loss, but not a new one. */
const CAUSE_TOLERANCE_LPS = 2;
export const MAX_FLOW_LPS = 100_000;

export type BalanceState = 'idle' | 'unmeasured' | 'ok' | 'missing' | 'explained' | 'over' | 'waiting';

export interface PlaceBalance {
  post: Hydropost;
  arrived: number;
  population: number;
  /** Fields of this place receiving water now. */
  fields: Farmer[];
  fieldsLps: number;
  /** Places fed from here. */
  next: Hydropost[];
  nextLps: number;
  /**
   * Arrived minus everything it was given to; negative when more was given than arrived.
   * In the main canal this water is still there to be given out, in the others nobody knows where it is.
   */
  missing: number;
  /** Given to farmers by the head of the canal, but not opened on the field yet. */
  waiting: number;
  pct: number;
  state: BalanceState;
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const round1 = (v: number): number => Math.round(v * 10) / 10;

export const lossNorm = (settings: { lossNormPercent?: unknown }): number =>
  num(settings.lossNormPercent) || DEFAULT_LOSS_NORM;

export function postStatus(flowLps: number, maxLps: number): Hydropost['status'] {
  const share = maxLps > 0 ? flowLps / maxLps : 0;
  return share > 1 ? 'critical' : share >= 0.9 ? 'warning' : 'normal';
}

/** What arrived at every control place and where it went, all in l/s at this moment. */
export function waterBalance(posts: Hydropost[], farmers: Farmer[], normPct: number): PlaceBalance[] {
  return posts.map((post) => {
    const fields = farmers.filter((f) => f.hydropostId === post.id && f.status === 'open');
    const next = posts.filter((p) => p.parentPostId === post.id && p.id !== post.id);
    const arrived = num(post.flowRateLps);
    const population = num(post.populationLps);
    const fieldsLps = round1(fields.reduce((s, f) => s + num(f.flowRateLps), 0));
    const nextLps = round1(next.reduce((s, p) => s + num(p.flowRateLps), 0));
    const missing = round1(arrived - population - fieldsLps - nextLps);
    const pct = arrived > 0 ? Math.round((missing / arrived) * 100) : 0;
    // A stopped canal remembers its farmers, but no water is on its way to them
    const waiting = arrived <= 0 ? 0 : round1(
      (post.shares ?? []).reduce((s, x) => s + (fields.some((f) => f.id === x.farmerId) ? 0 : num(x.lps)), 0)
    );
    const allowed = (arrived * normPct) / 100;
    let state: BalanceState = 'ok';
    if (arrived <= 0) state = fieldsLps + nextLps > 0 ? 'unmeasured' : 'idle';
    else if (!post.parentPostId) state = missing < 0 ? 'over' : 'ok';
    else if (missing < -allowed) state = 'over';
    else if (missing > allowed && missing <= allowed + waiting) state = 'waiting';
    else if (missing > allowed)
      state = post.lossReason && missing <= num(post.lossReasonLps) + CAUSE_TOLERANCE_LPS ? 'explained' : 'missing';
    return { post, arrived, population, fields, fieldsLps, next, nextLps, missing, waiting, pct, state };
  });
}

/** Unaccounted water; a place without a measurement tells nothing about it. */
export const lostLps = (b: PlaceBalance): number => (b.arrived > 0 && b.post.parentPostId ? Math.max(0, round1(b.missing - b.waiting)) : 0);

export function balanceTotals(rows: PlaceBalance[]) {
  const ids = new Set(rows.map((r) => r.post.id));
  const sum = (pick: (r: PlaceBalance) => number) => round1(rows.reduce((s, r) => s + pick(r), 0));
  return {
    // Water enters through the head places; adding the branches would count it twice
    arrived: sum((r) => (r.post.parentPostId && ids.has(r.post.parentPostId) ? 0 : r.arrived)),
    population: sum((r) => r.population),
    fields: sum((r) => r.fieldsLps),
    lost: sum(lostLps),
  };
}

/** The latest opening or measurement of a field: who said how much flows there. */
export function flowEnteredBy(farmerId: string, actions: WaterAction[]): WaterAction | undefined {
  let last: WaterAction | undefined;
  for (const a of actions) {
    if (a.farmerId !== farmerId || (a.actionType !== 'open' && a.actionType !== 'measure')) continue;
    if (!last || a.createdAt > last.createdAt) last = a;
  }
  return last;
}
