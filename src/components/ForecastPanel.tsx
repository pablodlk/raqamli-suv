import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { usePolledJson } from '../hooks/usePolledJson';
import { dailyNeedM3 } from '../lib/forecast';
import { formatM3 } from '../lib/geo';
import { fetchHistory, fetchWeather } from '../lib/serverSync';
import { dailyUsage } from '../lib/usage';
import type { Farmer } from '../types';

/** Measured daily use plus the next 7 days' water need from weather, crop and area. */
export function ForecastPanel({ farmers, allFarmers }: { farmers: Farmer[]; allFarmers: boolean }) {
  const history = usePolledJson(fetchHistory, 5 * 60_000);
  const weather = usePolledJson(fetchWeather, 60 * 60_000);

  const { rows, weekNeed, atRisk } = useMemo(() => {
    const days = weather ?? [];
    // Hourly readings cover the whole district, so they are shown only without a massif filter
    const past = allFarmers ? [...dailyUsage(history ?? [])].slice(-7) : [];
    const need = days.map((d) => ({
      kun: d.date.slice(5),
      prognoz: Math.round(farmers.reduce((s, f) => s + dailyNeedM3(f, d), 0)),
    }));
    const risk = farmers
      .map((f) => {
        let left = f.seasonalLimitM3 - f.usedM3;
        const inDays = days.findIndex((d) => (left -= dailyNeedM3(f, d)) <= 0);
        return { farmer: f, inDays: f.usedM3 >= f.seasonalLimitM3 ? 0 : inDays < 0 ? null : inDays + 1 };
      })
      .filter((r) => r.inDays !== null);
    return {
      rows: [...past.map(([day, m3]) => ({ kun: day.slice(5), haqiqiy: Math.round(m3) })), ...need],
      weekNeed: need.reduce((s, d) => s + d.prognoz, 0),
      atRisk: risk,
    };
  }, [allFarmers, farmers, history, weather]);

  return (
    <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold text-slate-100">Kunlik sarf va 7 kunlik ehtiyoj prognozi (m³)</div>
        <div className="text-xs font-mono text-slate-400">
          {weather ? `7 kunlik ehtiyoj: ${formatM3(weekNeed)} m³` : 'Ob-havo ma’lumoti kutilmoqda'}
        </div>
      </div>
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
            <XAxis dataKey="kun" stroke="#94A3B8" fontSize={12} />
            <YAxis stroke="#94A3B8" fontSize={12} />
            <Tooltip
              contentStyle={{ backgroundColor: '#0F172A', borderColor: '#1E293B', borderRadius: '8px', fontSize: '12px' }}
            />
            <Legend wrapperStyle={{ fontSize: '12px' }} />
            <Bar dataKey="haqiqiy" name="Haqiqiy sarf" stackId="a" fill="#0EA5E9" maxBarSize={32} />
            <Bar dataKey="prognoz" name="Prognoz" stackId="a" fill="#F59E0B" maxBarSize={32} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="text-xs text-slate-400">
        {atRisk.length > 0 ? (
          <>
            <span className="text-amber-300 font-medium">Limit xavfi: </span>
            {atRisk
              .slice(0, 8)
              .map((r) => `${r.farmer.contourNumber} (${r.inDays === 0 ? 'tugagan' : `~${r.inDays} kun`})`)
              .join(', ')}
          </>
        ) : (
          weather && 'Keyingi 7 kunda limit tugash xavfi yo‘q.'
        )}
      </div>
      <div className="text-[11px] text-slate-500">
        Ob-havo (Open-Meteo), ekin turi va maydon bo‘yicha hisoblangan taxminiy ehtiyoj.
      </div>
    </div>
  );
}
