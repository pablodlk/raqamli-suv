import type { CanalLogKind, CanalShare, Hydropost } from '../types';

// The server imports this file as it is: only type imports are allowed here.

/** Canals fed by the main one. */
export const CANAL_COUNT = 90;
/** This part of every canal goes to the population, the rest to the chosen farmers. */
export const POPULATION_SHARE = 0.25;
/** The main canal turns yellow when less than this share of its water is left. */
const LOW_SHARE = 0.2;

export type CanalState = 'open' | 'paused' | 'idle';

export const isMainCanal = (p: Hydropost): boolean => !p.parentPostId;

export const canalState = (p: Hydropost): CanalState => (p.flowRateLps > 0 ? 'open' : p.paused ? 'paused' : 'idle');

export type MainState = 'idle' | 'ok' | 'low' | 'over';

/** How the main canal stands, by what arrived and what is still in it. */
export const mainState = (arrived: number, left: number): MainState =>
  left < 0 ? 'over' : arrived <= 0 ? 'idle' : left <= arrived * LOW_SHARE ? 'low' : 'ok';

/** One main canal and canals 1 to 90. Places from before keep their records and take the first free numbers. */
export function ensureCanals(posts: Hydropost[], now = new Date().toISOString()): Hydropost[] {
  const blank = (id: string, name: string, code: string): Hydropost => ({
    id,
    name,
    code,
    kind: 'mechanical',
    massif: '',
    flowRateLps: 0,
    maxFlowRateLps: 0,
    waterLevelCm: 0,
    pressureBar: 0,
    gateOpenPercent: 0,
    status: 'normal',
    updatedAt: now,
  });
  const main = posts.find((p) => !p.parentPostId && !p.canalNo) ?? blank('canal_main', 'Bosh kanal', 'Bosh kanal');
  const byNo = new Map<number, Hydropost>();
  const unnumbered: Hydropost[] = [];
  for (const p of posts) {
    if (p === main) continue;
    if (p.canalNo && p.canalNo <= CANAL_COUNT && !byNo.has(p.canalNo)) byNo.set(p.canalNo, p);
    else unnumbered.push(p);
  }
  if (posts[0] === main && byNo.size === CANAL_COUNT && unnumbered.length === 0) return posts;
  const canals: Hydropost[] = [];
  for (let no = 1; no <= CANAL_COUNT; no += 1) {
    const name = `${no}-kanal`;
    const known = byNo.get(no) ?? unnumbered.shift();
    canals.push({
      ...(known ?? blank(`canal_${String(no).padStart(2, '0')}`, name, name)),
      name,
      code: name,
      canalNo: no,
      parentPostId: main.id,
    });
  }
  return [main, ...canals];
}

const round1 = (v: number): number => Math.round(v * 10) / 10;

export const populationPart = (flowLps: number): number => round1(flowLps * POPULATION_SHARE);

/** Equal parts to one decimal that add up exactly. */
export function splitEvenly(totalLps: number, count: number): number[] {
  const tenths = Math.max(0, Math.round(totalLps * 10));
  return Array.from({ length: count }, (_, i) => (Math.floor(tenths / count) + (i < tenths % count ? 1 : 0)) / 10);
}

/** A new picture is due when water is let in, its amount changes, or the canal is stopped or closed. */
export const needsPhoto = (
  post: { flowRateLps?: unknown; photoId?: unknown; paused?: unknown; [key: string]: unknown } | Hydropost,
  flowLps: number,
  paused: boolean
): boolean =>
  flowLps > 0
    ? flowLps !== post.flowRateLps || !post.photoId
    : Number(post.flowRateLps) > 0 || Boolean(post.paused) !== paused;

/** What a record of the canal says happened to it. */
export const canalLogKind = (wasLps: number, flowLps: number, paused: boolean): CanalLogKind =>
  flowLps > 0 ? (wasLps > 0 ? 'change' : 'open') : paused ? 'pause' : 'close';

export interface CanalReading {
  flowRateLps: number;
  populationLps: number;
  /** Stopped for a while rather than closed. */
  paused: boolean;
  /** Which farmers the water is for. */
  shares: CanalShare[];
}

/** What changes on a canal when its head opens, stops or closes it. */
export function canalPatch(post: Hydropost, r: CanalReading, by: string, at: string): Partial<Hydropost> {
  const flows = r.flowRateLps > 0;
  return {
    flowRateLps: r.flowRateLps,
    populationLps: flows ? r.populationLps : 0,
    paused: !flows && r.paused,
    shares: flows || r.paused ? r.shares : [],
    lastFlowLps: flows ? r.flowRateLps : post.flowRateLps || post.lastFlowLps || 0,
    openedAt: flows && !(post.flowRateLps > 0) ? at : (post.openedAt ?? ''),
    measuredAt: at,
    measuredBy: by,
    demo: false,
    updatedAt: at,
  };
}

export const shareOf = (post: Hydropost | undefined, farmerId: string): number =>
  post?.shares?.find((s) => s.farmerId === farmerId)?.lps ?? 0;

/** [1, 2, 3, 7] becomes "1–3, 7". */
export function canalRanges(numbers: number[]): string {
  const sorted = [...numbers].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    const from = sorted[i];
    while (sorted[i + 1] === sorted[i] + 1) i += 1;
    parts.push(from === sorted[i] ? `${from}` : `${from}–${sorted[i]}`);
  }
  return parts.join(', ');
}
