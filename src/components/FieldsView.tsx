import { Fragment, useEffect, useMemo, useState } from 'react';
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
import { ChevronDown, FileSpreadsheet, FileText } from 'lucide-react';
import {
  formatCropSplitSummary,
  normalizeFarmerPlots,
  PAXTACHI_MASSIFS,
  shortCropLabel,
} from '../lib/crops';
import { exportFieldsReportXlsx } from '../lib/excelExport';
import { formatDuration, formatM3, formatUzTimestamp } from '../lib/geo';
import {
  isNotIrrigated,
  summarizeIrrigation,
  type FarmerIrrigation,
  type IrrigationPeriod,
} from '../lib/irrigation';
import type { Farmer } from '../types';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { FarmerPassportModal } from './FarmerPassportModal';

const STATE_UZ = { running: 'Hozir ochiq', paused: 'Pauzada', done: 'Tugagan' } as const;

interface FieldsViewProps {
  data: WorkspaceData;
  globalSearch: string;
}

type FieldFilter = 'all' | 'never' | 'heavy' | 'normal' | 'open';
type FieldSort = 'used' | 'm3ha' | 'count' | 'pct' | 'last';
type FieldCategory = 'never' | 'heavy' | 'normal';

interface FieldRow {
  farmer: Farmer;
  irrigations: FarmerIrrigation['irrigations'];
  volumeM3: number;
  seasonM3: number;
  crops: string;
  waterCount: number;
  m3PerHa: number;
  limitPct: number;
  sharePct: number;
  lastAtMs: number;
  lastDateLabel: string;
  daysSinceLast: number | null;
  category: FieldCategory;
  categoryLabel: string;
}

const PERIODS: { id: IrrigationPeriod; label: string }[] = [
  { id: 'today', label: 'Bugun' },
  { id: '7d', label: '7 kun' },
  { id: '30d', label: '30 kun' },
  { id: 'season', label: 'Mavsum' },
];

