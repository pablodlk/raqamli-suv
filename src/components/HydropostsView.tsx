import { useMemo, useState } from 'react';
import { CircleDot, Droplets, TriangleAlert, Waves } from 'lucide-react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { balanceTotals, lossNorm, waterBalance } from '../lib/balance';
import { canalState, isMainCanal, mainState } from '../lib/canals';
import { formatLps, formatM3, formatUzTimestamp } from '../lib/geo';
import { t, tData, tName } from '../lib/i18n';
import { fetchHistory } from '../lib/serverSync';
import { usePolledJson } from '../hooks/usePolledJson';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { useAuth } from './AuthProvider';
import { CanalReportCard } from './CanalReportCard';
import { CanalChiefsCard, currentChiefs } from './CanalChiefsCard';
import { CANAL_LOOK, CanalScheme } from './CanalScheme';
import { MainCanalModal } from './MainCanalModal';
import { BTN_PRIMARY, CARD, SectionHead, Segments, StatCard } from './ui';
import { CanalDetail, WaterBalanceCard } from './WaterBalanceCard';

const AXIS = { stroke: '#8294AB', fontSize: 11, tickLine: false } as const;
const DOT = { open: 'bg-[var(--series-1)]', paused: 'bg-amber-500', idle: 'border border-slate-500' };

