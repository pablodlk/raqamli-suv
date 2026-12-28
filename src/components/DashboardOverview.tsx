import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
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
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import type { DashboardSection, Farmer, PhotoProof } from '../types';
import { formatDuration, formatM3, formatUzTimestamp, localDateIso } from '../lib/geo';
import { getCropColor, normalizeFarmerPlots, shortCropLabel } from '../lib/crops';
import { isNotIrrigated, liveSeasonM3, sameIrrigation, summarizeIrrigation } from '../lib/irrigation';
import { ACTION_LOOK, hasPosition, toPhotoPoint } from '../lib/photoPoints';
import { buildSampleSnapshot } from '../lib/localStore';
import { seedInitialWorkspaceData } from '../lib/seedService';
import { restoreBackup } from '../lib/serverSync';
import { useAuth } from './AuthProvider';
import { FieldContourMap, PaxtachiFieldsMap } from './FieldContourMap';
import { FarmerPassportModal } from './FarmerPassportModal';
import { ActionDetailModal } from './ActionDetailModal';
import { ActivityCard } from './ActivityCard';
import { UsageCompareCard } from './UsageCompareCard';

interface DashboardOverviewProps {
  data: WorkspaceData;
  globalSearch: string;
  isOnline?: boolean;
  onNavigateSection?: (section: DashboardSection) => void;
}

type MapStatusFilter = 'all' | Farmer['status'];
type ChartTab = 'farmers' | 'massifs' | 'crops';

const STATUS_LABEL: Record<Farmer['status'], { label: string; textCls: string }> = {
  open: { label: 'Ochiq', textCls: 'text-emerald-400' },
  paused: { label: 'Pauzada', textCls: 'text-amber-400' },
  closed: { label: 'Yopilgan', textCls: 'text-slate-400' },
  over_limit: { label: 'Limitdan oshdi', textCls: 'text-rose-400' },
};