export function FieldsView({ data, globalSearch }: FieldsViewProps) {
  const [period, setPeriod] = useState<IrrigationPeriod>('season');
  const [expandedId, setExpandedId] = useState('');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const [filter, setFilter] = useState<FieldFilter>('all');
  const [massif, setMassif] = useState<string>('all');
  const [cropFilter, setCropFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<FieldSort>('used');
  const [passportFarmerId, setPassportFarmerId] = useState<string>('');

  const summary = useMemo(
    () => summarizeIrrigation(data.farmers, data.waterActions, period, Math.max(now, Date.now())),
    [data.farmers, data.waterActions, period, now]
  );
  const totalDistrictM3 = summary.reduce((s, r) => s + r.volumeM3, 0);

  const cropOptions = useMemo(() => {
    const set = new Set<string>();
    for (const f of data.farmers) {
      for (const p of normalizeFarmerPlots(f)) {
        set.add(shortCropLabel(p.cropType));
      }
    }
    return Array.from(set).sort();
  }, [data.farmers]);

  const allRows: FieldRow[] = useMemo(() => {
    return summary.map((entry) => {
      const { farmer, irrigations, volumeM3, seasonM3, count: waterCount } = entry;
      const lastAtMs = entry.lastMs ?? 0;
      const lastDateLabel =
        lastAtMs > 0 ? formatUzTimestamp(new Date(lastAtMs)) : seasonM3 > 0 ? 'Qayd yo‘q' : 'Sug‘orilmagan';
      const daysSinceLast = lastAtMs > 0 ? Math.max(0, Math.floor((now - lastAtMs) / 86400000)) : null;

      const area = Math.max(0.1, farmer.areaHa || 0.1);
      const m3PerHa = Math.round(volumeM3 / area);
      const limitPct =
        farmer.seasonalLimitM3 > 0
          ? Math.round((seasonM3 / farmer.seasonalLimitM3) * 100)
          : 0;
      const sharePct =
        totalDistrictM3 > 0
          ? Math.round((volumeM3 / totalDistrictM3) * 1000) / 10
          : 0;

      const isNever = isNotIrrigated(entry);
      const isHeavy = farmer.status === 'over_limit' || limitPct >= 90;
      const category: FieldCategory = isNever ? 'never' : isHeavy ? 'heavy' : 'normal';
      const categoryLabel =
        category === 'never'
          ? 'Sug‘ormagan'
          : category === 'heavy'
            ? limitPct > 100
              ? 'Limitdan oshgan'
              : 'Limitga yaqin'
            : 'Me’yorida';

      return {
        farmer,
        irrigations,
        volumeM3,
        seasonM3,
        crops: formatCropSplitSummary(farmer),
        waterCount,
        m3PerHa,
        limitPct,
        sharePct,
        lastAtMs,
        lastDateLabel,
        daysSinceLast,
        category,
        categoryLabel,
      };
    });
  }, [summary, totalDistrictM3, now]);

  const counts = useMemo(
    () => ({
      all: allRows.length,
      never: allRows.filter((r) => r.category === 'never').length,
      heavy: allRows.filter((r) => r.category === 'heavy').length,
      normal: allRows.filter((r) => r.category === 'normal').length,
      open: allRows.filter((r) => r.farmer.status === 'open').length,
    }),
    [allRows]
  );

  const avgIrrigations = useMemo(() => {
    if (allRows.length === 0) return 0;
    const sum = allRows.reduce((s, r) => s + r.waterCount, 0);
    return Math.round((sum / allRows.length) * 10) / 10;
  }, [allRows]);

  const filteredRows = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    const list = allRows.filter((r) => {
      if (filter === 'never' && r.category !== 'never') return false;
      if (filter === 'heavy' && r.category !== 'heavy') return false;
      if (filter === 'normal' && r.category !== 'normal') return false;
      if (filter === 'open' && r.farmer.status !== 'open') return false;
      if (massif !== 'all' && r.farmer.massif !== massif) return false;
      if (cropFilter !== 'all') {
        const hasCrop = normalizeFarmerPlots(r.farmer).some(
          (p) => shortCropLabel(p.cropType) === cropFilter
        );
        if (!hasCrop) return false;
      }
      if (!q) return true;
      return (
        r.farmer.name.toLowerCase().includes(q) ||
        r.farmer.farmName.toLowerCase().includes(q) ||
        r.farmer.contourNumber.toLowerCase().includes(q) ||
        r.farmer.massif.toLowerCase().includes(q) ||
        r.crops.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'm3ha') return b.m3PerHa - a.m3PerHa;
      if (sortBy === 'count') return b.waterCount - a.waterCount;
      if (sortBy === 'pct') return b.limitPct - a.limitPct;
      if (sortBy === 'last') return b.lastAtMs - a.lastAtMs;
      return b.volumeM3 - a.volumeM3;
    });
  }, [allRows, filter, massif, cropFilter, sortBy, globalSearch]);

  const chartData = useMemo(
    () =>
      [...filteredRows]
        .sort((a, b) => b.volumeM3 - a.volumeM3)
        .slice(0, 8)
        .map((r) => ({
          name: r.farmer.contourNumber,
          sarf: Math.round(r.volumeM3),
          limit: Math.round(r.farmer.seasonalLimitM3 || 0),
          color:
            r.category === 'heavy'
              ? '#F43F5E'
              : r.category === 'never'
                ? '#64748B'
                : '#0EA5E9',
        })),
    [filteredRows]
  );

  const handleExport = () => {
    exportFieldsReportXlsx(
      filteredRows.map((r) => ({
        contourNumber: r.farmer.contourNumber,
        farmerName: r.farmer.name,
        farmName: r.farmer.farmName,
        massif: r.farmer.massif,
        areaHa: r.farmer.areaHa,
        crops: r.crops,
        waterCount: r.waterCount,
        volumeM3: r.volumeM3,
        usedM3: r.seasonM3,
        m3PerHa: r.m3PerHa,
        limitM3: r.farmer.seasonalLimitM3,
        limitPct: r.limitPct,
        sharePct: r.sharePct,
        categoryLabel: r.categoryLabel,
        lastDateLabel: r.lastDateLabel,
      })),
      filteredRows.flatMap((r) =>
        r.irrigations.map((i) => ({
          farmerName: r.farmer.name,
          contourNumber: r.farmer.contourNumber,
          startLabel: formatUzTimestamp(new Date(i.startMs)),
          endLabel: i.state === 'done' ? formatUzTimestamp(new Date(i.endMs)) : STATE_UZ[i.state],
          volumeM3: i.volumeM3,
          operatorName: i.operatorName,
          reason: i.reason,
        }))
      ),
      PERIODS.find((p) => p.id === period)?.label ?? ''
    );
  };

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-100">Sug‘orish hisobi</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Qaysi fermer qancha suv oldi, necha marta sug‘ordi va kim sug‘ormadi. Tafsilot uchun qatorni bosing.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExport}
          className="h-9 px-3.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5"
        >
          <FileSpreadsheet className="w-4 h-4" />
          Excel (.xlsx)
        </button>
      </div>

      <div className="inline-flex gap-1 p-0.5 rounded-lg bg-[#111827] border border-[#1E293B]">
        {PERIODS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setPeriod(p.id)}
            className={`h-9 px-4 rounded-md text-xs font-medium ${
              period === p.id ? 'bg-sky-500 text-slate-950 font-semibold' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* 4 Clean KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Jami dalalar</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-100 mt-1">
            {counts.all} <span className="text-sm font-normal text-slate-400">ta</span>
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {formatM3(totalDistrictM3)} m³ jami sarf
          </div>
        </div>

        <button
          type="button"
          onClick={() => setFilter(filter === 'never' ? 'all' : 'never')}
          className="text-left bg-[#111827] border border-[#1E293B] hover:border-amber-500/40 rounded-xl p-4 transition-colors"
        >
          <div className="text-xs text-slate-400">Sug‘ormagan fermerlar</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-amber-400 mt-1">
            {counts.never} <span className="text-sm font-normal text-slate-400">ta</span>
          </div>
          <div className="text-xs text-slate-500 mt-1">Tanlangan davrda</div>
        </button>

        <button
          type="button"
          onClick={() => setFilter(filter === 'heavy' ? 'all' : 'heavy')}
          className="text-left bg-[#111827] border border-[#1E293B] hover:border-rose-500/40 rounded-xl p-4 transition-colors"
        >
          <div className="text-xs text-slate-400">Limitga yaqin yoki oshgan</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-rose-400 mt-1">
            {counts.heavy} <span className="text-sm font-normal text-slate-400">ta</span>
          </div>
          <div className="text-xs text-slate-500 mt-1">Mavsumiy limitning 90%+</div>
        </button>

        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">O‘rtacha sug‘orish</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-sky-400 mt-1">
            {avgIrrigations} <span className="text-sm font-normal text-slate-400">marta</span>
          </div>
          <div className="text-xs text-slate-500 mt-1">Hozir ochiq: {counts.open} ta</div>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-0.5 rounded-lg bg-[#111827] border border-[#1E293B]">
          {(
            [
              { id: 'all', label: 'Barchasi', count: counts.all },
              { id: 'never', label: 'Sug‘ormagan', count: counts.never },
              { id: 'heavy', label: 'Limitga yaqin', count: counts.heavy },
              { id: 'normal', label: 'Me’yorida', count: counts.normal },
              { id: 'open', label: 'Ochiq', count: counts.open },
            ] as const
          ).map((item) => {
            const active = filter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={`h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                  active
                    ? 'bg-sky-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <span>{item.label}</span>
                <span className="font-mono tabular-nums opacity-80">{item.count}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={massif}
            onChange={(e) => setMassif(e.target.value)}
            className="h-9 px-3 rounded-lg bg-[#111827] border border-[#1E293B] text-xs text-slate-100"
          >
            <option value="all">Barcha massivlar</option>
            {PAXTACHI_MASSIFS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <select
            value={cropFilter}
            onChange={(e) => setCropFilter(e.target.value)}
            className="h-9 px-3 rounded-lg bg-[#111827] border border-[#1E293B] text-xs text-slate-100"
          >
            <option value="all">Barcha ekinlar</option>
            {cropOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as FieldSort)}
            className="h-9 px-3 rounded-lg bg-[#111827] border border-[#1E293B] text-xs text-slate-100"
          >
            <option value="used">Sarf bo‘yicha (m³)</option>
            <option value="m3ha">Gektariga (m³/ga)</option>
            <option value="count">Necha marta sug‘ordi</option>
            <option value="pct">Limit foizi (%)</option>
            <option value="last">Oxirgi sug‘orish</option>
          </select>
        </div>
      </div>

      {/* Top Water Consumers Chart */}
      {chartData.length > 0 && (
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100">
              Davrda olingan suv va mavsumiy limit (m³)
            </h3>
            <div className="flex items-center gap-4 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-sky-500" />
                Me’yorida
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />
                Limitga yaqin (90%+)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-slate-600" />
                Limit
              </span>
            </div>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} barGap={4}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" strokeOpacity={0.35} />
                <XAxis dataKey="name" stroke="#94A3B8" fontSize={12} />
                <YAxis stroke="#94A3B8" fontSize={12} />
                <Tooltip
                  cursor={{ fill: '#334155', fillOpacity: 0.3 }}
                  itemStyle={{ color: '#F1F5F9' }}
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    borderColor: '#334155',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: '#F1F5F9',
                  }}
                />
                <Bar isAnimationActive={false} dataKey="sarf" name="Sarflangan (m³)" radius={[4, 4, 0, 0]}>
                  {chartData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Bar>
                <Bar isAnimationActive={false} dataKey="limit" name="Limit (m³)" fill="#475569" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Fields & Farmers Accountability Table */}
      <div className="bg-[#111827] border border-[#1E293B] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-slate-400 border-b border-[#1E293B] text-left">
                <th className="py-3 px-4 font-medium">Dala / Fermer</th>
                <th className="py-3 px-4 font-medium">Massiv / Ekin</th>
                <th className="py-3 px-4 font-medium text-right">Necha marta</th>
                <th className="py-3 px-4 font-medium text-right">Sarflangan</th>
                <th className="py-3 px-4 font-medium text-right">m³/ga</th>
                <th className="py-3 px-4 font-medium">Limit</th>
                <th className="py-3 px-4 font-medium">Oxirgi suv</th>
                <th className="py-3 px-4 font-medium text-right">Pasport</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E293B]">
              {filteredRows.map((row) => (
                <Fragment key={row.farmer.id}>
                <tr
                  onClick={() => setExpandedId(expandedId === row.farmer.id ? '' : row.farmer.id)}
                  className="hover:bg-[#172033]/50 transition-colors cursor-pointer"
                >
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      aria-expanded={expandedId === row.farmer.id}
                      className="font-medium text-slate-100 inline-flex items-center gap-1"
                    >
                      {row.farmer.name}
                      <ChevronDown
                        className={`w-3.5 h-3.5 text-slate-500 ${expandedId === row.farmer.id ? 'rotate-180' : ''}`}
                      />
                    </button>
                    <div className="text-xs text-slate-400 font-mono">
                      {row.farmer.contourNumber} · {row.farmer.areaHa} ga
                    </div>
                  </td>
                  <td className="py-3 px-4 text-xs">
                    <div className="text-slate-200">{row.farmer.massif.replace(' massivi', '')}</div>
                    <div className="text-slate-400 truncate max-w-[180px]">{row.crops}</div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                    <span
                      className={`text-sm font-semibold ${
                        row.waterCount === 0
                          ? 'text-amber-400'
                          : row.waterCount >= 4
                            ? 'text-sky-400'
                            : 'text-slate-100'
                      }`}
                    >
                      {row.waterCount} marta
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                    <div className="text-slate-100 font-medium">{formatM3(row.volumeM3)} m³</div>
                    <div className="text-[11px] text-slate-500">ulush: {row.sharePct}%</div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-300 whitespace-nowrap">
                    {formatM3(row.m3PerHa)}
                  </td>
                  <td className="py-3 px-4 min-w-[130px]">
                    <div className="flex items-center justify-between text-xs font-mono tabular-nums mb-1">
                      <span
                        className={
                          row.category === 'heavy'
                            ? 'text-rose-400 font-semibold'
                            : row.category === 'never'
                              ? 'text-amber-400 font-medium'
                              : 'text-emerald-400 font-medium'
                        }
                      >
                        {row.categoryLabel}
                      </span>
                      <span className="text-slate-400">{row.limitPct}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          row.category === 'heavy'
                            ? 'bg-rose-500'
                            : row.category === 'never'
                              ? 'bg-amber-400'
                              : 'bg-sky-400'
                        }`}
                        style={{ width: `${Math.min(100, row.limitPct)}%` }}
                      />
                    </div>
                  </td>
                  <td className="py-3 px-4 text-xs whitespace-nowrap">
                    <div className="text-slate-200 font-mono">{row.lastDateLabel}</div>
                    {row.daysSinceLast !== null && (
                      <div className="text-[11px] text-slate-500">
                        {row.daysSinceLast === 0 ? 'Bugun' : `${row.daysSinceLast} kun oldin`}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPassportFarmerId(row.farmer.id);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      PDF
                    </button>
                  </td>
                </tr>
                {expandedId === row.farmer.id && (
                  <tr className="bg-[#0B1120]">
                    <td colSpan={8} className="px-4 py-3">
                      {row.irrigations.length === 0 ? (
                        <div className="text-xs text-slate-400">Bu davrda sug‘orish qayd etilmagan.</div>
                      ) : (
                        <ul className="space-y-1.5 text-xs text-slate-300">
                          {row.irrigations.map((i, idx) => (
                            <li key={i.startMs} className="flex flex-wrap gap-x-4 gap-y-0.5">
                              <span className="font-semibold text-slate-100">
                                {row.waterCount - idx}-sug‘orish
                              </span>
                              <span className="font-mono">
                                {formatUzTimestamp(new Date(i.startMs))} →{' '}
                                {i.state === 'done' ? formatUzTimestamp(new Date(i.endMs)) : STATE_UZ[i.state]}
                              </span>
                              <span className="font-mono text-slate-400">
                                {formatDuration((i.endMs - i.startMs) / 1000)}
                              </span>
                              <span className="font-mono font-semibold text-sky-300">
                                {i.volumeM3 === null ? 'hajmi noma’lum' : `${formatM3(i.volumeM3)} m³`}
                              </span>
                              <span className="text-slate-400">{i.operatorName}</span>
                              <span className="text-slate-500">{i.reason}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                )}
                </Fragment>
              ))}
              {filteredRows.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-xs text-slate-500">
                    Tanlangan filtr bo‘yicha dalalar topilmadi.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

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
