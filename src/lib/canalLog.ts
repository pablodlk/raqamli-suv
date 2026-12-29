import type { CanalLogEntry, Hydropost } from '../types';
import { canalState } from './canals';

// Volumes are flow multiplied by time between two records, so they are estimates.

export interface CanalUse {
  canalId: string;
  canalNo: number;
  chiefUid: string;
  chiefName: string;
  /** Times water was let into the closed or stopped canal within the period. */
  openings: number;
  seconds: number;
  m3: number;
  populationM3: number;
  farmers: Map<string, number>;
}

/** What every canal received from `from` to `to`, kept apart for every head who ran it. */
export function canalUse(log: CanalLogEntry[], from: number, to: number): CanalUse[] {
  const byCanal = new Map<string, CanalLogEntry[]>();
  for (const e of log) byCanal.set(e.canalId, [...(byCanal.get(e.canalId) ?? []), e]);
  const out = new Map<string, CanalUse>();
  for (const list of byCanal.values()) {
    list.sort((a, b) => a.at.localeCompare(b.at));
    list.forEach((e, i) => {
      const start = Date.parse(e.at);
      const end = i + 1 < list.length ? Date.parse(list[i + 1].at) : to;
      const seconds = Math.max(0, Math.min(end, to) - Math.max(start, from)) / 1000;
      const opened = e.kind === 'open' && start >= from && start <= to;
      if (!(e.flowRateLps > 0) || (seconds === 0 && !opened)) return;
      const key = `${e.canalId}|${e.chiefUid}`;
      const row = out.get(key) ?? {
        canalId: e.canalId,
        canalNo: e.canalNo,
        chiefUid: e.chiefUid,
        chiefName: e.chiefName,
        openings: 0,
        seconds: 0,
        m3: 0,
        populationM3: 0,
        farmers: new Map<string, number>(),
      };
      row.chiefName = e.chiefName;
      if (opened) row.openings += 1;
      row.seconds += seconds;
      row.m3 += (e.flowRateLps * seconds) / 1000;
      row.populationM3 += (e.populationLps * seconds) / 1000;
      for (const s of e.shares) row.farmers.set(s.farmerId, (row.farmers.get(s.farmerId) ?? 0) + (s.lps * seconds) / 1000);
      out.set(key, row);
    });
  }
  return [...out.values()].sort((a, b) => a.canalNo - b.canalNo);
}

export const sumUse = (rows: CanalUse[]) => ({
  canals: new Set(rows.map((r) => r.canalId)).size,
  m3: rows.reduce((s, r) => s + r.m3, 0),
  populationM3: rows.reduce((s, r) => s + r.populationM3, 0),
});

/** Canals that are open now. */
export const openNow = (posts: Hydropost[]): Hydropost[] => posts.filter((p) => p.canalNo && canalState(p) === 'open');
