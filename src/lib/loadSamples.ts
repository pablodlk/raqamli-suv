import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { buildDemoPackage } from './demoData';
import { fetchCanalLog, restoreBackup } from './serverSync';

/** Adds the invented district for showing the program; real farmers and staff stay as they are. */
export async function loadSamples(data: WorkspaceData): Promise<void> {
  const { workspace: sample, history, canalLog } = buildDemoPackage(data.hydroposts);
  const at = new Date().toISOString();
  const real = ((await fetchCanalLog(0)) ?? []).filter((e) => !e.demo);
  const last = new Map([...real].sort((a, b) => a.at.localeCompare(b.at)).map((e) => [e.canalId, e]));
  // The samples take the place of what is open now, so that real water stops being counted here
  const ended = [...last.values()]
    .filter((e) => e.flowRateLps > 0)
    .map((e) => ({ ...e, id: `${e.id}_end`, at, kind: 'close' as const, flowRateLps: 0, populationLps: 0, shares: [] }));
  const { operators, settings, auditLogs, notifications } = data;
  const known = new Set(operators.map((o) => o.id));
  await restoreBackup(
    JSON.stringify({
      format: 'raqamli-suv-backup',
      history,
      canalLog: [...canalLog.filter((e) => !last.has(e.canalId)), ...real, ...ended],
      workspace: {
        ...sample,
        settings,
        auditLogs,
        notifications,
        operators: [...operators, ...sample.operators.filter((o) => !known.has(o.id))],
        farmers: [...sample.farmers, ...data.farmers],
        incidents: [...sample.incidents, ...data.incidents],
        schedules: [...(sample.schedules ?? []), ...(data.schedules ?? [])],
      },
    })
  );
}
