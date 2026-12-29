import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CalendarX2,
  Clock,
  Database,
  Droplets,
  FileText,
  Users,
  Waves,
  X,
} from 'lucide-react';
import { haText, limitText } from '../lib/fieldText';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import type { DashboardSection, Farmer, PhotoProof } from '../types';
import { formatDuration, formatM3, formatUzTimestamp, localDateIso } from '../lib/geo';
import { normalizeFarmerPlots, shortCropLabel } from '../lib/crops';
import { t, tData, useLang, type TextKey, tName } from '../lib/i18n';
import { isNotIrrigated, liveSeasonM3, sameIrrigation, summarizeIrrigation } from '../lib/irrigation';
import { ACTION_LOOK, hasPosition, toPhotoPoint } from '../lib/photoPoints';
import { loadSamples } from '../lib/loadSamples';
import { seedInitialWorkspaceData } from '../lib/seedService';
import { fetchHistory } from '../lib/serverSync';
import { cumulativeByHour, dailyUsage } from '../lib/usage';
import { usePolledJson } from '../hooks/usePolledJson';
import { useAuth } from './AuthProvider';
import { FieldContourMap, PaxtachiFieldsMap } from './FieldContourMap';
import { FarmerPassportModal } from './FarmerPassportModal';
import { ActionDetailModal } from './ActionDetailModal';
import { ActivityCard } from './ActivityCard';
import { MassifShareCard } from './MassifShareCard';
import { StatusStrip } from './StatusStrip';
import { StatCard } from './ui';
import { WaterChartCard } from './WaterChartCard';

interface DashboardOverviewProps {
  data: WorkspaceData;
  globalSearch: string;
  isOnline?: boolean;
  onNavigateSection?: (section: DashboardSection) => void;
}

type MapStatusFilter = 'all' | Farmer['status'];

const STATUS_LABEL: Record<Farmer['status'], { label: TextKey; textCls: string }> = {
  open: { label: 'Ochiq', textCls: 'text-emerald-400' },
  paused: { label: 'Pauzada', textCls: 'text-amber-400' },
  closed: { label: 'Yopilgan', textCls: 'text-slate-400' },
  over_limit: { label: 'Limitdan oshdi', textCls: 'text-rose-400' },
};

