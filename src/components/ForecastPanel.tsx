import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { usePolledJson } from '../hooks/usePolledJson';
import { dailyNeedM3 } from '../lib/forecast';
import { formatM3 } from '../lib/geo';
import { t } from '../lib/i18n';
import { fetchHistory, fetchWeather } from '../lib/serverSync';
import { dailyUsage } from '../lib/usage';
import type { Farmer } from '../types';
import { CARD } from './ui';

const dayLabel = (iso: string) => iso.slice(5).split('-').reverse().join('.');

/** Measured daily use plus the next 7 days' water need from weather, crop and area. */
export function ForecastPanel({ farmers, allFarmers }: { farmers: Farmer[]; allFarmers: boolean }) {
  const history = usePolledJson(fetchHistory, 5 * 60_000);
  const weather = usePolledJson(fetchWeather, 60 * 60_000);

  const { rows, weekNeed, atRisk } = useMemo(() => {
    const days = weather ?? [];
    // Hourly readings cover the whole district, so they are shown only without a massif filter
    const past = allFarmers ? [...dailyUsage(history ?? [])].slice(-7) : [];
    const need = days.map((d) => ({
      kun: dayLabel(d.date),
      prognoz: Math.round(farmers.reduce((s, f) => s + dailyNeedM3(f, d), 0)),
    }));
    const risk = farmers
      .filter((f) => f.seasonalLimitM3 > 0)
      .map((f) => {
        let left = f.seasonalLimitM3 - f.usedM3;
        const inDays = days.findIndex((d) => (left -= dailyNeedM3(f, d)) <= 0);
        return { farmer: f, inDays: f.usedM3 >= f.seasonalLimitM3 ? 0 : inDays < 0 ? null : inDays + 1 };
      })
      .filter((r) => r.inDays !== null);
    return {
      rows: [...past.map(([day, m3]) => ({ kun: dayLabel(day), haqiqiy: Math.round(m3) })), ...need.filter((d) => !past.some(([day]) => dayLabel(day) === d.kun))],
      weekNeed: need.reduce((s, d) => s + d.prognoz, 0),
      atRisk: risk,
    };
  }, [allFarmers, farmers, history, weather]);

  return (
    <div className={`${CARD} h-full p-4 space-y-3`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold text-slate-100">{t('Kunlik sarf va 7 kunlik ehtiyoj')}, {t('m³')}</div>
        <div className="text-xs tabular-nums text-slate-400">
          {weather ? t('7 kunlik ehtiyoj: ≈{n} m³', { n: formatM3(weekNeed) }) : t('Ob-havo ma’lumoti kutilmoqda')}
        </div>
      </div>
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" vertical={false} />
            <XAxis dataKey="kun" stroke="#94A3B8" fontSize={12} />
            <YAxis stroke="#94A3B8" fontSize={12} />
            <Tooltip
              cursor={{ fill: 'var(--color-line)', fillOpacity: 0.4 }}
              formatter={(v) => `${formatM3(Number(v))} ${t('m³')}`}
              itemStyle={{ color: 'var(--color-ink)' }}
              contentStyle={{ backgroundColor: 'var(--color-panel)', borderColor: 'var(--color-line)', borderRadius: '8px', fontSize: '12px' }}
            />
            <Legend wrapperStyle={{ fontSize: '12px' }} />
            <Bar dataKey="haqiqiy" name={t('Haqiqiy sarf')} stackId="a" isAnimationActive={false} radius={[4, 4, 0, 0]} fill="var(--series-1)" maxBarSize={24} />
            <Bar dataKey="prognoz" name={t('Prognoz')} stackId="a" isAnimationActive={false} radius={[4, 4, 0, 0]} fill="var(--series-3)" maxBarSize={24} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="text-xs text-slate-400">
        {atRisk.length > 0 ? (
          <>
            <span className="text-amber-400 font-medium">{t('Limiti tugashi mumkin')}: </span>
            {atRisk
              .slice(0, 8)
              .map((r) => `${r.farmer.contourNumber} (${r.inDays === 0 ? t('tugagan') : t('≈{n} kun', { n: r.inDays ?? 0 })})`)
              .join(', ')}
          </>
        ) : (
          weather && t('Keyingi 7 kunda limiti tugaydigan fermer yo‘q.')
        )}
      </div>
      <div className="text-xs text-slate-400">
        {t('Ob-havo (Open-Meteo), ekin turi va maydon bo‘yicha hisoblangan taxminiy ehtiyoj.')}
      </div>
    </div>
  );
}
