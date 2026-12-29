import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CameraOff,
  CheckCircle2,
  Droplets,
  Eye,
  FileSpreadsheet,
  Maximize,
  MessageSquare,
  OctagonPause,
  Printer,
  TriangleAlert,
  Users,
  Waves,
} from 'lucide-react';
import { Area, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { haText } from '../lib/fieldText';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { usePolledJson } from '../hooks/usePolledJson';
import { exportFullReportXlsx } from '../lib/excelExport';
import { formatDuration, formatM3, formatUzTimestamp, localDateIso } from '../lib/geo';
import { t, tData, tName } from '../lib/i18n';
import { isNotIrrigated, liveSeasonM3, summarizeIrrigation, type FarmerIrrigation } from '../lib/irrigation';
import { ACTION_LOOK } from '../lib/photoPoints';
import { fetchHistory, type HistoryPoint } from '../lib/serverSync';
import { cumulativeByHour, dailyUsage } from '../lib/usage';
import type { DashboardSection, Farmer, IrrigationSchedule } from '../types';
import { ActionDetailModal } from './ActionDetailModal';
import { problemOf } from './ActivityCard';
import { LossCard } from './LossCard';
import { MassifShareCard } from './MassifShareCard';
import { RoundsCard } from './RoundsCard';
import { ReportModal } from './ReportModal';
import { SendMessageModal } from './SendMessageModal';
import { Badge, BTN, BTN_PRIMARY, CARD, Meter, SectionHead, Segments, StatCard, TH } from './ui';
import { plannedByHour } from './WaterChartCard';

const DAY_MS = 86_400_000;
const STREAM_LENGTH = 10;
const AXIS = { stroke: '#8294AB', fontSize: 11, tickLine: false } as const;

interface LiveReportViewProps {
  data: WorkspaceData;
  globalSearch: string;
  isOnline: boolean;
  onNavigateSection: (section: DashboardSection) => void;
}

function useNow(everyMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(timer);
  }, [everyMs]);
  return now;
}

/** Water of each whole hour; the hour still running would look like a drop. */
function perHour(cumulative: (number | null)[], lastHour: number): (number | null)[] {
  return cumulative.map((value, hour) => {
    const before = hour > 0 ? cumulative[hour - 1] : null;
    return value === null || before === null || hour > lastHour ? null : value - before;
  });
}

type Range = 'hours' | '7d' | '30d';

