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
import { CalendarX2, ChevronDown, Droplets, FileSpreadsheet, FileText, Gauge, Repeat } from 'lucide-react';
import {
  formatCropSplitSummary,
  normalizeFarmerPlots,
  PAXTACHI_MASSIFS,
  shortCropLabel,
} from '../lib/crops';
import { haText } from '../lib/fieldText';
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
import { t, tData, tName, type TextKey } from '../lib/i18n';
import { FarmerPassportModal } from './FarmerPassportModal';
import { Badge, BTN_PRIMARY, CARD, Meter, Pager, SectionHead, Segments, SELECT, StatCard, TH } from './ui';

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
  categoryLabel: TextKey;
}

const PAGE = 20;

const PERIODS: { id: IrrigationPeriod; label: TextKey }[] = [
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
  const [page, setPage] = useState(0);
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
      const categoryLabel: TextKey =
        category === 'never'
          ? 'Sug‘ormagan'
          : category === 'heavy'
            ? limitPct > 100
              ? 'Limitdan oshgan'
              : 'Limitga yaqin'
            : farmer.seasonalLimitM3 > 0
              ? 'Me’yorda'
              : 'Limit kiritilmagan';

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
  const pageNow = Math.min(page, Math.max(0, Math.ceil(filteredRows.length / PAGE) - 1));

  const chartData = useMemo(
    () =>
      [...filteredRows]
        .sort((a, b) => b.volumeM3 - a.volumeM3)
        .slice(0, 8)
        .map((r) => ({
          name: r.farmer.contourNumber,
          farmer: tName(r.farmer.name),
          sarf: Math.round(r.volumeM3),
          limit: Math.round(r.farmer.seasonalLimitM3 || 0),
          color:
            r.category === 'heavy'
              ? 'var(--color-rose-500)'
              : r.category === 'never'
                ? 'var(--color-slate-500)'
                : 'var(--series-1)',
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
    <div className="max-w-[1840px] mx-auto space-y-5">
      <SectionHead
        title={t('Sug‘orish hisobi')}
        note={t('Qaysi fermer qancha suv oldi va necha marta sug‘ordi. Tafsilot uchun qatorni bosing')}
      >
        <Segments value={period} onChange={setPeriod} items={PERIODS.map((p) => ({ id: p.id, label: t(p.label) }))} />
        <button type="button" onClick={handleExport} className={BTN_PRIMARY}>
          <FileSpreadsheet className="w-4 h-4" />
          Excel
        </button>
      </SectionHead>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          title={t('Davrda berilgan suv')}
          value={`≈${formatM3(totalDistrictM3)}`}
          unit={t('m³')}
          note={t('Jami {n} ta dala', { n: counts.all })}
          icon={Droplets}
          tone="sky"
        />
        <StatCard
          title={t('Sug‘ormagan fermerlar')}
          value={String(counts.never)}
          unit={t('ta fermer')}
          note={t('Tanlangan davrda')}
          icon={CalendarX2}
          tone={counts.never > 0 ? 'amber' : 'emerald'}
        />
        <StatCard
          title={t('Limitga yaqin yoki oshgan')}
          value={String(counts.heavy)}
          unit={t('ta fermer')}
          note={t('Mavsumiy limitning 90% va undan ko‘pi')}
          icon={Gauge}
          tone={counts.heavy > 0 ? 'rose' : 'emerald'}
        />
        <StatCard
          title={t('O‘rtacha sug‘orish')}
          value={String(avgIrrigations)}
          unit={t('marta')}
          note={t('Hozir ochiq dalalar: {n}', { n: counts.open })}
          icon={Repeat}
          tone="sky"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segments
          value={filter}
          onChange={setFilter}
          items={[
            { id: 'all', label: t('Barchasi'), count: counts.all },
            { id: 'never', label: t('Sug‘ormagan'), count: counts.never },
            { id: 'heavy', label: t('Limitga yaqin'), count: counts.heavy },
            { id: 'normal', label: t('Me’yorda'), count: counts.normal },
            { id: 'open', label: t('Ochiq'), count: counts.open },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label={t('Hudud')} value={massif} onChange={(e) => setMassif(e.target.value)} className={SELECT}>
            <option value="all">{t('Barcha massivlar')}</option>
            {PAXTACHI_MASSIFS.map((m) => (
              <option key={m} value={m}>
                {tData(m)}
              </option>
            ))}
          </select>
          <select aria-label={t('Ekin')} value={cropFilter} onChange={(e) => setCropFilter(e.target.value)} className={SELECT}>
            <option value="all">{t('Barcha ekinlar')}</option>
            {cropOptions.map((c) => (
              <option key={c} value={c}>
                {tData(c)}
              </option>
            ))}
          </select>
          <select aria-label={t('Tartib')} value={sortBy} onChange={(e) => setSortBy(e.target.value as FieldSort)} className={SELECT}>
            <option value="used">{t('Sarf bo‘yicha')}</option>
            <option value="m3ha">{t('Bir gektarga sarf')}</option>
            <option value="count">{t('Necha marta sug‘ordi')}</option>
            <option value="pct">{t('Limit foizi')}</option>
            <option value="last">{t('Oxirgi sug‘orish')}</option>
          </select>
        </div>
      </div>

      {/* Top Water Consumers Chart */}
      {chartData.some((d) => d.sarf > 0) && (
        <div className={`${CARD} p-4 space-y-3`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100">
              {t('Eng ko‘p suv olgan dalalar')}, {t('m³')}
            </h3>
            <div className="flex items-center gap-4 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-sky-500" />
                {t('Me’yorda')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />
                {t('Limitga yaqin yoki oshgan')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-slate-500/45" />
                {t('Mavsumiy limit')}
              </span>
            </div>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} barGap={2} maxBarSize={24}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" vertical={false} />
                <XAxis dataKey="name" stroke="#94A3B8" fontSize={12} />
                <YAxis stroke="#94A3B8" fontSize={12} />
                <Tooltip
                  cursor={{ fill: 'var(--color-line)', fillOpacity: 0.4 }}
                  labelFormatter={(label, items) => `${String(label)} · ${items[0]?.payload?.farmer ?? ''}`}
                  formatter={(v) => `${formatM3(Number(v))} ${t('m³')}`}
                  itemStyle={{ color: 'var(--color-ink)' }}
                  contentStyle={{
                    backgroundColor: 'var(--color-panel)',
                    borderColor: 'var(--color-line)',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: 'var(--color-ink)',
                  }}
                />
                <Bar isAnimationActive={false} dataKey="sarf" name={t('Sarflangan')} radius={[4, 4, 0, 0]}>
                  {chartData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Bar>
                <Bar isAnimationActive={false} dataKey="limit" name={t('Mavsumiy limit')} fill="var(--color-slate-500)" fillOpacity={0.45} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Fields & Farmers Accountability Table */}
      <div className={`${CARD} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-slate-400 border-b border-line text-left">
                <th className={TH}>{t('Fermer')}</th>
                <th className={TH}>{t('Hudud va ekin')}</th>
                <th className={`${TH} text-right`}>{t('Necha marta')}</th>
                <th className={`${TH} text-right`}>{t('Sarflangan')}</th>
                <th className={`${TH} text-right`}>{t('m³/ga')}</th>
                <th className={TH}>{t('Mavsumiy limit')}</th>
                <th className={TH}>{t('Oxirgi sug‘orish')}</th>
                <th className={TH} />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filteredRows.slice(pageNow * PAGE, (pageNow + 1) * PAGE).map((row) => (
                <Fragment key={row.farmer.id}>
                <tr
                  onClick={() => setExpandedId(expandedId === row.farmer.id ? '' : row.farmer.id)}
                  className="hover:bg-elevated/50 transition-colors cursor-pointer"
                >
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      aria-expanded={expandedId === row.farmer.id}
                      className="font-medium text-slate-100 inline-flex items-center gap-1"
                    >
                      {tName(row.farmer.name)}
                      <ChevronDown
                        className={`w-3.5 h-3.5 text-slate-500 ${expandedId === row.farmer.id ? 'rotate-180' : ''}`}
                      />
                    </button>
                    <div className="text-xs text-slate-400">
                      {row.farmer.contourNumber} · {haText(row.farmer.areaHa)}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-xs">
                    <div className="text-slate-200">{tData(row.farmer.massif)}</div>
                    <div className="text-slate-400 truncate max-w-[180px]">{normalizeFarmerPlots(row.farmer).map((p) => tData(shortCropLabel(p.cropType))).join(', ')}</div>
                  </td>
                  <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                    <span
                      className={`text-sm font-semibold ${
                        row.waterCount === 0
                          ? 'text-amber-400'
                          : row.waterCount >= 4
                            ? 'text-sky-400'
                            : 'text-slate-100'
                      }`}
                    >
                      {row.waterCount}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                    <div className="text-slate-100 font-medium">{formatM3(row.volumeM3)} {t('m³')}</div>
                    <div className="text-[11px] text-slate-500">{t('Ulushi {n}%', { n: row.sharePct })}</div>
                  </td>
                  <td className="py-3 px-4 text-right tabular-nums text-xs text-slate-300 whitespace-nowrap">
                    {row.farmer.areaHa > 0 ? formatM3(row.m3PerHa) : '—'}
                  </td>
                  <td className="py-3 px-4 min-w-[130px]">
                    <div className="flex items-center justify-between gap-2 text-xs tabular-nums mb-1.5">
                      <Badge tone={row.category === 'heavy' ? 'rose' : row.category === 'never' ? 'amber' : 'emerald'}>
                        {t(row.categoryLabel)}
                      </Badge>
                      <span className="text-slate-300">{row.farmer.seasonalLimitM3 > 0 ? `${row.limitPct}%` : '—'}</span>
                    </div>
                    <Meter pct={row.limitPct} tone={row.category === 'heavy' ? 'rose' : 'sky'} />
                  </td>
                  <td className="py-3 px-4 text-xs whitespace-nowrap">
                    <div className="text-slate-200">{tData(row.lastDateLabel)}</div>
                    {row.daysSinceLast !== null && (
                      <div className="text-[11px] text-slate-500">
                        {row.daysSinceLast === 0 ? t('Bugun') : t('{n} kun oldin', { n: row.daysSinceLast })}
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
                  <tr className="bg-canvas">
                    <td colSpan={8} className="px-4 py-3">
                      {row.irrigations.length === 0 ? (
                        <div className="text-xs text-slate-400">{t('Bu davrda sug‘orish qayd etilmagan.')}</div>
                      ) : (
                        <ul className="space-y-1.5 text-xs text-slate-300">
                          {row.irrigations.map((i, idx) => (
                            <li key={i.startMs} className="flex flex-wrap gap-x-4 gap-y-0.5">
                              <span className="font-semibold text-slate-100">
                                {t('{n}-sug‘orish', { n: row.waterCount - idx })}
                              </span>
                              <span className="font-mono">
                                {formatUzTimestamp(new Date(i.startMs))} →{' '}
                                {i.state === 'done' ? formatUzTimestamp(new Date(i.endMs)) : t(STATE_UZ[i.state])}
                              </span>
                              <span className="text-slate-400">
                                {formatDuration((i.endMs - i.startMs) / 1000)}
                              </span>
                              <span className="font-semibold text-sky-300">
                                {i.volumeM3 === null ? t('Hajmi noma’lum') : `${formatM3(i.volumeM3)} ${t('m³')}`}
                              </span>
                              <span className="text-slate-400">{tName(i.operatorName)}</span>
                              <span className="text-slate-500">{tData(i.reason)}</span>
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
                    {t('Bu tanlov bo‘yicha dala topilmadi.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <Pager page={pageNow} size={PAGE} total={filteredRows.length} onPage={setPage} />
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
