import { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { normalizeFarmerPlots, shortCropLabel } from '../lib/crops';
import { formatM3, localDateIso } from '../lib/geo';
import { t, tData, type TextKey } from '../lib/i18n';
import { liveSeasonM3 } from '../lib/irrigation';
import type { HistoryPoint } from '../lib/serverSync';
import { cumulativeByHour, dailyUsage } from '../lib/usage';
import type { Farmer, IrrigationSchedule } from '../types';

type Tab = 'hours' | 'days' | 'farmers' | 'crops';

interface WaterChartCardProps {
  farmers: Farmer[];
  schedules: IrrigationSchedule[];
  /** Null until loaded, or when this session has no server history. */
  history: HistoryPoint[] | null;
  nowMs: number;
}

const TABS: { id: Tab; label: TextKey; note: TextKey }[] = [
  { id: 'hours', label: 'Soatlik', note: 'Bugun kun boshidan yig‘ilgan sarf, m³' },
  { id: 'days', label: 'Kunlik', note: 'Oxirgi 14 kun, har kungi sarf, m³' },
  { id: 'farmers', label: 'Fermerlar', note: 'Mavsumiy sarf va limit, eng ko‘p olgan 8 ta fermer, m³' },
  { id: 'crops', label: 'Ekinlar', note: 'Mavsumiy sarf ekin turlari bo‘yicha, m³' },
];

const DAY_MS = 86_400_000;
const AXIS = { stroke: '#8294AB', fontSize: 11, tickLine: false } as const;
const compact = (v: number) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : String(v));

const toHours = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h + (m || 0) / 60;
};

/** Planned water delivered by each hour, spreading every turn evenly over its time. */
export function plannedByHour(plan: IrrigationSchedule[], hour: number): number | null {
  if (plan.length === 0) return null;
  return Math.round(
    plan.reduce((sum, s) => {
      const start = toHours(s.startTime);
      const length = Math.max(0.1, toHours(s.endTime) - start);
      return sum + s.plannedM3 * Math.min(1, Math.max(0, (hour - start) / length));
    }, 0)
  );
}