function RateChart({
  schedules,
  history,
  nowMs,
}: {
  schedules: IrrigationSchedule[];
  history: HistoryPoint[] | null;
  nowMs: number;
}) {
  const [range, setRange] = useState<Range>('hours');
  const rows = useMemo(() => {
    const now = new Date(nowMs);
    const planOf = (day: string) => schedules.filter((s) => s.date === day);
    if (range === 'hours') {
      const today = perHour(cumulativeByHour(history ?? [], localDateIso(now)), now.getHours());
      const yesterday = perHour(cumulativeByHour(history ?? [], localDateIso(new Date(nowMs - DAY_MS))), 24);
      const plan = planOf(localDateIso(now));
      return Array.from({ length: 24 }, (_, i) => {
        const to = plannedByHour(plan, i + 1);
        return {
          name: `${String(i + 1).padStart(2, '0')}:00`,
          used: today[i + 1],
          yesterday: yesterday[i + 1],
          plan: to === null ? null : to - (plannedByHour(plan, i) ?? 0),
        };
      });
    }
    const days = range === '7d' ? 7 : 30;
    const used = dailyUsage(history ?? []);
    const list = Array.from({ length: days }, (_, i) => {
      const day = localDateIso(new Date(nowMs - (days - 1 - i) * DAY_MS));
      const plan = planOf(day);
      return {
        name: `${day.slice(8)}.${day.slice(5, 7)}`,
        used: used.has(day) ? Math.round(used.get(day)!) : null,
        yesterday: null,
        plan: plan.length > 0 ? plan.reduce((s, p) => s + p.plannedM3, 0) : null,
      };
    });
    // Days before the first reading would only leave the chart half empty
    const first = list.findIndex((r) => r.used !== null || r.plan !== null);
    return first > 0 ? list.slice(first) : list;
  }, [history, nowMs, range, schedules]);
  const has = (key: 'used' | 'yesterday' | 'plan') => rows.some((r) => r[key] !== null);

  return (
    <div className={`${CARD} p-4 h-full flex flex-col gap-3`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">{t('Suv sarfi dinamikasi va reja')}</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            {range === 'hours' ? t('Har bir to‘liq soatda berilgan suv, m³') : t('Har kuni berilgan suv, m³ (bugun hali tugamagan)')}
          </p>
        </div>
        <Segments
          value={range}
          onChange={setRange}
          items={[
            { id: 'hours', label: t('Soatlik') },
            { id: '7d', label: t('7 kun') },
            { id: '30d', label: t('30 kun') },
          ]}
        />
      </div>
      <div className="flex-1 min-h-72 h-72">
        {!has('used') && !has('yesterday') && !has('plan') ? (
          <div className="h-full flex items-center justify-center text-center text-sm text-slate-400 px-6">
            {t('Ko‘rsatkichlar har soatda yoziladi; grafik asta-sekin to‘ladi.')}
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={rows} margin={{ top: 6, right: 22, left: 0 }}>
              <CartesianGrid stroke="#8294AB" strokeOpacity={0.2} vertical={false} />
              <XAxis dataKey="name" minTickGap={24} {...AXIS} />
              <YAxis axisLine={false} tickFormatter={(v: number) => formatM3(v)} {...AXIS} />
              <Tooltip
                cursor={{ stroke: '#8294AB', strokeDasharray: '4 4' }}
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
              <Legend
                wrapperStyle={{ fontSize: '12px' }}
                formatter={(label) => <span style={{ color: 'var(--color-ink)' }}>{label}</span>}
              />
              <Area
                isAnimationActive={false}
                dataKey="used"
                name={t('Haqiqiy sarf')}
                stroke="var(--series-1)"
                strokeWidth={2.5}
                fill="var(--series-1)"
                fillOpacity={0.18}
              />
              {has('yesterday') && (
                <Line
                  isAnimationActive={false}
                  dataKey="yesterday"
                  name={t('Kecha')}
                  stroke="var(--series-3)"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  dot={false}
                />
              )}
              {has('plan') && (
                <Line
                  isAnimationActive={false}
                  dataKey="plan"
                  name={t('Reja')}
                  stroke="var(--series-4)"
                  strokeWidth={2}
                  strokeDasharray="2 4"
                  dot={range === 'hours' ? false : { r: 3 }}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

/** Fields receiving water now, counted on every second. */
function OpenFieldsCard({ rows }: { rows: FarmerIrrigation[] }) {
  const now = useNow(1000);
  const farmers = rows.map((r) => r.farmer);
  // A pause or a new measurement restarts the field's own counter, not the irrigation
  const current = new Map(rows.map((r) => [r.farmer.id, r.irrigations[0]]));
  const before = new Map(
    rows.map((r) => [r.farmer.id, r.seasonM3 - (r.irrigations[0]?.volumeM3 ?? r.seasonM3 - (r.farmer.usedM3 || 0))])
  );
  return (
    <div className={`${CARD} overflow-hidden`}>
      <div className="p-4">
        <h3 className="text-sm font-semibold text-slate-100">
          {t('Hozir suv olayotgan dalalar')} ({farmers.length})
        </h3>
        <p className="text-xs text-slate-400 mt-0.5">{t('Hajm oqim va vaqt bo‘yicha taxminiy hisoblanadi')}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-canvas text-xs text-slate-400">
            <tr>
              <th className={TH}>{t('Fermer va hudud')}</th>
              <th className={TH}>{t('Ochilgan vaqti')}</th>
              <th className={`${TH} text-right`}>{t('Oqim')}</th>
              <th className={`${TH} text-right`}>{t('Shu safar berildi')}</th>
              <th className={TH}>{t('Qolgan vaqt')}</th>
              <th className={TH}>{t('Mavsumiy limit')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {farmers.map((f) => {
              const season = liveSeasonM3(f, now);
              const pct = f.seasonalLimitM3 > 0 ? Math.round((season / f.seasonalLimitM3) * 100) : 0;
              const given = Math.max(0, season - (before.get(f.id) ?? 0));
              const startMs = current.get(f.id)?.startMs;
              const leftMs = f.plannedEndMs ? f.plannedEndMs - now : null;
              return (
                <tr key={f.id}>
                  <td className="py-2.5 px-4 whitespace-nowrap">
                    <div className="font-medium text-slate-100">
                      {tName(f.name)} <span className="text-slate-400">{f.contourNumber}</span>
                    </div>
                    <div className="text-xs text-slate-400">
                      {tData(f.massif)} · {haText(f.areaHa)}
                    </div>
                  </td>
                  <td className="py-2.5 px-4 whitespace-nowrap tabular-nums text-slate-300">
                    {startMs ? formatUzTimestamp(new Date(startMs)) : '—'}
                  </td>
                  <td className="py-2.5 px-4 whitespace-nowrap text-right tabular-nums text-slate-200">
                    ≈{formatM3(f.flowRateLps || 0)} {t('l/s')}
                  </td>
                  <td className="py-2.5 px-4 whitespace-nowrap text-right tabular-nums font-semibold text-sky-400">
                    ≈{formatM3(Math.floor(given))}.{Math.floor((given % 1) * 10)} {t('m³')}
                  </td>
                  <td className="py-2.5 px-4 whitespace-nowrap tabular-nums">
                    {leftMs === null ? (
                      '—'
                    ) : leftMs > 0 ? (
                      <span className="text-emerald-400">{formatDuration(Math.floor(leftMs / 1000))}</span>
                    ) : (
                      <span className="text-rose-400 font-medium">{t('Muddati o‘tgan')}</span>
                    )}
                  </td>
                  <td className="py-2.5 px-4 min-w-36">
                    <div className="text-xs tabular-nums text-slate-300 mb-1">{pct}%</div>
                    <Meter pct={pct} tone={pct > 100 ? 'rose' : pct >= 90 ? 'amber' : 'sky'} />
                  </td>
                </tr>
              );
            })}
            {farmers.length === 0 && (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-400">
                  {t('Hozir suv ochiq dala yo‘q.')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The wall-screen report: today's figures, the plan and every action as it arrives. */
export function LiveReportView({ data, globalSearch, isOnline, onNavigateSection }: LiveReportViewProps) {
  const now = useNow(15_000);
  const hasFarmers = data.farmers.length > 0;
  const loadHistory = useCallback(() => fetchHistory(), [hasFarmers]);
  const history = usePolledJson(loadHistory, 60_000);
  const [actionId, setActionId] = useState('');
  const [messageTo, setMessageTo] = useState('');
  const [reportOpen, setReportOpen] = useState(false);

  const today = localDateIso(new Date(now));
  const season = useMemo(
    () => summarizeIrrigation(data.farmers, data.waterActions, 'season', now),
    [data.farmers, data.waterActions, now]
  );
  const todayRows = useMemo(
    () => summarizeIrrigation(data.farmers, data.waterActions, 'today', now),
    [data.farmers, data.waterActions, now]
  );
  const todayM3 = todayRows.reduce((s, r) => s + r.volumeM3, 0);
  const planM3 = (data.schedules ?? []).filter((s) => s.date === today).reduce((s, x) => s + x.plannedM3, 0);
  const planPct = planM3 > 0 ? Math.round((todayM3 / planM3) * 100) : null;
  const todayActions = data.waterActions.filter((a) => localDateIso(new Date(a.createdAt)) === today);

  const ha = (list: Farmer[]) => Math.round(list.reduce((s, f) => s + (f.areaHa || 0), 0) * 10) / 10;
  const open = data.farmers.filter((f) => f.status === 'open');
  const paused = data.farmers.filter((f) => f.status === 'paused');
  const totalHa = ha(data.farmers);
  const openPct = totalHa > 0 ? Math.round((ha(open) / totalHa) * 100) : 0;
  const flow = open.reduce((s, f) => s + (f.flowRateLps || 0), 0);
  const incidents = data.incidents.filter((i) => i.status !== 'resolved').length;
  const online = data.operators.filter((o) => o.isOnline).length;
  const tablets = data.operators.filter((o) => o.tabletId).length;

  const stream = useMemo(() => {
    const farmers = new Map(data.farmers.map((f) => [f.id, f]));
    const proofs = new Map(data.photoProofs.filter((p) => !p.part).map((p) => [p.actionId, p]));
    const q = globalSearch.trim().toLowerCase();
    return data.waterActions
      .filter(
        (a) =>
          !q ||
          `${a.farmerName} ${a.farmName} ${a.contourNumber} ${a.operatorName} ${a.massif} ${a.reason}`
            .toLowerCase()
            .includes(q)
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, STREAM_LENGTH)
      .map((action) => {
        const farmer = farmers.get(action.farmerId);
        const proof = proofs.get(action.id);
        return { action, farmer, proof, problem: problemOf(action, farmer, proof, data.settings) };
      });
  }, [data.farmers, data.photoProofs, data.settings, data.waterActions, globalSearch]);

  const dry = todayRows.filter(isNotIrrigated).length;
  const summary: [string, string][] = [
    [t('Bugungi suv sarfi'), `≈${formatM3(todayM3)} ${t('m³')}`],
    [t('Bugungi reja'), planM3 > 0 ? `${formatM3(planM3)} ${t('m³')}` : '—'],
    [t('Faol sug‘orish maydoni'), `${ha(open)} ${t('ga')}`],
    [t('To‘xtatilgan dalalar'), `${paused.length} (${ha(paused)} ${t('ga')})`],
    [t('Sug‘organ fermerlar'), String(todayRows.length - dry)],
    [t('Qayd etilgan amallar'), String(todayActions.length)],
    [t('Faol avariyalar'), String(incidents)],
    [t('Aloqadagi planshetlar'), `${online} / ${tablets}`],
  ];

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };

  return (
    <div className="space-y-5">
      <SectionHead
        title={t('Batafsil hisobot (live)')}
        note={t('Bugungi sarf, reja va dalalardan kelayotgan harakatlar. Sahifa o‘zi yangilanadi')}
      >
        <Badge tone={isOnline ? 'emerald' : 'rose'}>{isOnline ? t('Jonli') : t('Aloqa yo‘q')}</Badge>
        <button type="button" onClick={toggleFullscreen} className={BTN}>
          <Maximize className="w-3.5 h-3.5 text-sky-400" />
          {t('To‘liq ekran')}
        </button>
        <button type="button" onClick={() => setReportOpen(true)} className={BTN}>
          <Printer className="w-3.5 h-3.5 text-sky-400" />
          PDF
        </button>
        <button
          type="button"
          onClick={() =>
            exportFullReportXlsx({
              farmers: data.farmers,
              waterActions: todayActions,
              schedules: (data.schedules ?? []).filter((s) => s.date === today),
            })
          }
          className={BTN_PRIMARY}
        >
          <FileSpreadsheet className="w-4 h-4" />
          Excel
        </button>
      </SectionHead>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          title={t('Jami suv sarfi (bugun)')}
          value={`≈${formatM3(todayM3)}`}
          unit={t('m³')}
          note={planPct === null ? t('Bugunga navbat rejalanmagan') : t('Kunlik rejaning {n}% i', { n: planPct })}
          icon={Droplets}
          tone="sky"
          onClick={() => onNavigateSection('fields')}
        >
          <Meter pct={planPct ?? 0} tone="sky" />
          <div className="mt-2 text-xs text-slate-300">
            {t('Bugungi reja')}: <strong className="tabular-nums">{planM3 > 0 ? `${formatM3(planM3)} ${t('m³')}` : '—'}</strong>
          </div>
        </StatCard>
        <StatCard
          title={t('Faol sug‘orish maydoni')}
          value={String(ha(open))}
          unit={t('ga')}
          note={t('{n} ta dalada suv ochiq', { n: open.length })}
          icon={Waves}
          tone="emerald"
          onClick={() => onNavigateSection('farmers')}
        >
          <Meter pct={openPct} tone="emerald" />
          <div className="mt-2 text-xs text-slate-300">
            {t('Jami maydonning {n}% i', { n: openPct })} · ≈{formatM3(flow)} {t('l/s')}
          </div>
        </StatCard>
        <StatCard
          title={t('To‘xtatilgan dalalar')}
          value={String(paused.length)}
          unit={`(${ha(paused)} ${t('ga')})`}
          note={paused.length > 0 ? paused.slice(0, 4).map((f) => f.contourNumber).join(', ') : t('To‘xtatilgan dala yo‘q')}
          icon={OctagonPause}
          tone="amber"
          onClick={() => onNavigateSection('incidents')}
        >
          <div className="text-xs text-slate-300">
            {t('Faol avariyalar')}: <strong className="tabular-nums">{incidents}</strong>
          </div>
        </StatCard>
        <StatCard
          title={t('Planshetlar')}
          value={`${online} / ${tablets}`}
          unit={t('onlayn')}
          note={t('Hozir aloqada bo‘lgan planshetlar')}
          icon={Users}
          tone="sky"
          onClick={() => onNavigateSection('tablets')}
        >
          <div className="text-xs text-slate-300 space-y-1">
            <div>
              {t('Bugungi harakatlar')}: <strong className="tabular-nums">{todayActions.length}</strong>
            </div>
            <div>
              {t('Foto-isbot')}:{' '}
              <strong className="tabular-nums">
                {todayActions.filter((a) => a.hasPhoto).length} / {todayActions.filter((a) => a.actionType !== 'measure').length}
              </strong>
            </div>
          </div>
        </StatCard>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 min-w-0">
          <RateChart schedules={data.schedules ?? []} history={history} nowMs={now} />
        </div>
        <MassifShareCard rows={season} />
      </div>

      <RoundsCard rows={season} globalSearch={globalSearch} />

      <LossCard data={data} history={history} now={now} />

      <div className={`${CARD} overflow-hidden`}>
        <div className="p-4">
          <h3 className="text-sm font-semibold text-slate-100">
            {t('Dala planshetlaridan kelayotgan harakatlar va foto-isbotlar')}
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            {t('Oxirgi {n} ta harakat, yangisi tepada', { n: stream.length })}
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-canvas text-xs text-slate-400">
              <tr>
                <th className={TH}>{t('Xodim va planshet')}</th>
                <th className={TH}>{t('Fermer va hudud')}</th>
                <th className={TH}>{t('Harakat va sabab')}</th>
                <th className={TH}>{t('Vaqti va davomi')}</th>
                <th className={TH}>{t('Mavsumiy sarf')}</th>
                <th className={TH}>{t('Foto-isbot')}</th>
                <th className={TH}>{t('Holati')}</th>
                <th className={TH}>{t('Amallar')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {stream.map(({ action: a, farmer, proof, problem }) => {
                const operator = data.operators.find((o) => o.uid === a.operatorUid && o.role === 'operator');
                return (
                  <tr key={a.id}>
                    <td className="py-3 px-3 2xl:px-4 2xl:whitespace-nowrap">
                      <div className="font-medium text-slate-100">{tName(a.operatorName)}</div>
                      <div className="text-xs text-slate-400">#{a.tabletId}</div>
                    </td>
                    <td className="py-3 px-3 2xl:px-4 2xl:whitespace-nowrap">
                      <div className="font-medium text-slate-100">{tName(a.farmerName)}</div>
                      <div className="text-xs text-slate-400">
                        {a.contourNumber} · {tData(a.massif)}
                        {farmer && ` · ${haText(farmer.areaHa)}`}
                      </div>
                    </td>
                    <td className="py-3 px-3 2xl:px-4 min-w-32">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md text-xs font-semibold ${ACTION_LOOK[a.actionType].cls}`}
                      >
                        {t(ACTION_LOOK[a.actionType].label)}
                      </span>
                      <div className="mt-1 text-xs text-slate-400">{tData(a.reason)}</div>
                    </td>
                    <td className="py-3 px-3 2xl:px-4 whitespace-nowrap tabular-nums">
                      <div className="text-slate-100">{formatUzTimestamp(new Date(a.createdAt))}</div>
                      {a.durationSeconds > 0 && (
                        <div className="text-xs text-slate-400">{formatDuration(a.durationSeconds)}</div>
                      )}
                    </td>
                    <td className="py-3 px-3 2xl:px-4 whitespace-nowrap tabular-nums">
                      <div className="font-semibold text-slate-100">
                        ≈{formatM3(a.volumeM3)} {t('m³')}
                      </div>
                      {a.flowRateLps > 0 && (
                        <div className="text-xs text-slate-400">
                          ≈{formatM3(a.flowRateLps)} {t('l/s')}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 2xl:px-4">
                      {proof ? (
                        <button type="button" onClick={() => setActionId(a.id)} aria-label={t('Ko‘rish')} className="block">
                          <img
                            src={proof.dataUrl}
                            alt=""
                            loading="lazy"
                            className="w-24 h-16 2xl:w-32 2xl:h-20 max-w-none rounded-lg object-cover bg-black"
                          />
                        </button>
                      ) : (
                        <span className="w-24 h-16 2xl:w-32 2xl:h-20 rounded-lg bg-canvas border border-line text-slate-500 inline-flex items-center justify-center">
                          <CameraOff className="w-4 h-4" />
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 2xl:px-4 text-xs">
                      <span
                        className={`inline-flex items-center gap-1.5 font-medium ${problem ? 'text-amber-400' : 'text-emerald-400'}`}
                      >
                        {problem ? (
                          <TriangleAlert className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        )}
                        {problem ? t(problem.key, { n: problem.n ?? '' }) : t('Tasdiqlangan')}
                      </span>
                      {a.syncedFromOffline && <div className="mt-1 text-slate-400">{t('oflayn bajarilgan')}</div>}
                    </td>
                    <td className="py-3 px-3 2xl:px-4">
                      <div className="flex flex-col gap-1.5 w-fit">
                        <button type="button" onClick={() => setActionId(a.id)} title={t('Ko‘rish')} aria-label={t('Ko‘rish')} className={BTN}>
                          <Eye className="w-3.5 h-3.5 text-sky-400" />
                          <span className="hidden 2xl:inline">{t('Ko‘rish')}</span>
                        </button>
                        {operator && (
                          <button type="button" onClick={() => setMessageTo(operator.uid)} title={t('Aloqa')} aria-label={t('Aloqa')} className={BTN}>
                            <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
                            <span className="hidden 2xl:inline">{t('Aloqa')}</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {stream.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    {t('Harakatlar hali yo‘q.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <OpenFieldsCard rows={season.filter((r) => r.farmer.status === 'open')} />

      {actionId && (
        <ActionDetailModal
          key={actionId}
          data={data}
          actionId={actionId}
          isOnline={isOnline}
          onClose={() => setActionId('')}
        />
      )}
      {messageTo && <SendMessageModal data={data} initialTarget={messageTo} onClose={() => setMessageTo('')} />}
      {reportOpen && (
        <ReportModal
          title={`${t('Batafsil hisobot')} — ${tData('Paxtachi tumani')}`}
          summary={summary}
          rows={todayRows}
          onClose={() => setReportOpen(false)}
        />
      )}
    </div>
  );
}