export function DashboardOverview({
  data,
  globalSearch,
  isOnline = true,
  onNavigateSection,
}: DashboardOverviewProps) {
  const { profile, isAdmin, isLocalSession } = useAuth();
  const [seedError, setSeedError] = useState('');
  const [seeding, setSeeding] = useState(false);
  const [selectedActionId, setSelectedActionId] = useState('');
  const [mapFilter, setMapFilter] = useState<MapStatusFilter>('all');
  const [chartTab, setChartTab] = useState<ChartTab>('farmers');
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
        const sample = buildSampleSnapshot();
        const { operators, settings, auditLogs, notifications } = data;
        const known = new Set(operators.map((o) => o.id));
        await restoreBackup(
          JSON.stringify({
            format: 'raqamli-suv-backup',
            workspace: {
              ...sample,
              settings,
              auditLogs,
              notifications,
              operators: [...operators, ...sample.operators.filter((o) => !known.has(o.id))],
            },
          })
        );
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
  const topFarmers = [...irrigation].sort((a, b) => b.seasonM3 - a.seasonM3).slice(0, 6);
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
    totalLimitM3 > 0 ? Math.min(100, Math.round((totalUsedM3 / totalLimitM3) * 100)) : 0;

  const openFarms = useMemo(
    () => data.farmers.filter((f) => f.status === 'open'),
    [data.farmers]
  );
  const totalFlowLps = useMemo(
    () => openFarms.reduce((s, f) => s + (f.flowRateLps || 0), 0),
    [openFarms]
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
  const onlineTablets = useMemo(
    () => data.operators.filter((o) => o.isOnline !== false).length,
    [data.operators]
  );

  // Water distribution across massifs + never-irrigated fields count
  const waterFlowSummary = useMemo(() => {
    const roots = data.hydroposts.filter((h) => !h.parentPostId);
    const sourceLps =
      roots.length > 0
        ? roots.reduce((s, h) => s + (h.flowRateLps || 0), 0)
        : data.hydroposts.reduce((s, h) => s + (h.flowRateLps || 0), 0);

    const palette = ['#0EA5E9', '#10B981', '#F59E0B', '#A855F7', '#EC4899'];
    const map = new Map<string, number>();
    for (const { farmer, seasonM3 } of irrigation) {
      const key = farmer.massif.replace(' massivi', '');
      map.set(key, (map.get(key) ?? 0) + Math.round(seasonM3));
    }
    const shares = Array.from(map.entries())
      .map(([name, m3], idx) => ({
        name,
        m3,
        pct: totalUsedM3 > 0 ? Math.round((m3 / totalUsedM3) * 100) : 0,
        color: palette[idx % palette.length],
      }))
      .sort((a, b) => b.m3 - a.m3);

    return { sourceLps, shares };
  }, [data.hydroposts, irrigation, totalUsedM3]);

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

  const todayIso = localDateIso();
  const upcomingSchedules = useMemo(
    () =>
      [...(data.schedules ?? [])]
        .filter((s) => s.status === 'active' || s.status === 'planned')
        .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`))
        .slice(0, 5),
    [data.schedules]
  );

  const chartData = useMemo(() => {
    if (chartTab === 'farmers') {
      return [...data.farmers]
        .sort((a, b) => liveSeasonM3(b, nowMs) - liveSeasonM3(a, nowMs))
        .slice(0, 7)
        .map((f) => ({
          name: f.contourNumber,
          sarf: Math.round(liveSeasonM3(f, nowMs)),
          limit: Math.round(f.seasonalLimitM3 || 0),
          color: '#0EA5E9',
        }));
    }
    if (chartTab === 'massifs') {
      const m = new Map<string, { sarf: number; limit: number }>();
      for (const f of data.farmers) {
        const key = f.massif.replace(' massivi', '');
        const prev = m.get(key) ?? { sarf: 0, limit: 0 };
        prev.sarf += Math.round(liveSeasonM3(f, nowMs));
        prev.limit += Math.round(f.seasonalLimitM3 || 0);
        m.set(key, prev);
      }
      return Array.from(m.entries()).map(([name, v]) => ({
        name,
        sarf: v.sarf,
        limit: v.limit,
        color: '#0EA5E9',
      }));
    }
    const cMap = new Map<string, { name: string; sarf: number; color: string }>();
    for (const f of data.farmers) {
      const plots = normalizeFarmerPlots(f);
      const totalHa = Math.max(0.1, f.areaHa || plots.reduce((s, p) => s + p.areaHa, 0));
      plots.forEach((p, idx) => {
        const label = shortCropLabel(p.cropType);
        const prev = cMap.get(label) ?? {
          name: label,
          sarf: 0,
          color: p.color || getCropColor(p.cropType, idx),
        };
        prev.sarf = Math.round(prev.sarf + liveSeasonM3(f, nowMs) * (p.areaHa / totalHa));
        cMap.set(label, prev);
      });
    }
    return Array.from(cMap.values()).sort((a, b) => b.sarf - a.sarf);
  }, [chartTab, data.farmers, nowMs]);

  const proofByAction = useMemo(
    () => new Map<string, PhotoProof>(data.photoProofs.map((p) => [p.actionId, p])),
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
  }, [data.settings, data.waterActions, drawerFarmer, drawerFarmerActions, proofByAction]);

  const operatorNameByUid = useMemo(() => {
    const m = new Map<string, string>();
    for (const o of data.operators) m.set(o.uid, o.displayName);
    return m;
  }, [data.operators]);

  const isEmpty = data.farmers.length === 0 && !data.loading;
  const urgentCount = expiredFarms.length + overLimitFarms.length + activeIncidents.length;

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      {/* Empty state bootstrap */}
      {isAdmin && isEmpty && (
        <div className="p-4 rounded-xl bg-[#111827] border border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-slate-300">
            Hali fermer yo‘q. Haqiqiy fermerlarni qo‘shing yoki sinab ko‘rish uchun namuna yuklang.
            {seedError && <span className="block text-rose-400">{seedError}</span>}
          </span>
          <span className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigateSection?.('farmers')}
            className="h-9 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs"
          >
            Fermer qo‘shish
          </button>
          <button
            type="button"
            onClick={() => void handleSeed()}
            disabled={seeding}
            className="h-9 px-4 rounded-lg bg-[#0B1120] border border-[#1E293B] hover:border-sky-500/50 disabled:opacity-60 text-slate-200 font-medium text-xs inline-flex items-center gap-1.5"
          >
            <Database className="w-4 h-4" />
            {seeding ? 'Yuklanmoqda...' : 'Namuna yuklash'}
          </button>
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-lg sm:text-xl font-bold text-slate-50">Paxtachi tumani: bugungi suv holati</h2>
        <span className="text-xs sm:text-sm text-slate-400 tabular-nums">{formatUzTimestamp(new Date(nowMs))}</span>
      </div>

      {/* Single calm Urgent Alert strip (only when something genuinely needs attention) */}
      {urgentCount > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 rounded-xl bg-rose-500/[0.07] border border-rose-500/25 text-sm">
          <span className="inline-flex items-center gap-1.5 font-semibold text-rose-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            E’tibor talab:
          </span>

          {expiredFarms.map((f) => (
            <button
              key={`exp_${f.id}`}
              type="button"
              onClick={() => openFarmerDrawer(f.id)}
              className="text-rose-100 hover:text-white underline decoration-rose-400/50 underline-offset-4 text-xs sm:text-sm"
            >
              {f.contourNumber} muddati o‘tdi
            </button>
          ))}

          {overLimitFarms.map((f) => (
            <button
              key={`ovr_${f.id}`}
              type="button"
              onClick={() => openFarmerDrawer(f.id)}
              className="text-amber-200 hover:text-white underline decoration-amber-400/50 underline-offset-4 text-xs sm:text-sm"
            >
              {f.contourNumber} limitdan oshdi
            </button>
          ))}

          {activeIncidents.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigateSection?.('incidents')}
              className="text-rose-200 hover:text-white font-medium inline-flex items-center gap-1 ml-auto text-xs sm:text-sm"
            >
              {activeIncidents.length} ta avariya
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* The four questions a dispatcher asks first */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => onNavigateSection?.('fields')}
          className="text-left bg-[#111827] border border-[#1E293B] hover:border-sky-500/50 rounded-2xl p-4 sm:p-5 transition-colors"
        >
          <span className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-400 inline-flex items-center justify-center shrink-0">
              <Droplets className="w-5 h-5" />
            </span>
            <span className="text-xs sm:text-sm text-slate-300 leading-tight">Mavsumda berilgan suv</span>
          </span>
          <span className="block mt-3 text-2xl sm:text-3xl font-bold tabular-nums text-slate-50">
            {formatM3(totalUsedM3)} <span className="text-sm font-medium text-slate-400">m³</span>
          </span>
          <span className="block mt-1 text-xs text-slate-400">Limitning {totalUtilizationPct}% i · {formatM3(totalLimitM3)} m³</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigateSection?.('farmers')}
          className="text-left bg-[#111827] border border-[#1E293B] hover:border-sky-500/50 rounded-2xl p-4 sm:p-5 transition-colors"
        >
          <span className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-400 inline-flex items-center justify-center shrink-0">
              <Waves className="w-5 h-5" />
            </span>
            <span className="text-xs sm:text-sm text-slate-300 leading-tight">Hozir suv ochiq</span>
          </span>
          <span className="block mt-3 text-2xl sm:text-3xl font-bold tabular-nums text-slate-50">
            {openFarms.length} <span className="text-sm font-medium text-slate-400">ta dala</span>
          </span>
          <span className="block mt-1 text-xs text-slate-400">{openAreaHa.toFixed(1)} ga · {formatM3(totalFlowLps)} l/s</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigateSection?.('fields')}
          className="text-left bg-[#111827] border border-[#1E293B] hover:border-sky-500/50 rounded-2xl p-4 sm:p-5 transition-colors"
        >
          <span className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-400 inline-flex items-center justify-center shrink-0">
              <CalendarX2 className="w-5 h-5" />
            </span>
            <span className="text-xs sm:text-sm text-slate-300 leading-tight">7 kunda sug‘ormagan</span>
          </span>
          <span className="block mt-3 text-2xl sm:text-3xl font-bold tabular-nums text-slate-50">
            {dryWeek.length} <span className="text-sm font-medium text-slate-400">ta fermer</span>
          </span>
          <span className="block mt-1 text-xs text-slate-400">{dryWeek.length > 0 ? dryWeek.slice(0, 3).map((x) => x.farmer.contourNumber).join(', ') : 'Hamma sug‘organ'}</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigateSection?.('tablets')}
          className="text-left bg-[#111827] border border-[#1E293B] hover:border-sky-500/50 rounded-2xl p-4 sm:p-5 transition-colors"
        >
          <span className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-400 inline-flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </span>
            <span className="text-xs sm:text-sm text-slate-300 leading-tight">Xodimlar aloqada</span>
          </span>
          <span className="block mt-3 text-2xl sm:text-3xl font-bold tabular-nums text-slate-50">
            {onlineTablets} <span className="text-sm font-medium text-slate-400">/ {data.operators.length}</span>
          </span>
          <span className="block mt-1 text-xs text-slate-400">Planshetdan kirgan xodimlar</span>
        </button>
      </div>

      {/* What happened in the fields today */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-8">
          <ActivityCard
            data={data}
            globalSearch={globalSearch}
            todayM3={todayM3}
            onSelect={setSelectedActionId}
          />
        </div>

        <div className="xl:col-span-4 bg-[#111827] border border-[#1E293B] rounded-xl p-4 flex flex-col">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#1E293B]">
            <h2 className="text-sm font-semibold text-slate-100 inline-flex items-center gap-1.5">
              <CalendarDays className="w-4 h-4 text-sky-400" />
              Yaqin navbatlar
            </h2>
            {onNavigateSection && (
              <button
                type="button"
                onClick={() => onNavigateSection('schedule')}
                className="text-xs text-sky-400 hover:text-sky-300 font-medium"
              >
                Barchasi
              </button>
            )}
          </div>

          <div className="flex-1 divide-y divide-[#1E293B] overflow-y-auto">
            {upcomingSchedules.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">
                Rejalashtirilgan navbatlar yo‘q.
              </div>
            ) : (
              upcomingSchedules.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => openFarmerDrawer(s.farmerId)}
                  className="w-full py-3 text-left hover:bg-[#172033]/50 -mx-1 px-1 rounded-lg transition-colors space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-100 truncate">
                      {s.farmerName}
                    </span>
                    <span
                      className={`text-xs font-medium shrink-0 ${
                        s.status === 'active' ? 'text-emerald-400' : 'text-sky-400'
                      }`}
                    >
                      {s.status === 'active' ? 'Jarayonda' : 'Rejada'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                    <span className="font-mono tabular-nums truncate">
                      {s.contourNumber} · {s.date === todayIso ? 'Bugun' : s.date.split('-').reverse().join('.')} {s.startTime}
                    </span>
                    <span className="font-mono tabular-nums text-slate-300 shrink-0">
                      {formatM3(s.plannedM3)} m³
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Map + who received how much */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-8 bg-[#111827] border border-[#1E293B] rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100">Dalalar xaritasi</h2>
            <div className="flex flex-wrap items-center gap-1 p-0.5 rounded-lg bg-[#0B1120] border border-[#1E293B]">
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
                    <span>{chip.label}</span>
                    <span className="font-mono tabular-nums opacity-80">{chip.count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <PaxtachiFieldsMap
            farmers={mapFarmers}
            selectedFarmerId={drawerFarmerId}
            onSelectFarmer={openFarmerDrawer}
            onAssignContour={
              onNavigateSection ? () => onNavigateSection('farmers') : undefined
            }
            heightClass="h-[380px] sm:h-[440px]"
            isOnline={isOnline}
            title="Paxtachi tumani dalalari"
          />
        </div>

        <div className="xl:col-span-4 bg-[#111827] border border-[#1E293B] rounded-xl p-4 flex flex-col">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#1E293B]">
            <h2 className="text-sm font-semibold text-slate-100">Kim qancha suv oldi</h2>
            <button
              type="button"
              onClick={() => onNavigateSection?.('fields')}
              className="text-xs text-sky-400 hover:text-sky-300 font-medium inline-flex items-center gap-1"
            >
              To‘liq hisob
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-[#1E293B]">
            {topFarmers.map(({ farmer: f, count, seasonM3, lastMs }) => {
              const pct = f.seasonalLimitM3 > 0 ? Math.round((seasonM3 / f.seasonalLimitM3) * 100) : 0;
              const days = lastMs === null ? null : Math.floor((nowMs - lastMs) / 86_400_000);
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => openFarmerDrawer(f.id)}
                  className="w-full py-3 text-left space-y-1.5 hover:bg-[#172033]/50 rounded-lg transition-colors"
                >
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-100 truncate">{f.name}</span>
                    <span className="text-sm font-bold tabular-nums text-slate-100 whitespace-nowrap">
                      {formatM3(seasonM3)} m³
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
                      {count} marta ·{' '}
                      {f.status === 'open'
                        ? 'hozir ochiq'
                        : days === null
                          ? 'sug‘orish qaydi yo‘q'
                          : days <= 0
                            ? 'bugun sug‘ordi'
                            : `${days} kun oldin`}
                    </span>
                    <span className={pct > 100 ? 'text-rose-400 font-semibold' : ''}>limitning {pct}% i</span>
                  </span>
                </button>
              );
            })}
            {topFarmers.length === 0 && (
              <div className="py-10 text-center text-sm text-slate-500">Fermerlar hali qo‘shilmagan.</div>
            )}
          </div>
        </div>
      </div>

      {/* Executive Water Distribution Flow Strip */}
      <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs sm:text-sm">
            <span className="font-semibold text-slate-100">Suv hududlarga qanday taqsimlandi</span>
            <span className="text-slate-400">
              Manbadan:{' '}
              <strong className="font-mono text-sky-400">{formatM3(waterFlowSummary.sourceLps)} l/s</strong>
            </span>
            <span className="text-slate-400">
              Dalalarga yetgan:{' '}
              <strong className="font-mono text-emerald-400">{formatM3(totalUsedM3)} m³</strong>
            </span>
          </div>
        </div>

        <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden flex">
          {waterFlowSummary.shares.map((s) => (
            <div
              key={s.name}
              style={{ width: `${Math.max(s.pct, s.m3 > 0 ? 2 : 0)}%`, backgroundColor: s.color }}
              title={`${s.name}: ${formatM3(s.m3)} m³ (${s.pct}%)`}
            />
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
          {waterFlowSummary.shares.map((s) => (
            <span key={s.name} className="inline-flex items-center gap-1.5 text-slate-300">
              <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: s.color }} />
              <span>{s.name}</span>
              <span className="font-mono tabular-nums text-slate-400">
                {formatM3(s.m3)} m³ ({s.pct}%)
              </span>
            </span>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-6 bg-[#111827] border border-[#1E293B] rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100">Mavsumiy sarf va limit (m³)</h2>
            <div className="inline-flex rounded-lg border border-[#1E293B] bg-[#0B1120] p-0.5">
              {(
                [
                  { id: 'farmers', label: 'Fermerlar' },
                  { id: 'massifs', label: 'Hududlar' },
                  { id: 'crops', label: 'Ekinlar' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setChartTab(t.id)}
                  className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors ${
                    chartTab === t.id
                      ? 'bg-sky-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="h-60 w-full">
            {chartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-slate-500">
                Ma’lumot yo‘q
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} barGap={4}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94A3B8" strokeOpacity={0.25} vertical={false} />
                  <XAxis dataKey="name" stroke="#94A3B8" fontSize={11} tickLine={false} />
                  <YAxis stroke="#94A3B8" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip
                    cursor={{ fill: 'rgba(148,163,184,0.06)' }}
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      borderColor: '#1E293B',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    itemStyle={{ color: '#F1F5F9' }}
                    labelStyle={{ color: '#F1F5F9' }}
                  />
                  {chartTab !== 'crops' && (
                    <Bar
                      isAnimationActive={false}
                      dataKey="limit"
                      name="Limit (m³)"
                      fill="#94A3B8"
                      fillOpacity={0.5}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={26}
                    />
                  )}
                  <Bar
                    isAnimationActive={false}
                    dataKey="sarf"
                    name="Sarf (m³)"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={chartTab === 'crops' ? 38 : 26}
                  >
                    {chartData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
        <div className="xl:col-span-6">
          <UsageCompareCard schedules={data.schedules ?? []} />
        </div>
      </div>

      {/* In-place Farmer Quick-View Drawer */}
      {drawerFarmer && (() => {
        const plots = normalizeFarmerPlots(drawerFarmer);
        const pct =
          drawerFarmer.seasonalLimitM3 > 0
            ? Math.min(100, Math.round((liveSeasonM3(drawerFarmer, nowMs) / drawerFarmer.seasonalLimitM3) * 100))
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
          'Biriktirilmagan';

        return (
          <div className="fixed inset-0 z-50 flex justify-end">
            <div
              className="fixed inset-0 bg-black/65"
              onClick={() => setDrawerFarmerId('')}
            />
            <div className="relative w-full max-w-md bg-[#0F172A] border-l border-[#1E293B] h-full flex flex-col">
              <div className="px-5 py-4 border-b border-[#1E293B] flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <h3 className="text-base font-semibold text-white truncate">
                    {drawerFarmer.name}
                  </h3>
                  <div className="text-xs text-slate-400">
                    {drawerFarmer.contourNumber} · {drawerFarmer.areaHa} ga ·{' '}
                    <span className={isExpired ? 'text-rose-400 font-medium' : `${st.textCls} font-medium`}>
                      {isExpired ? 'Muddati o‘tdi' : st.label}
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
                      {isExpired ? 'Muddati o‘tgan' : `Qoldi: ${formatDuration(remSec ?? 0)}`}
                    </span>
                    <span className="font-mono tabular-nums">
                      {formatUzTimestamp(new Date(drawerFarmer.plannedEndMs))}
                    </span>
                  </div>
                ) : null}

                <div className="p-4 rounded-xl bg-[#111827] border border-[#1E293B] space-y-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-2xl font-semibold font-mono tabular-nums text-white">
                      {formatM3(liveSeasonM3(drawerFarmer, nowMs))}{' '}
                      <span className="text-sm font-normal text-sky-400">m³</span>
                    </span>
                    <span className="text-xs font-mono tabular-nums text-slate-400">
                      {formatM3(drawerFarmer.seasonalLimitM3)} m³ ({pct}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        pct >= 100 ? 'bg-rose-500' : pct >= 85 ? 'bg-amber-400' : 'bg-sky-400'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="text-xs text-slate-400 flex flex-wrap gap-x-3 gap-y-1 pt-1">
                    <span>Oqim: <strong className="text-sky-300 font-mono">{drawerFarmer.status === 'open' ? drawerFarmer.flowRateLps : 0} l/s</strong></span>
                    <span>·</span>
                    <span>{drawerFarmer.massif}</span>
                    <span>·</span>
                    <span>{opName}</span>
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
                      <span>{shortCropLabel(p.cropType)}</span>
                      <span className="font-mono text-slate-400">{p.areaHa} ga</span>
                    </span>
                  ))}
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-400">
                    {drawerPhotoPoints.length > 0
                      ? 'Dala xaritasi va oxirgi sug‘orishda rasm olingan joylar'
                      : 'Dala xaritasi'}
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
                  <div className="text-xs font-semibold text-slate-400">Oxirgi harakatlar</div>
                  {drawerFarmerActions.length === 0 ? (
                    <div className="text-xs text-slate-500 py-2">
                      Bu dala bo‘yicha harakatlar hali yo‘q.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#1E293B] rounded-xl bg-[#111827] border border-[#1E293B] px-3.5">
                      {drawerFarmerActions.map((act) => {
                        const proof = proofByAction.get(act.id);
                        return (
                          <button
                            key={act.id}
                            type="button"
                            onClick={() => setSelectedActionId(act.id)}
                            className="w-full py-2.5 flex items-center gap-3 text-left text-xs hover:bg-[#172033]/50"
                          >
                            <span className="flex-1 min-w-0">
                              <span className="block text-slate-200 font-medium">
                                {ACTION_LOOK[act.actionType].label} ·{' '}
                                <span className="text-slate-400 font-normal">{act.reason}</span>
                              </span>
                              <span className="block text-[11px] text-slate-400 mt-0.5 tabular-nums">
                                {formatUzTimestamp(new Date(act.createdAt))} · {act.operatorName}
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

              <div className="p-4 border-t border-[#1E293B] flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPassportFarmerId(drawerFarmer.id)}
                  className="h-10 px-3.5 rounded-lg bg-[#111827] hover:bg-[#172033] border border-[#1E293B] text-slate-100 font-medium text-xs inline-flex items-center justify-center gap-1.5 shrink-0"
                >
                  <FileText className="w-4 h-4 text-sky-400" />
                  Pasport (PDF)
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
                    Fermerlar bo‘limida ochish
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