export function WaterChartCard({ farmers, schedules, history, nowMs }: WaterChartCardProps) {
  const [tab, setTab] = useState<Tab>('hours');

  const hours = useMemo(() => {
    const todayIso = localDateIso(new Date(nowMs));
    const today = cumulativeByHour(history ?? [], todayIso);
    const yesterday = cumulativeByHour(history ?? [], localDateIso(new Date(nowMs - DAY_MS)));
    const plan = schedules.filter((s) => s.date === todayIso);
    return today.map((value, hour) => ({
      name: `${String(hour).padStart(2, '0')}:00`,
      today: value,
      yesterday: yesterday[hour],
      plan: plannedByHour(plan, hour),
    }));
  }, [history, schedules, nowMs]);

  const bars = useMemo(() => {
    if (tab === 'days') {
      const used = dailyUsage(history ?? []);
      return Array.from({ length: 14 }, (_, i) => {
        const day = localDateIso(new Date(nowMs - (13 - i) * DAY_MS));
        return { name: `${day.slice(8)}.${day.slice(5, 7)}`, used: Math.round(used.get(day) ?? 0), limit: 0 };
      });
    }
    if (tab === 'farmers') {
      return farmers
        .map((f) => ({
          name: f.contourNumber,
          used: Math.round(liveSeasonM3(f, nowMs)),
          limit: Math.round(f.seasonalLimitM3 || 0),
        }))
        .sort((a, b) => b.used - a.used)
        .slice(0, 8);
    }
    const byCrop = new Map<string, number>();
    for (const f of farmers) {
      const plots = normalizeFarmerPlots(f);
      const totalHa = Math.max(0.1, f.areaHa || plots.reduce((s, p) => s + p.areaHa, 0));
      for (const p of plots) {
        const crop = shortCropLabel(p.cropType);
        byCrop.set(crop, (byCrop.get(crop) ?? 0) + liveSeasonM3(f, nowMs) * (p.areaHa / totalHa));
      }
    }
    return [...byCrop]
      .map(([name, used]) => ({ name, used: Math.round(used), limit: 0 }))
      .sort((a, b) => b.used - a.used)
      .slice(0, 8);
  }, [tab, farmers, history, nowMs]);

  const isEmpty =
    tab === 'hours'
      ? hours.every((h) => !h.today && !h.yesterday && !h.plan)
      : bars.every((b) => b.used === 0 && b.limit === 0);
  const fromHistory = tab === 'hours' || tab === 'days';

  const tooltip = (
    <Tooltip
      cursor={{ fill: 'rgba(130,148,171,0.12)', stroke: '#8294AB', strokeDasharray: '4 4' }}
      formatter={(value) => `${formatM3(Number(value))} ${t('m³')}`}
      contentStyle={{
        backgroundColor: 'var(--color-panel)',
        borderColor: 'var(--color-line)',
        borderRadius: '10px',
        fontSize: '12px',
      }}
      itemStyle={{ color: 'var(--color-ink)' }}
      labelStyle={{ color: 'var(--color-ink)', fontWeight: 600 }}
    />
  );
  const legend = (
    <Legend
      wrapperStyle={{ fontSize: '12px' }}
      formatter={(label) => <span style={{ color: 'var(--color-ink)' }}>{label}</span>}
    />
  );
  const grid = <CartesianGrid stroke="#8294AB" strokeOpacity={0.2} vertical={false} />;

  return (
    <div className="bg-surface border border-line rounded-xl p-4 h-full flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">{t('Suv sarfi dinamikasi')}</h2>
          <p className="text-xs text-slate-400 mt-0.5">{t(TABS.find((x) => x.id === tab)!.note)}</p>
        </div>
        <div className="inline-flex rounded-lg border border-line bg-canvas p-0.5">
          {TABS.map((x) => (
            <button
              key={x.id}
              type="button"
              aria-pressed={tab === x.id}
              onClick={() => setTab(x.id)}
              className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors ${
                tab === x.id ? 'bg-sky-500 text-slate-950 font-semibold' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {t(x.label)}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 min-h-72 h-72">
        {isEmpty ? (
          <div className="h-full flex items-center justify-center text-center text-sm text-slate-400 px-6">
            {fromHistory
              ? t('Ko‘rsatkichlar har soatda yoziladi; grafik asta-sekin to‘ladi.')
              : t('Ma’lumot yo‘q')}
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            {tab === 'hours' ? (
              <ComposedChart data={hours} margin={{ top: 6, right: 22, left: -8 }}>
                <defs>
                  <linearGradient id="todayFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--series-1)" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="var(--series-1)" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                {grid}
                <XAxis dataKey="name" interval={2} {...AXIS} />
                <YAxis axisLine={false} tickFormatter={compact} {...AXIS} />
                {tooltip}
                {legend}
                <Area
                  isAnimationActive={false}
                  dataKey="today"
                  name={t('Bugun')}
                  stroke="var(--series-1)"
                  strokeWidth={2.5}
                  fill="url(#todayFill)"
                  connectNulls
                />
                <Line
                  isAnimationActive={false}
                  dataKey="yesterday"
                  name={t('Kecha')}
                  stroke="var(--series-3)"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  dot={false}
                  connectNulls
                />
                {hours[0].plan !== null && (
                  <Line
                    isAnimationActive={false}
                    dataKey="plan"
                    name={t('Reja')}
                    stroke="var(--series-4)"
                    strokeWidth={2}
                    strokeDasharray="2 4"
                    dot={false}
                  />
                )}
              </ComposedChart>
            ) : (
              <BarChart data={bars} barGap={2} margin={{ top: 6, right: 22, left: -8 }}>
                {grid}
                <XAxis
                  dataKey="name"
                  interval={tab === 'days' ? 'preserveStartEnd' : 0}
                  tickFormatter={tab === 'crops' ? tData : undefined}
                  {...AXIS}
                />
                <YAxis axisLine={false} tickFormatter={compact} {...AXIS} />
                {tooltip}
                {tab === 'farmers' && legend}
                <Bar
                  isAnimationActive={false}
                  dataKey="used"
                  name={t('Sarf')}
                  fill="var(--series-1)"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                />
                {tab === 'farmers' && (
                  <Bar
                    isAnimationActive={false}
                    dataKey="limit"
                    name={t('Limit')}
                    fill="#8294AB"
                    fillOpacity={0.55}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />
                )}
              </BarChart>
            )}
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
