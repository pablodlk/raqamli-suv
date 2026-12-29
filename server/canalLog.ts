// Every change of a canal, kept so that the water let into it can be counted for any period.
import crypto from 'node:crypto';
import type { CanalLogEntry, Hydropost } from '../src/types.ts';
import { canalLogKind } from '../src/lib/canals.ts';

const MAX_ENTRIES = 50_000;

export const canalLogEntry = (post: Hydropost, wasLps: number, at: string): CanalLogEntry => ({
  id: `clog_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
  canalId: post.id,
  canalNo: post.canalNo ?? 0,
  chiefUid: post.responsibleUid ?? '',
  chiefName: post.responsibleName ?? '',
  at,
  kind: canalLogKind(wasLps, post.flowRateLps, Boolean(post.paused)),
  flowRateLps: post.flowRateLps,
  populationLps: post.populationLps ?? 0,
  shares: post.flowRateLps > 0 ? (post.shares ?? []) : [],
  ...(post.demo ? { demo: true } : {}),
});

function lastByCanal(log: CanalLogEntry[]): Map<string, CanalLogEntry> {
  const last = new Map<string, CanalLogEntry>();
  for (const e of log) if (!last.has(e.canalId) || last.get(e.canalId)!.at <= e.at) last.set(e.canalId, e);
  return last;
}

/** Adds what is missing when the canals changed in another way than by their heads: a restored copy, cleared samples, another head. */
export function followPosts(log: CanalLogEntry[], posts: Hydropost[], now: string): CanalLogEntry[] {
  const last = lastByCanal(log);
  const added: CanalLogEntry[] = [];
  for (const p of posts) {
    if (!p.canalNo) continue;
    const e = last.get(p.id);
    const was = e?.flowRateLps ?? 0;
    const flow = p.flowRateLps || 0;
    const sameShares = JSON.stringify(e?.shares ?? []) === JSON.stringify(flow > 0 ? (p.shares ?? []) : []);
    if (was === flow && (flow === 0 || (e!.chiefUid === (p.responsibleUid ?? '') && sameShares))) continue;
    // A canal first seen open has been so since its last record
    const at = !e && p.measuredAt && p.measuredAt < now ? p.measuredAt : now;
    added.push(canalLogEntry({ ...p, flowRateLps: flow }, was, at));
  }
  return added.length > 0 ? [...log, ...added].slice(-MAX_ENTRIES) : log;
}

/** The records of a period, with the last one before it for every canal. */
export function logSince(log: CanalLogEntry[], from: string): CanalLogEntry[] {
  return [...lastByCanal(log.filter((e) => e.at < from)).values(), ...log.filter((e) => e.at >= from)];
}

export const isLogEntry = (v: unknown): v is CanalLogEntry => {
  const e = v as CanalLogEntry | null;
  return (
    typeof e === 'object' &&
    e !== null &&
    [e.id, e.canalId, e.chiefUid, e.chiefName].every((s) => typeof s === 'string') &&
    Number.isFinite(Date.parse(String(e.at))) &&
    [e.canalNo, e.flowRateLps, e.populationLps].every((n) => Number.isFinite(n)) &&
    ['open', 'change', 'pause', 'close'].includes(e.kind) &&
    Array.isArray(e.shares) &&
    e.shares.every((s) => typeof s?.farmerId === 'string' && Number.isFinite(s.lps))
  );
};
