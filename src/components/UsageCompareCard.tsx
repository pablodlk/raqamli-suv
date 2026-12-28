import { useMemo } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { usePolledJson } from '../hooks/usePolledJson';
import { formatM3, localDateIso } from '../lib/geo';
import { fetchHistory } from '../lib/serverSync';
import { cumulativeByHour } from '../lib/usage';
import type { IrrigationSchedule } from '../types';

const toHours = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h + (m || 0) / 60;
};

/** Today's use against the irrigation plan and the same hours yesterday. */
export function UsageCompareCard({ schedules }: { schedules: IrrigationSchedule[] }) {
  const history = usePolledJson(fetchHistory, 60_000);

  const rows = useMemo(() => {
    const todayIso = localDateIso();
    const today = cumulativeByHour(history ?? [], todayIso);
    const yesterday = cumulativeByHour(history ?? [], localDateIso(new Date(Date.now() - 86_400_000)));
    const plan = schedules.filter((s) => s.date === todayIso);
    return today.map((bugun, hour) => ({
      soat: `${String(hour).padStart(2, '0')}:00`,
      bugun,
      kecha: yesterday[hour],
      reja: plan.length
        ? Math.round(
            plan.reduce((sum, s) => {
              const start = toHours(s.startTime);
              const length = Math.max(0.1, toHours(s.endTime) - start);
              return sum + s.plannedM3 * Math.min(1, Math.max(0, (hour - start) / length));
            }, 0)
          )
        : null,
    }));
  }, [history, schedules]);

  const todayTotal = rows.reduce((max, r) => Math.max(max, r.bugun ?? 0), 0);

  return (
    <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4 h-full space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold text-slate-100">Bugungi sarf: reja va kecha bilan (m³)</div>
        <div className="text-xs font-mono text-sky-400">{formatM3(todayTotal)} m³</div>
      </div>
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ right: 18 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#94A3B8" strokeOpacity={0.25} />
            <XAxis dataKey="soat" stroke="#94A3B8" fontSize={12} interval={3} />
            <YAxis stroke="#94A3B8" fontSize={12} />
            <Tooltip
              contentStyle={{ backgroundColor: '#0F172A', borderColor: '#1E293B', borderRadius: '8px', fontSize: '12px' }}
              labelStyle={{ color: '#F1F5F9' }}
            />
            <Legend wrapperStyle={{ fontSize: '12px' }} />
            <Line isAnimationActive={false} dataKey="bugun" name="Bugun" stroke="#0EA5E9" strokeWidth={2.5} dot={false} connectNulls />
            <Line isAnimationActive={false} dataKey="kecha" name="Kecha" stroke="#94A3B8" strokeWidth={2} dot={false} connectNulls />
            <Line isAnimationActive={false} dataKey="reja" name="Reja" stroke="#F59E0B" strokeDasharray="5 4" strokeWidth={2} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      {(history?.length ?? 0) < 3 && (
        <div className="text-xs text-slate-500">Ko‘rsatkichlar har soatda yoziladi; grafik asta-sekin to‘ladi.</div>
      )}
    </div>
  );
}
