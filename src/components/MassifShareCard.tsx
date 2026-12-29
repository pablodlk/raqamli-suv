import { useMemo } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { PAXTACHI_MASSIFS } from '../lib/crops';
import { formatM3 } from '../lib/geo';
import { t, tData } from '../lib/i18n';
import type { FarmerIrrigation } from '../lib/irrigation';

/** Season water by district: the share of the total and how much of its limit each one has used. */
export function MassifShareCard({ rows }: { rows: FarmerIrrigation[] }) {
  const shares = useMemo(() => {
    const sums = new Map<string, { m3: number; limit: number }>();
    for (const { farmer, seasonM3 } of rows) {
      const sum = sums.get(farmer.massif) ?? { m3: 0, limit: 0 };
      sum.m3 += seasonM3;
      sum.limit += farmer.seasonalLimitM3 || 0;
      sums.set(farmer.massif, sum);
    }
    // A fixed order gives every district the same colour whatever the numbers are
    const names = [...PAXTACHI_MASSIFS, ...[...sums.keys()].filter((n) => !PAXTACHI_MASSIFS.includes(n)).sort()];
    const listed = names.flatMap((massif, i) => {
      const sum = sums.get(massif);
      return sum ? [{ massif, ...sum, color: i < 5 ? `var(--series-${i + 1})` : '#8294AB' }] : [];
    });
    const total = listed.reduce((s, x) => s + x.m3, 0);
    return listed
      .map((x) => ({
        ...x,
        name: x.massif.replace(' massivi', ''),
        pct: total > 0 ? Math.round((x.m3 / total) * 100) : 0,
        limitPct: x.limit > 0 ? Math.round((x.m3 / x.limit) * 100) : null,
      }))
      .sort((a, b) => b.m3 - a.m3);
  }, [rows]);
  const total = shares.reduce((s, x) => s + x.m3, 0);

  return (
    <div className="bg-surface border border-line rounded-xl p-4 h-full space-y-3">
      <div>
        <h2 className="text-sm font-semibold text-slate-100">{t('Hududlar bo‘yicha taqsimot')}</h2>
        <p className="text-xs text-slate-400 mt-0.5">{t('Mavsum boshidan berilgan suv va limit')}</p>
      </div>
      {total <= 0 ? (
        <div className="h-60 flex items-center justify-center text-sm text-slate-400">{t('Ma’lumot yo‘q')}</div>
      ) : (
        <>
          <div className="relative h-40">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  isAnimationActive={false}
                  data={shares}
                  dataKey="m3"
                  nameKey="name"
                  innerRadius="66%"
                  outerRadius="100%"
                  startAngle={90}
                  endAngle={-270}
                  stroke="var(--color-surface)"
                  strokeWidth={3}
                >
                  {shares.map((s) => (
                    <Cell key={s.massif} fill={s.color} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value, name) => [`${formatM3(Number(value))} ${t('m³')}`, tData(String(name))]}
                  contentStyle={{
                    backgroundColor: 'var(--color-panel)',
                    borderColor: 'var(--color-line)',
                    borderRadius: '10px',
                    fontSize: '12px',
                  }}
                  itemStyle={{ color: 'var(--color-ink)' }}
                  wrapperStyle={{ zIndex: 1 }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-lg font-bold tabular-nums text-slate-50">{formatM3(total)}</span>
              <span className="text-xs text-slate-400">{t('m³')}</span>
            </div>
          </div>
          <ul className="space-y-2.5">
            {shares.map((s) => (
              <li key={s.massif} className="space-y-1">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="inline-flex items-baseline gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
                    <span className="truncate text-slate-200">{tData(s.name)}</span>
                    <span className="text-xs tabular-nums text-slate-400">{s.pct}%</span>
                  </span>
                  <span className="font-semibold tabular-nums text-slate-100 whitespace-nowrap">
                    {formatM3(s.m3)} {t('m³')}
                  </span>
                </div>
                {s.limitPct !== null && (
                  <>
                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${Math.min(100, s.limitPct)}%`, backgroundColor: s.color }}
                      />
                    </div>
                    <div className={`text-xs ${s.limitPct > 100 ? 'text-rose-400 font-medium' : 'text-slate-400'}`}>
                      {t('Limitning {n}% i', { n: s.limitPct })}
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