export function HydropostsView({ data }: { data: WorkspaceData }) {
  const { isAdmin } = useAuth();
  const [openId, setOpenId] = useState('');
  const [chief, setChief] = useState('');
  const chiefs = currentChiefs(data);
  const ofChief = <T extends { post: { responsibleUid?: string } }>(list: T[]) => list.filter((r) => !chief || r.post.responsibleUid === chief);
  const rows = waterBalance(data.hydroposts, data.farmers, lossNorm(data.settings));
  const main = rows.find((r) => isMainCanal(r.post));
  const canals = rows.filter((r) => r.post.canalNo);
  const { lost } = balanceTotals(canals);
  const short = canals.filter((r) => r.state === 'missing');
  const count = { open: 0, paused: 0, idle: 0 };
  for (const r of canals) count[canalState(r.post)] += 1;
  const shown = { open: 0, paused: 0, idle: 0 };
  for (const r of ofChief(canals)) shown[canalState(r.post)] += 1;
  const chosen = rows.find((r) => r.post.id === openId);

  const history = usePolledJson(fetchHistory, 60_000);
  const mainId = main?.post.id ?? '';
  const flowChart = useMemo(() => {
    const since = Date.now() - 24 * 3_600_000;
    return (history ?? [])
      .filter((p) => p.t >= since)
      .map((p) => ({
        t: formatUzTimestamp(new Date(p.t)).slice(-5),
        arrived: p.hp[mainId] ?? 0,
        given: Object.entries(p.hp).reduce((s, [id, v]) => s + (id === mainId ? 0 : v), 0),
      }));
  }, [history, mainId]);

  if (!main) return null;
  const state = mainState(main.arrived, main.missing);

  return (
    <div className="max-w-[1840px] mx-auto space-y-5">
      <SectionHead title={t('Suv nazorati va kanallar')} note={t('Bosh kanaldan 90 ta kanalga qancha suv ketdi va qancha qoldi')}>
        {isAdmin && (
          <button type="button" onClick={() => setOpenId(main.post.id)} className={BTN_PRIMARY}>
            <Waves className="w-4 h-4" />
            {t('Bosh kanal suvini kiritish')}
          </button>
        )}
      </SectionHead>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          title={t('Bosh kanalga keldi')}
          value={formatLps(main.arrived)}
          unit={t('l/s')}
          note={
            main.post.measuredAt
              ? `${formatUzTimestamp(new Date(main.post.measuredAt))} · ${tName(main.post.measuredBy ?? '')}`
              : t('Hali kiritilmagan')
          }
          icon={Waves}
          tone="sky"
        />
        <StatCard
          title={t('Kanallarga berildi')}
          value={formatLps(main.nextLps)}
          unit={t('l/s')}
          note={t('{n} ta kanalda suv ochiq', { n: count.open })}
          icon={Droplets}
          tone="sky"
        />
        <StatCard
          title={t('Bosh kanalda qoldi')}
          value={formatLps(main.missing)}
          unit={t('l/s')}
          note={
            state === 'over'
              ? t('Kanallarga kelganidan ko‘p suv yozilgan')
              : state === 'low'
                ? t('Suv oz qoldi')
                : t('Kelgan suvning {n}% i', { n: Math.max(0, main.pct) })
          }
          icon={CircleDot}
          tone={state === 'over' ? 'rose' : state === 'low' ? 'amber' : 'emerald'}
        />
        <StatCard
          title={t('Kanallarda topilmadi')}
          value={formatLps(lost)}
          unit={t('l/s')}
          note={short.length > 0 ? `${t('Me’yordan ko‘p')}: ${short.map((r) => tData(r.post.name)).join(', ')}` : t('Me’yorda')}
          icon={TriangleAlert}
          tone={short.length > 0 ? 'rose' : 'emerald'}
        />
      </div>

      <div className={`${CARD} min-w-0 p-4 space-y-3`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">{t('Kanallar sxemasi')}</h3>
            <p className="text-xs text-slate-400">{t('Kanalni bosing: qaysi fermerga qancha suv ketayotgani chiqadi')}</p>
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-300">
            {(['open', 'paused', 'idle'] as const).map((s) => (
              <li key={s} className="inline-flex items-center gap-1.5">
                <span className={`w-3 h-3 rounded-sm ${DOT[s]}`} />
                {t(CANAL_LOOK[s].label)}: <strong className="tabular-nums text-slate-50">{shown[s]}</strong>
              </li>
            ))}
          </ul>
        </div>
        {chiefs.length > 0 && (
          <Segments
            value={chief}
            onChange={setChief}
            items={[{ id: '', label: t('Barcha boshliqlar'), count: canals.length }, ...chiefs.map((c) => ({ id: c.uid, label: tName(c.name), count: c.canals.length }))]}
          />
        )}
        <CanalScheme main={main} canals={canals} chiefUid={chief} onSelect={setOpenId} />
      </div>

      <CanalReportCard data={data} chief={chief} chiefs={chiefs} onChief={setChief} />
      <CanalChiefsCard data={data} />
      <WaterBalanceCard data={data} rows={ofChief(canals)} onOpen={setOpenId} />

      <div className={`${CARD} p-4 space-y-3`}>
        <div>
          <h3 className="text-sm font-semibold text-slate-100">{t('24 soatlik oqim')}</h3>
          <p className="text-xs text-slate-400">{t('Bosh kanalga kelgan va kanallarga berilgan suv, l/s')}</p>
        </div>
        <div className="h-64">
          {!flowChart.some((p) => p.arrived > 0 || p.given > 0) ? (
            <div className="h-full flex items-center justify-center text-center text-sm text-slate-400 px-6">
              {t('Ko‘rsatkichlar har soatda yoziladi; grafik asta-sekin to‘ladi.')}
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={flowChart} margin={{ top: 6, right: 16, left: -12 }}>
                <CartesianGrid stroke="#8294AB" strokeOpacity={0.2} vertical={false} />
                <XAxis dataKey="t" minTickGap={28} {...AXIS} />
                <YAxis axisLine={false} {...AXIS} />
                <Tooltip
                  formatter={(value) => `${formatM3(Number(value))} ${t('l/s')}`}
                  contentStyle={{ backgroundColor: 'var(--color-panel)', borderColor: 'var(--color-line)', borderRadius: '10px', fontSize: '12px' }}
                  itemStyle={{ color: 'var(--color-ink)' }}
                  labelStyle={{ color: 'var(--color-ink)', fontWeight: 600 }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} formatter={(label) => <span style={{ color: 'var(--color-ink)' }}>{label}</span>} />
                <Line isAnimationActive={false} dataKey="arrived" name={t('Keldi')} stroke="var(--series-1)" strokeWidth={2} dot={flowChart.length < 4} />
                <Line isAnimationActive={false} dataKey="given" name={t('Kanallarga berildi')} stroke="var(--series-2)" strokeWidth={2} dot={flowChart.length < 4} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {chosen &&
        (isMainCanal(chosen.post) ? (
          <MainCanalModal data={data} balance={chosen} onClose={() => setOpenId('')} />
        ) : (
          <CanalDetail key={chosen.post.id} data={data} balance={chosen} onClose={() => setOpenId('')} />
        ))}
    </div>
  );
}