/** Daily use over the last week, today last; the chart below has the numbers. */
function Sparkline({ values }: { values: number[] }) {
  const max = Math.max(...values);
  if (max <= 0) return null;
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 100},${30 - (v / max) * 26}`).join(' ');
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" className="w-28 h-9 shrink-0" aria-hidden="true">
      <polygon points={`0,32 ${points} 100,32`} fill="var(--series-1)" fillOpacity={0.2} />
      <polyline
        points={points}
        fill="none"
        stroke="var(--series-1)"
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function DashboardOverview({
  data,
  globalSearch,
  isOnline = true,
  onNavigateSection,
}: DashboardOverviewProps) {
  const { profile, isAdmin, isLocalSession } = useAuth();
  const lang = useLang();
  // Loaded again as soon as the first farmers appear: the sample brings its own past readings
  const hasFarmers = data.farmers.length > 0;
  const loadHistory = useCallback(() => fetchHistory(), [hasFarmers]);
  const history = usePolledJson(loadHistory, 60_000);
  const [seedError, setSeedError] = useState('');
  const [seeding, setSeeding] = useState(false);
  const [selectedActionId, setSelectedActionId] = useState('');
  const [mapFilter, setMapFilter] = useState<MapStatusFilter>('all');
  const [drawerFarmerId, setDrawerFarmerId] = useState<string>('');
  const [passportFarmerId, setPassportFarmerId] = useState<string>('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => window.clearInterval(t);
  }, []);

  const handleSeed = async () => {
    if (!profile) return;
    setSeeding(true);
    try {
      if (isLocalSession) {
        await loadSamples(data);
      } else {
        await seedInitialWorkspaceData(profile);
        await data.reloadSettingsAndLogs();
      }
    } catch (err) {
      setSeedError(err instanceof Error ? err.message : 'Yuklashda xatolik');
    } finally {
      setSeeding(false);
    }
  };

  const openFarmerDrawer = (farmerId: string) => {
    setDrawerFarmerId(farmerId);
  };

  const irrigation = useMemo(
    () => summarizeIrrigation(data.farmers, data.waterActions, 'season', nowMs),
    [data.farmers, data.waterActions, nowMs]
  );
  const topFarmers = [...irrigation].sort((a, b) => b.seasonM3 - a.seasonM3).slice(0, 5);
  const dryWeek = useMemo(
    () => summarizeIrrigation(data.farmers, data.waterActions, '7d', nowMs).filter(isNotIrrigated),
    [data.farmers, data.waterActions, nowMs]
  );
  const todayM3 = useMemo(
    () =>
      summarizeIrrigation(data.farmers, data.waterActions, 'today', nowMs).reduce((s, x) => s + x.volumeM3, 0),
    [data.farmers, data.waterActions, nowMs]
  );
  const totalUsedM3 = irrigation.reduce((s, x) => s + x.seasonM3, 0);
  const totalLimitM3 = useMemo(
    () => data.farmers.reduce((s, f) => s + (f.seasonalLimitM3 || 0), 0),
    [data.farmers]
  );
  const totalUtilizationPct =
    totalLimitM3 > 0 ? Math.round((totalUsedM3 / totalLimitM3) * 100) : 0;

  const openFarms = useMemo(
    () => data.farmers.filter((f) => f.status === 'open'),
    [data.farmers]
  );
  const openAreaHa = useMemo(
    () => openFarms.reduce((s, f) => s + (f.areaHa || 0), 0),
    [openFarms]
  );
  const pausedFarms = useMemo(
    () => data.farmers.filter((f) => f.status === 'paused'),
    [data.farmers]
  );
  const overLimitFarms = useMemo(
    () =>
      data.farmers.filter(
        (f) => f.status === 'over_limit' || (f.seasonalLimitM3 > 0 && liveSeasonM3(f, nowMs) > f.seasonalLimitM3)
      ),
    [data.farmers, nowMs]
  );
  const expiredFarms = useMemo(
    () => openFarms.filter((f) => Boolean(f.plannedEndMs) && nowMs >= (f.plannedEndMs ?? 0)),
    [nowMs, openFarms]
  );
  const activeIncidents = useMemo(
    () => data.incidents.filter((i) => i.status !== 'resolved'),
    [data.incidents]
  );
  const onlineTablets = data.operators.filter((o) => o.isOnline).length;
  const batteries = data.operators.flatMap((o) => (o.isOnline && o.batteryPercent !== undefined ? [o.batteryPercent] : []));
  const averageBattery =
    batteries.length > 0 ? Math.round(batteries.reduce((s, b) => s + b, 0) / batteries.length) : null;

  const week = useMemo(() => {
    const used = dailyUsage(history ?? []);
    return Array.from({ length: 7 }, (_, i) => used.get(localDateIso(new Date(nowMs - (6 - i) * 86_400_000))) ?? 0);
  }, [history, nowMs]);
  // Yesterday's use up to this same time of day, between two hourly readings
  const vsYesterdayPct = useMemo(() => {
    const byHour = cumulativeByHour(history ?? [], localDateIso(new Date(nowMs - 86_400_000)));
    const now = new Date(nowMs);
    const from = byHour[now.getHours()];
    const to = byHour[now.getHours() + 1];
    if (from === null || to === null) return null;
    const usedByNow = from + ((to - from) * now.getMinutes()) / 60;
    return usedByNow > 0 ? Math.round((todayM3 / usedByNow - 1) * 100) : null;
  }, [history, nowMs, todayM3]);

  const mapFarmers = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return data.farmers.filter((f) => {
      if (mapFilter === 'over_limit') {
        const isOver =
          f.status === 'over_limit' || (f.seasonalLimitM3 > 0 && liveSeasonM3(f, nowMs) > f.seasonalLimitM3);
        if (!isOver) return false;
      } else if (mapFilter !== 'all' && f.status !== mapFilter) {
        return false;
      }
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        f.farmName.toLowerCase().includes(q) ||
        f.contourNumber.toLowerCase().includes(q) ||
        f.massif.toLowerCase().includes(q)
      );
    });
  }, [data.farmers, globalSearch, mapFilter, nowMs]);

  const statusCounts = useMemo(
    () => ({
      all: data.farmers.length,
      open: openFarms.length,
      paused: pausedFarms.length,
      over_limit: overLimitFarms.length,
      closed: data.farmers.filter((f) => f.status === 'closed').length,
    }),
    [data.farmers, openFarms.length, overLimitFarms.length, pausedFarms.length]
  );

  const todayIso = localDateIso(new Date(nowMs));
  const todayActions = data.waterActions.filter((a) => localDateIso(new Date(a.createdAt)) === todayIso);
  const withPhoto = todayActions.filter((a) => a.hasPhoto).length;
  const upcomingSchedules = useMemo(
    () =>
      [...(data.schedules ?? [])]
        .filter((s) => s.status === 'active' || s.status === 'planned')
        .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`))
        .slice(0, 4),
    [data.schedules]
  );

  const proofByAction = useMemo(
    () => new Map<string, PhotoProof>(data.photoProofs.filter((p) => !p.part).map((p) => [p.actionId, p])),
    [data.photoProofs]
  );

  const drawerFarmer = useMemo(
    () => (drawerFarmerId ? data.farmers.find((f) => f.id === drawerFarmerId) ?? null : null),
    [data.farmers, drawerFarmerId]
  );

  const drawerFarmerActions = useMemo(
    () =>
      drawerFarmer
        ? data.waterActions
            .filter((a) => a.farmerId === drawerFarmer.id)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .slice(0, 5)
        : [],
    [data.waterActions, drawerFarmer]
  );
  // Where the photos of the field's latest irrigation were taken
  const drawerPhotoPoints = useMemo(() => {
    if (!drawerFarmer || drawerFarmerActions.length === 0) return [];
    return sameIrrigation(drawerFarmerActions[0], data.waterActions)
      .flatMap((a) => proofByAction.get(a.id) ?? [])
      .filter(hasPosition)
      .map((p) => toPhotoPoint(p, drawerFarmer, data.settings));
  }, [data.settings, data.waterActions, drawerFarmer, drawerFarmerActions, proofByAction, lang]);

  const operatorNameByUid = useMemo(() => {
    const m = new Map<string, string>();
    for (const o of data.operators) m.set(o.uid, o.displayName);
    return m;
  }, [data.operators]);

  const isEmpty = data.farmers.length === 0 && !data.loading;
  const urgentCount = expiredFarms.length + overLimitFarms.length + activeIncidents.length;

  return (
    <div className="max-w-[1840px] mx-auto space-y-5">
      {/* Empty state bootstrap */}
      {isAdmin && isEmpty && (
        <div className="p-4 rounded-xl bg-surface border border-line flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-slate-300">
            {t('Hali fermer yo‘q. Haqiqiy fermerlarni qo‘shing yoki sinab ko‘rish uchun namuna yuklang.')}
            {seedError && <span className="block text-rose-400">{tData(seedError)}</span>}
          </span>
          <span className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigateSection?.('farmers')}
            className="h-9 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs"
          >
            {t('Fermer qo‘shish')}
          </button>
          <button
            type="button"
            onClick={() => void handleSeed()}
            disabled={seeding}
            className="h-9 px-4 rounded-lg bg-canvas border border-line hover:border-sky-500/50 disabled:opacity-60 text-slate-200 font-medium text-xs inline-flex items-center gap-1.5"
          >
            <Database className="w-4 h-4" />
            {seeding ? t('Yuklanmoqda...') : t('Namuna yuklash')}
          </button>
          </span>
        </div>
      )}

      <StatusStrip data={data} onNavigateSection={onNavigateSection} />

      {/* Single calm Urgent Alert strip (only when something genuinely needs attention) */}
      {urgentCount > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 rounded-xl bg-rose-500/[0.07] border border-rose-500/25 text-sm">
          <span className="inline-flex items-center gap-1.5 font-semibold text-rose-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {t('E’tibor talab')}:
          </span>

          {expiredFarms.map((f) => (
            <button
              key={`exp_${f.id}`}
              type="button"
              onClick={() => openFarmerDrawer(f.id)}
              className="text-rose-100 hover:text-white underline decoration-rose-400/50 underline-offset-4 text-xs sm:text-sm"
            >
              {f.contourNumber} {t('muddati o‘tdi')}
            </button>
          ))}

          {overLimitFarms.map((f) => (
            <button
              key={`ovr_${f.id}`}
              type="button"
              onClick={() => openFarmerDrawer(f.id)}
              className="text-amber-200 hover:text-white underline decoration-amber-400/50 underline-offset-4 text-xs sm:text-sm"
            >
              {f.contourNumber} {t('limitdan oshdi')}
            </button>
          ))}

          {activeIncidents.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigateSection?.('incidents')}
              className="text-rose-200 hover:text-white font-medium inline-flex items-center gap-1 ml-auto text-xs sm:text-sm"
            >
              {t('{n} ta avariya', { n: activeIncidents.length })}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* The four questions a dispatcher asks first */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          title={t('Bugungi suv sarfi')}
          value={`≈${formatM3(todayM3)}`}
          unit={t('m³')}
          note={t('Kiritilgan oqim va vaqt bo‘yicha taxminiy')}
          icon={Droplets}
          tone="sky"
          onClick={() => onNavigateSection?.('fields')}
        >
          <div className="flex items-end justify-between gap-3">
            <span className="text-xs text-slate-300">
              {vsYesterdayPct === null ? (
                t('Oxirgi 7 kun')
              ) : (
                <>
                  <strong className="tabular-nums text-slate-100">
                    {vsYesterdayPct > 0 ? '+' : ''}
                    {vsYesterdayPct}%
                  </strong>{' '}
                  {t('kechagi shu vaqtga nisbatan')}
                </>
              )}
            </span>
            <Sparkline values={week} />
          </div>
        </StatCard>

        <StatCard
          title={t('Hozir sug‘orilmoqda')}
          value={openAreaHa.toFixed(1)}
          unit={t('ga')}
          note={t('{n} ta dalada suv ochiq, {p} tasi pauzada', { n: openFarms.length, p: pausedFarms.length })}
          icon={Waves}
          tone="emerald"
          onClick={() => onNavigateSection?.('farmers')}
        >
          <div className="space-y-1.5">
            <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div className="h-full rounded-full bg-sky-400" style={{ width: `${Math.min(100, totalUtilizationPct)}%` }} />
            </div>
            <div className="text-xs text-slate-300">
              {t('Mavsumiy limitning {n}% i ishlatildi', { n: totalUtilizationPct })}
            </div>
          </div>
        </StatCard>

        <StatCard
          title={t('7 kunda sug‘ormagan')}
          value={String(dryWeek.length)}
          unit={t('ta fermer')}
          note={
            dryWeek.length > 0
              ? dryWeek.slice(0, 4).map((x) => x.farmer.contourNumber).join(', ')
              : t('Hamma sug‘organ')
          }
          icon={CalendarX2}
          tone="amber"
          onClick={() => onNavigateSection?.('fields')}
        >
          <div className="text-xs text-slate-300 space-y-1">
            <div>{t('Muddati o‘tgan ochiq dalalar')}: <strong className="tabular-nums">{expiredFarms.length}</strong></div>
            <div>{t('Limitdan oshgan')}: <strong className="tabular-nums">{overLimitFarms.length}</strong></div>
          </div>
        </StatCard>

        <StatCard
          title={t('Planshetlar')}
          value={`${onlineTablets} / ${data.operators.filter((o) => o.tabletId).length}`}
          unit={t('onlayn')}
          note={t('Hozir aloqada bo‘lgan planshetlar')}
          icon={Users}
          tone="sky"
          onClick={() => onNavigateSection?.('tablets')}
        >
          <div className="text-xs text-slate-300 space-y-1">
            <div>
              {t('Bugungi harakatlar')}: <strong className="tabular-nums">{todayActions.length}</strong>
              {todayActions.length > 0 && (
                <> · {t('foto bilan {n}%', { n: Math.round((withPhoto / todayActions.length) * 100) })}</>
              )}
            </div>
            <div>
              {t('Batareya o‘rtacha')}:{' '}
              <strong className="tabular-nums">{averageBattery === null ? '—' : `${averageBattery}%`}</strong>
            </div>
          </div>
        </StatCard>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 min-w-0">
          <WaterChartCard farmers={data.farmers} schedules={data.schedules ?? []} history={history} nowMs={nowMs} />
        </div>
        <MassifShareCard rows={irrigation} />
      </div>

      <ActivityCard data={data} globalSearch={globalSearch} todayM3={todayM3} onSelect={setSelectedActionId} />

      {/* Map + who received how much */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-8 min-w-0 bg-surface border border-line rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100">{t('Dalalar xaritasi')}</h2>
            <div className="flex flex-wrap items-center gap-1 p-0.5 rounded-lg bg-canvas border border-line">
              {(
                [
                  { id: 'all', label: 'Barchasi', count: statusCounts.all },
                  { id: 'open', label: 'Ochiq', count: statusCounts.open },
                  { id: 'paused', label: 'Pauzada', count: statusCounts.paused },
                  { id: 'over_limit', label: 'Limit', count: statusCounts.over_limit },
                  { id: 'closed', label: 'Yopilgan', count: statusCounts.closed },
                ] as const
              ).map((chip) => {
                const active = mapFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setMapFilter(chip.id)}
                    className={`h-7 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1 transition-colors ${
                      active
                        ? 'bg-sky-500 text-slate-950 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span>{t(chip.label)}</span>
                    <span className="font-mono tabular-nums opacity-80">{chip.count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <PaxtachiFieldsMap
            farmers={mapFarmers}
            waterActions={data.waterActions}
            selectedFarmerId={drawerFarmerId}
            onSelectFarmer={openFarmerDrawer}
            onAssignContour={
              onNavigateSection ? () => onNavigateSection('farmers') : undefined
            }
            heightClass="h-[380px] sm:h-[440px]"
            isOnline={isOnline}
            title={t('Paxtachi tumani dalalari')}
          />
        </div>

        <div className="xl:col-span-4 min-w-0 space-y-4">
        <div className="bg-surface border border-line rounded-xl p-4 flex flex-col">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-line">
            <h2 className="text-sm font-semibold text-slate-100">{t('Kim qancha suv oldi')}</h2>
            <button
              type="button"
              onClick={() => onNavigateSection?.('fields')}
              className="text-xs text-sky-400 hover:text-sky-300 font-medium inline-flex items-center gap-1"
            >
              {t('To‘liq hisob')}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-line">
            {topFarmers.map(({ farmer: f, count, seasonM3, lastMs }) => {
              const pct = f.seasonalLimitM3 > 0 ? Math.round((seasonM3 / f.seasonalLimitM3) * 100) : 0;
              const days = lastMs === null ? null : Math.floor((nowMs - lastMs) / 86_400_000);
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => openFarmerDrawer(f.id)}
                  className="w-full py-3 text-left space-y-1.5 hover:bg-elevated/50 rounded-lg transition-colors"
                >
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-100 truncate">{tName(f.name)}</span>
                    <span className="text-sm font-bold tabular-nums text-slate-100 whitespace-nowrap">
                      {formatM3(seasonM3)} {t('m³')}
                    </span>
                  </span>
                  <span className="block h-2 rounded-full bg-slate-800 overflow-hidden">
                    <span
                      className={`block h-full rounded-full ${
                        pct > 100 ? 'bg-rose-500' : pct >= 90 ? 'bg-amber-400' : 'bg-sky-400'
                      }`}
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </span>
                  <span className="flex items-center justify-between gap-2 text-xs text-slate-400">
                    <span>
                      {t('{n} marta', { n: count })} ·{' '}
                      {f.status === 'open'
                        ? t('hozir ochiq')
                        : days === null
                          ? t('sug‘orish qaydi yo‘q')
                          : days <= 0
                            ? t('bugun sug‘ordi')
                            : t('{n} kun oldin', { n: days })}
                    </span>
                    <span className={pct > 100 ? 'text-rose-400 font-semibold' : ''}>{f.seasonalLimitM3 > 0 ? t('Limitning {n}% i', { n: pct }) : t('Limit kiritilmagan')}</span>
                  </span>
                </button>
              );
            })}
            {topFarmers.length === 0 && (
              <div className="py-10 text-center text-sm text-slate-500">{t('Fermerlar hali qo‘shilmagan.')}</div>
            )}
          </div>
        </div>

        <div className="bg-surface border border-line rounded-xl p-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-line">
            <h2 className="text-sm font-semibold text-slate-100 inline-flex items-center gap-1.5">
              <CalendarDays className="w-4 h-4 text-sky-400" />
              {t('Yaqin navbatlar')}
            </h2>
            <button
              type="button"
              onClick={() => onNavigateSection?.('schedule')}
              className="text-xs text-sky-400 hover:text-sky-300 font-medium"
            >
              {t('Barchasi')}
            </button>
          </div>
          <div className="divide-y divide-line">
            {upcomingSchedules.length === 0 && (
              <div className="py-6 text-center text-sm text-slate-400">{t('Rejalashtirilgan navbatlar yo‘q.')}</div>
            )}
            {upcomingSchedules.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => openFarmerDrawer(s.farmerId)}
                className="w-full py-2.5 text-left hover:bg-elevated/50 rounded-lg transition-colors space-y-1"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-slate-100 truncate">{tName(s.farmerName)}</span>
                  <span
                    className={`text-xs font-medium shrink-0 ${s.status === 'active' ? 'text-emerald-400' : 'text-sky-400'}`}
                  >
                    {s.status === 'active' ? t('Jarayonda') : t('Rejada')}
                  </span>
                </span>
                <span className="flex items-center justify-between gap-2 text-xs text-slate-400 tabular-nums">
                  <span className="truncate">
                    {s.contourNumber} · {s.date === todayIso ? t('Bugun') : s.date.split('-').reverse().join('.')} {s.startTime}
                  </span>
                  <span className="text-slate-300 shrink-0">{formatM3(s.plannedM3)} {t('m³')}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
      </div>


      {/* In-place Farmer Quick-View Drawer */}
      {drawerFarmer && (() => {
        const plots = normalizeFarmerPlots(drawerFarmer);
        const pct =
          drawerFarmer.seasonalLimitM3 > 0
            ? Math.round((liveSeasonM3(drawerFarmer, nowMs) / drawerFarmer.seasonalLimitM3) * 100)
            : 0;
        const isExpired =
          drawerFarmer.status === 'open' &&
          Boolean(drawerFarmer.plannedEndMs) &&
          nowMs >= (drawerFarmer.plannedEndMs ?? 0);
        const remSec =
          drawerFarmer.status === 'open' && drawerFarmer.plannedEndMs
            ? Math.max(0, Math.floor((drawerFarmer.plannedEndMs - nowMs) / 1000))
            : null;
        const st = STATUS_LABEL[drawerFarmer.status];
        const opName =
          operatorNameByUid.get(drawerFarmer.assignedOperatorUid) ||
          drawerFarmer.assignedOperatorName ||
          t('Biriktirilmagan');

        return (
          <div className="fixed inset-0 z-50 flex justify-end">
            <div
              className="fixed inset-0 bg-black/65"
              onClick={() => setDrawerFarmerId('')}
            />
            <div className="relative w-full max-w-md bg-panel border-l border-line h-full flex flex-col">
              <div className="px-5 py-4 border-b border-line flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <h3 className="text-base font-semibold text-white truncate">
                    {tName(drawerFarmer.name)}
                  </h3>
                  <div className="text-xs text-slate-400">
                    {drawerFarmer.contourNumber} · {haText(drawerFarmer.areaHa)} ·{' '}
                    <span className={isExpired ? 'text-rose-400 font-medium' : `${st.textCls} font-medium`}>
                      {isExpired ? t('Muddati o‘tgan') : t(st.label)}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerFarmerId('')}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {drawerFarmer.status === 'open' && drawerFarmer.plannedEndMs ? (
                  <div
                    className={`px-3.5 py-2.5 rounded-lg border text-xs font-medium flex items-center justify-between gap-2 ${
                      isExpired
                        ? 'bg-rose-500/15 border-rose-400/50 text-rose-200'
                        : 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" />
                      {isExpired ? t('Muddati o‘tgan') : `${t('Qoldi')}: ${formatDuration(remSec ?? 0)}`}
                    </span>
                    <span className="font-mono tabular-nums">
                      {formatUzTimestamp(new Date(drawerFarmer.plannedEndMs))}
                    </span>
                  </div>
                ) : null}

                <div className="p-4 rounded-xl bg-surface border border-line space-y-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-2xl font-semibold font-mono tabular-nums text-white">
                      {formatM3(liveSeasonM3(drawerFarmer, nowMs))}{' '}
                      <span className="text-sm font-normal text-sky-400">{t('m³')}</span>
                    </span>
                    <span className="text-xs font-mono tabular-nums text-slate-400">
                      {t('Limit')}: {limitText(drawerFarmer.seasonalLimitM3)}{drawerFarmer.seasonalLimitM3 > 0 && ` (${pct}%)`}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        pct >= 100 ? 'bg-rose-500' : pct >= 85 ? 'bg-amber-400' : 'bg-sky-400'
                      }`}
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                  <div className="text-xs text-slate-400 flex flex-wrap gap-x-3 gap-y-1 pt-1">
                    <span>{t('Oqim')}: <strong className="text-sky-300 font-mono">{drawerFarmer.status === 'open' ? drawerFarmer.flowRateLps : 0} {t('l/s')}</strong></span>
                    <span>·</span>
                    <span>{tData(drawerFarmer.massif)}</span>
                    <span>·</span>
                    <span>{tName(opName)}</span>
                  </div>
                </div>

                {/* Unboxed clean crop summary */}
                <div className="text-xs text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1.5 px-1">
                  {plots.map((p) => (
                    <span key={p.id} className="inline-flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: p.color || '#10B981' }}
                      />
                      <span>{tData(shortCropLabel(p.cropType))}</span>
                      <span className="font-mono text-slate-400">{haText(p.areaHa)}</span>
                    </span>
                  ))}
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-400">
                    {drawerPhotoPoints.length > 0
                      ? t('Dala xaritasi va oxirgi sug‘orishda rasm olingan joylar')
                      : t('Dala xaritasi')}
                  </div>
                  <FieldContourMap
                    farmer={drawerFarmer}
                    photoPoints={drawerPhotoPoints}
                    heightClass="h-[280px]"
                    isOnline={isOnline}
                    compact
                  />
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-400">{t('Oxirgi harakatlar')}</div>
                  {drawerFarmerActions.length === 0 ? (
                    <div className="text-xs text-slate-500 py-2">
                      {t('Bu dala bo‘yicha harakatlar hali yo‘q.')}
                    </div>
                  ) : (
                    <div className="divide-y divide-line rounded-xl bg-surface border border-line px-3.5">
                      {drawerFarmerActions.map((act) => {
                        const proof = proofByAction.get(act.id);
                        return (
                          <button
                            key={act.id}
                            type="button"
                            onClick={() => setSelectedActionId(act.id)}
                            className="w-full py-2.5 flex items-center gap-3 text-left text-xs hover:bg-elevated/50"
                          >
                            <span className="flex-1 min-w-0">
                              <span className="block text-slate-200 font-medium">
                                {t(ACTION_LOOK[act.actionType].label)} ·{' '}
                                <span className="text-slate-400 font-normal">{tData(act.reason)}</span>
                              </span>
                              <span className="block text-[11px] text-slate-400 mt-0.5 tabular-nums">
                                {formatUzTimestamp(new Date(act.createdAt))} · {tName(act.operatorName)}
                              </span>
                            </span>
                            {proof && (
                              <img
                                src={proof.dataUrl}
                                alt=""
                                loading="lazy"
                                className="w-14 h-11 rounded-md object-cover bg-black shrink-0"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div className="p-4 border-t border-line flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPassportFarmerId(drawerFarmer.id)}
                  className="h-10 px-3.5 rounded-lg bg-surface hover:bg-elevated border border-line text-slate-100 font-medium text-xs inline-flex items-center justify-center gap-1.5 shrink-0"
                >
                  <FileText className="w-4 h-4 text-sky-400" />
                  {t('Pasport (PDF)')}
                </button>
                {onNavigateSection && (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerFarmerId('');
                      onNavigateSection('farmers');
                    }}
                    className="flex-1 h-10 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm inline-flex items-center justify-center gap-1.5"
                  >
                    {t('Fermerlar bo‘limida ochish')}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {selectedActionId && (
        <ActionDetailModal
          key={selectedActionId}
          data={data}
          actionId={selectedActionId}
          isOnline={isOnline}
          onClose={() => setSelectedActionId('')}
        />
      )}

      {/* Single-farmer Printable PDF Passport */}
      {passportFarmerId && (() => {
        const pf = data.farmers.find((f) => f.id === passportFarmerId);
        if (!pf) return null;
        const pActions = data.waterActions
          .filter((a) => a.farmerId === pf.id)
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        const pPhoto =
          data.photoProofs
            .filter((p) => p.farmerId === pf.id)
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))[0] ?? null;
        return (
          <FarmerPassportModal
            farmer={pf}
            actions={pActions}
            latestPhoto={pPhoto}
            onClose={() => setPassportFarmerId('')}
          />
        );
      })()}
    </div>
  );
}
