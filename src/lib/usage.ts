import { localDateIso } from './geo';
import type { HistoryPoint } from './serverSync';

/** Water used per calendar day, from the server's hourly readings. */
export function dailyUsage(history: HistoryPoint[]): Map<string, number> {
  const days = new Map<string, number>();
  for (let i = 1; i < history.length; i += 1) {
    const delta = Math.max(0, history[i].used - history[i - 1].used);
    // The reading at 00:00 closes the previous day
    const day = localDateIso(new Date(history[i].t - 60_000));
    days.set(day, (days.get(day) ?? 0) + delta);
  }
  return days;
}

/** Cumulative use by hour (index 0..24) of one day; null where there is no reading. */
export function cumulativeByHour(history: HistoryPoint[], day: string): (number | null)[] {
  const out: (number | null)[] = Array.from({ length: 25 }, () => null);
  let sum = 0;
  for (let i = 1; i < history.length; i += 1) {
    const at = new Date(history[i].t - 60_000);
    if (localDateIso(at) !== day) continue;
    sum += Math.max(0, history[i].used - history[i - 1].used);
    out[at.getHours() + 1] = Math.round(sum);
  }
  if (out.some((v) => v !== null)) out[0] = 0;
  return out;
}
