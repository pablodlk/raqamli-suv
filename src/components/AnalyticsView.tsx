import { useMemo, useState } from 'react';
import { BellRing, CalendarX2, Download, Droplets, FileSpreadsheet, Gauge, Printer, Send, Users } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  getCropColor,
  normalizeFarmerPlots,
  PAXTACHI_MASSIFS,
  shortCropLabel,
} from '../lib/crops';
import { recordAuditLog } from '../lib/dataOps';
import { exportFarmersCsvUtf8, exportFullReportXlsx } from '../lib/excelExport';
import { farmNameOf } from '../lib/fieldText';
import { formatM3, formatUzTimestamp } from '../lib/geo';
import { isNotIrrigated, summarizeIrrigation } from '../lib/irrigation';
import { sendTelegramAlert } from '../lib/serverSync';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { t, tData, tName, type TextKey } from '../lib/i18n';
import { useAuth } from './AuthProvider';
import { ForecastPanel } from './ForecastPanel';
import { ReportModal } from './ReportModal';
import { Badge, BTN, BTN_PRIMARY, CARD, Meter, Notice, SectionHead, Segments, SELECT, StatCard, TH } from './ui';

type ReportId = 'today' | '7d' | '30d' | 'season';
const REPORTS: { id: ReportId; name: TextKey; days: number }[] = [
  { id: 'today', name: 'Kunlik operativ hisobot', days: 1 },
  { id: '7d', name: 'Haftalik suv sarfi hisoboti', days: 7 },
  { id: '30d', name: 'Oylik suv sarfi hisoboti', days: 30 },
  { id: 'season', name: 'Mavsumiy hisobot', days: 0 },
];

const TOOLTIP = {
  backgroundColor: 'var(--color-panel)',
  borderColor: 'var(--color-line)',
  borderRadius: '8px',
  fontSize: '12px',
  color: 'var(--color-ink)',
};

interface AnalyticsViewProps {
  data: WorkspaceData;
}

export function AnalyticsView({ data }: AnalyticsViewProps) {
  const { profile, isLocalSession } = useAuth();
  const [massifFilter, setMassifFilter] = useState<string>('all');
  const [range, setRange] = useState<'all' | '7d' | '30d'>('all');
  const [limitNotice, setLimitNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [sendingLimit, setSendingLimit] = useState(false);
  const [report, setReport] = useState<ReportId | null>(null);

  const farmers = useMemo(
    () => data.farmers.filter((f) => massifFilter === 'all' || f.massif === massifFilter),
    [data.farmers, massifFilter]
  );

  const actions = useMemo(() => {
    const now = Date.now();
    const cutoff =
      range === '7d' ? now - 7 * 86400000 : range === '30d' ? now - 30 * 86400000 : 0;
    return data.waterActions.filter((a) => {
      if (massifFilter !== 'all' && a.massif !== massifFilter) return false;
      if (cutoff && a.createdAt && new Date(a.createdAt).getTime() < cutoff) return false;
      return true;
    });
  }, [data.waterActions, massifFilter, range]);

  const irrigationRows = useMemo(
    () => summarizeIrrigation(farmers, data.waterActions, range === 'all' ? 'season' : range),
    [farmers, data.waterActions, range]
  );
  const notIrrigated = irrigationRows.filter(isNotIrrigated);
  const irrigationTotal = irrigationRows.reduce((s, r) => s + r.count, 0);
  const totalUsed = irrigationRows.reduce((s, r) => s + r.seasonM3, 0);
  const totalLimit = farmers.reduce((s, f) => s + f.seasonalLimitM3, 0);
  const leftM3 = Math.max(0, totalLimit - totalUsed);
  const limitPct = totalLimit > 0 ? Math.round((totalUsed / totalLimit) * 1000) / 10 : 0;

  const massifRows = useMemo(
    () =>
      Array.from(
        irrigationRows.reduce((acc, { farmer: f, seasonM3 }) => {
          const prev = acc.get(f.massif) ?? { name: tData(f.massif), sarf: 0, limit: 0 };
          prev.sarf += Math.round(seasonM3);
          prev.limit += Math.round(f.seasonalLimitM3);
          acc.set(f.massif, prev);
          return acc;
        }, new Map<string, { name: string; sarf: number; limit: number }>())
      ).map(([, v]) => v),
    [irrigationRows]
  );

  const cropRows = useMemo(() => {
    const map = new Map<string, { name: string; m3: number; ha: number; color: string }>();
    for (const { farmer: f, seasonM3 } of irrigationRows) {
      const plots = normalizeFarmerPlots(f);
      const totalHa = plots.reduce((s, p) => s + p.areaHa, 0) || f.areaHa || 1;
      for (const p of plots) {
        const key = shortCropLabel(p.cropType);
        const share = p.areaHa / totalHa;
        const prev = map.get(key) ?? { name: tData(key), m3: 0, ha: 0, color: getCropColor(p.cropType) };
        prev.m3 += Math.round(seasonM3 * share);
        prev.ha = Math.round((prev.ha + p.areaHa) * 10) / 10;
        map.set(key, prev);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.m3 - a.m3);
  }, [irrigationRows]);

  const longestDry = irrigationRows
    .filter((r) => r.farmer.status !== 'open')
    .sort((a, b) => (a.lastMs ?? 0) - (b.lastMs ?? 0))
    .slice(0, 6);

  // Farmers at >= 90% of seasonal limit
  const nearLimitFarmers = useMemo(
    () =>
      farmers.filter((f) => f.seasonalLimitM3 > 0 && f.usedM3 / f.seasonalLimitM3 >= 0.9),
    [farmers]
  );

  // Main canal inflow against the flow of the registered open fields
  const mainFlowLps = useMemo(() => {
    const roots = data.hydroposts.filter((h) => !h.parentPostId);
    if (roots.length > 0) return roots.reduce((s, h) => s + (h.flowRateLps || 0), 0);
    return data.hydroposts.reduce((s, h) => s + (h.flowRateLps || 0), 0);
  }, [data.hydroposts]);

  const farmersFlowLps = useMemo(
    () =>
      farmers
        .filter((f) => f.status === 'open')
        .reduce((s, f) => s + (f.flowRateLps || 0), 0),
    [farmers]
  );

  const flowGapLps = mainFlowLps > 0 ? Math.max(0, Math.round(mainFlowLps - farmersFlowLps)) : 0;
  const flowLossPct =
    mainFlowLps > 0 ? Math.round((flowGapLps / mainFlowLps) * 100) : 0;

  const selectedReport: ReportId = range === 'all' ? 'season' : range;
  const reports = useMemo(
    () => REPORTS.map((r) => ({ ...r, rows: summarizeIrrigation(farmers, data.waterActions, r.id) })),
    [farmers, data.waterActions]
  );
  const rowsOf = (id: ReportId) => reports.find((r) => r.id === id)?.rows ?? [];
  const volumeOf = (id: ReportId) => rowsOf(id).reduce((s, r) => s + r.volumeM3, 0);
  const actionsOf = (id: ReportId) => {
    const days = REPORTS.find((r) => r.id === id)?.days ?? 0;
    const from = days === 1 ? new Date().setHours(0, 0, 0, 0) : days ? Date.now() - days * 86400000 : 0;
    return data.waterActions.filter(
      (a) => (massifFilter === 'all' || a.massif === massifFilter) && Date.parse(a.createdAt) >= from
    );
  };
  const summaryOf = (id: ReportId): { label: TextKey; value: string }[] => {
    const rows = rowsOf(id);
    const dry = rows.filter(isNotIrrigated).length;
    return [
      { label: 'Davrda berilgan suv', value: `≈${formatM3(volumeOf(id))} m³` },
      { label: 'Mavsumiy sarf', value: `≈${formatM3(totalUsed)} m³` },
      { label: 'Mavsumiy limit', value: `${formatM3(totalLimit)} m³` },
      { label: 'Limit foizi', value: `${limitPct}%` },
      { label: 'Qoldiq limit', value: `${formatM3(leftM3)} m³` },
      { label: 'Sug‘organ fermerlar', value: String(rows.length - dry) },
      { label: 'Sug‘ormagan fermerlar', value: String(dry) },
      { label: 'Qayd etilgan amallar', value: String(actionsOf(id).length) },
    ];
  };
  const autoOf = (id: ReportId) => {
    const on = id === 'today' ? data.settings.reportDaily : id === '7d' ? data.settings.reportWeekly : undefined;
    if (on === undefined && id !== 'today' && id !== '7d') return null;
    return on && data.settings.telegramEnabled ? data.settings.reportTime ?? '20:00' : '';
  };
  const place = massifFilter === 'all' ? 'Paxtachi tumani' : massifFilter;

  const sendReport = async (id: ReportId) => {
    setSendingLimit(true);
    try {
      const res = await sendTelegramAlert(
        `📊 ${REPORTS.find((r) => r.id === id)?.name} — ${place}\n${summaryOf(id).map((r) => `${r.label}: ${r.value}`).join('\n')}`,
        data.settings.telegramGroupId
      );
      setLimitNotice({ ok: res.ok, text: res.message });
    } finally {
      setSendingLimit(false);
    }
  };

  const sendLimitAlerts = async () => {
    if (nearLimitFarmers.length === 0) return;
    setSendingLimit(true);
    setLimitNotice(null);
    try {
      const lines = nearLimitFarmers.slice(0, 10).map((f) => {
        const pct = Math.round((f.usedM3 / f.seasonalLimitM3) * 100);
        return `• ${f.name} (${f.contourNumber}) — ${pct}% (${formatM3(f.usedM3)} / ${formatM3(f.seasonalLimitM3)} m³)`;
      });
      const res = await sendTelegramAlert(
        `⚠️ Limit 90%+ ogohlantirishi (${nearLimitFarmers.length} ta xo‘jalik):\n${lines.join('\n')}`,
        data.settings.telegramGroupId
      );
      setLimitNotice({ ok: res.ok, text: res.message });
      await recordAuditLog(
        isLocalSession,
        profile,
        'LIMIT_OGOHLANTIRISH',
        'farmers',
        `${nearLimitFarmers.length} ta 90%+ limitdagi fermer haqida ogohlantirish yuborildi`
      );
    } finally {
      setSendingLimit(false);
    }
  };

  return (
    <div className="max-w-[1840px] mx-auto space-y-5">
      <SectionHead title={t('Tahlillar va analitik hisobotlar')} note={t('Suv sarfi, limit va 7 kunlik ehtiyoj')}>
        {nearLimitFarmers.length > 0 && (
          <button type="button" disabled={sendingLimit} onClick={() => void sendLimitAlerts()} className={BTN}>
            <BellRing className="w-3.5 h-3.5 text-amber-400" />
            {t('Limiti tugayotganlar haqida xabar')} ({nearLimitFarmers.length})
          </button>
        )}
        <button type="button" disabled={sendingLimit} onClick={() => void sendReport(selectedReport)} className={BTN}>
          <Send className="w-3.5 h-3.5 text-sky-400" />
          Telegram
        </button>
        <button type="button" onClick={() => exportFarmersCsvUtf8(farmers)} className={BTN}>
          <Download className="w-3.5 h-3.5 text-sky-400" />
          CSV
        </button>
        <button type="button" onClick={() => setReport(selectedReport)} className={BTN}>
          <Printer className="w-3.5 h-3.5 text-sky-400" />
          PDF
        </button>
        <button
          type="button"
          onClick={() => exportFullReportXlsx({ farmers, waterActions: actions, schedules: data.schedules ?? [] })}
          className={BTN_PRIMARY}
        >
          <FileSpreadsheet className="w-4 h-4" />
          Excel
        </button>
      </SectionHead>

      <div className="flex flex-wrap items-center gap-2">
        <Segments
          value={range}
          onChange={setRange}
          items={[
            { id: 'all', label: t('Mavsum') },
            { id: '30d', label: t('30 kun') },
            { id: '7d', label: t('7 kun') },
          ]}
        />
        <select aria-label={t('Hudud')} value={massifFilter} onChange={(e) => setMassifFilter(e.target.value)} className={SELECT}>
          <option value="all">{t('Barcha massivlar')}</option>
          {PAXTACHI_MASSIFS.map((m) => (
            <option key={m} value={m}>
              {tData(m)}
            </option>
          ))}
        </select>
      </div>

      {report && (
        <ReportModal
          title={`${t(REPORTS.find((r) => r.id === report)?.name ?? 'Suv hisoboti')} — ${tData(place)}`}
          summary={summaryOf(report).map((r) => [t(r.label), r.value.replace('m³', t('m³'))])}
          rows={rowsOf(report)}
          onClose={() => setReport(null)}
        />
      )}

      {limitNotice && (
        <Notice ok={limitNotice.ok} text={tData(limitNotice.text)} onClose={() => setLimitNotice(null)} />
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          title={t('Mavsumiy sarf')}
          value={`≈${formatM3(totalUsed)}`}
          unit={t('m³')}
          note={t('Limit: {n} m³', { n: formatM3(totalLimit) })}
          icon={Droplets}
          tone="sky"
        />
        <StatCard
          title={t('Limit foizi')}
          value={`${limitPct}%`}
          note={t('Qoldiq: {n} m³', { n: formatM3(leftM3) })}
          icon={Gauge}
          tone={limitPct > 100 ? 'rose' : limitPct >= 85 ? 'amber' : 'emerald'}
        >
          <Meter pct={limitPct} tone={limitPct > 100 ? 'rose' : limitPct >= 85 ? 'amber' : 'emerald'} />
        </StatCard>
        <StatCard
          title={t('Sug‘organ fermerlar')}
          value={`${farmers.length - notIrrigated.length} / ${farmers.length}`}
          note={t('Jami sug‘orishlar: {n}', { n: irrigationTotal })}
          icon={Users}
          tone="sky"
        />
        <StatCard
          title={t('Sug‘ormagan fermerlar')}
          value={String(notIrrigated.length)}
          note={range === 'all' ? t('Mavsum boshidan') : range === '7d' ? t('Oxirgi 7 kunda') : t('Oxirgi 30 kunda')}
          icon={CalendarX2}
          tone={notIrrigated.length > 0 ? 'amber' : 'emerald'}
        />
      </div>

      {/* Water Balance & 7-Day Forecast */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8">
          <ForecastPanel farmers={farmers} allFarmers={massifFilter === 'all'} />
        </div>

        <div className={`${CARD} lg:col-span-4 p-4 space-y-4`}>
          <div>
            <h3 className="text-sm font-semibold text-slate-100">{t('Hududlar reytingi')}</h3>
            <p className="text-xs text-slate-400">{t('Limitdan kamroq ishlatgan hudud yuqorida')}</p>
          </div>
          <ol className="space-y-4">
            {[...massifRows]
              .map((m) => ({ ...m, pct: m.limit > 0 ? Math.round((m.sarf / m.limit) * 1000) / 10 : 0 }))
              .sort((a, b) => a.pct - b.pct)
              .map((m, i) => (
                <li key={m.name} className="space-y-1.5 text-sm">
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-200">
                      <span className="inline-block w-5 tabular-nums text-slate-400">{i + 1}</span>
                      {m.name}
                    </span>
                    <strong className="tabular-nums text-slate-100">{m.pct}%</strong>
                  </div>
                  <Meter pct={m.pct} tone={m.pct > 100 ? 'rose' : m.pct >= 85 ? 'amber' : 'sky'} />
                </li>
              ))}
          </ol>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className={`${CARD} lg:col-span-5 p-4 space-y-3`}>
          <div className="text-sm font-semibold text-slate-100">{t('Massivlar bo‘yicha sarf va limit')}, {t('m³')}</div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={massifRows} barGap={2} maxBarSize={32}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" vertical={false} />
                <XAxis dataKey="name" stroke="#94A3B8" fontSize={12} />
                <YAxis stroke="#94A3B8" fontSize={12} />
                <Tooltip
                  cursor={{ fill: 'var(--color-line)', fillOpacity: 0.4 }}
                  itemStyle={{ color: 'var(--color-ink)' }}
                  formatter={(v) => `${formatM3(Number(v))} ${t('m³')}`}
                  contentStyle={TOOLTIP}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar isAnimationActive={false} dataKey="sarf" name={t('Sarflangan')} fill="var(--series-1)" radius={[4, 4, 0, 0]} />
                <Bar isAnimationActive={false} dataKey="limit" name={t('Mavsumiy limit')} fill="var(--color-slate-500)" fillOpacity={0.45} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className={`${CARD} lg:col-span-4 p-4 space-y-3`}>
          <div className="text-sm font-semibold text-slate-100">{t('Ekinlar bo‘yicha suv sarfi')}</div>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={cropRows} dataKey="m3" nameKey="name" innerRadius={48} outerRadius={78} paddingAngle={2} isAnimationActive={false} stroke="none">
                  {cropRows.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  cursor={{ fill: 'var(--color-line)', fillOpacity: 0.4 }}
                  itemStyle={{ color: 'var(--color-ink)' }}
                  formatter={(v) => `${formatM3(Number(v))} ${t('m³')}`}
                  contentStyle={TOOLTIP}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="space-y-1.5">
            {cropRows.map((c) => (
              <div key={c.name} className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-2 text-slate-200">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: c.color }} />
                  {c.name} ({c.ha} {t('ga')})
                </span>
                <span className="tabular-nums text-slate-300">{formatM3(c.m3)} {t('m³')}</span>
              </div>
            ))}
          </div>
        </div>

        <div className={`${CARD} lg:col-span-3 p-4 space-y-4`}>
          <div>
            <h3 className="text-sm font-semibold text-slate-100">{t('Suv balansi')}</h3>
            <p className="text-xs text-slate-400">{t('Bosh kanal kirimi va ochiq dalalar oqimi')}</p>
          </div>
          <dl className="space-y-3 text-sm tabular-nums">
            {(
              [
                ['Bosh kanaldan kirim', mainFlowLps],
                ['Ochiq dalalar oqimi', farmersFlowLps],
                ['Farqi', flowGapLps],
              ] as [TextKey, number][]
            ).map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3">
                <dt className="text-slate-400">{t(label)}</dt>
                <dd className="font-semibold text-slate-100">
                  {formatM3(value)} {t('l/s')}
                </dd>
              </div>
            ))}
          </dl>
          <div className="space-y-1.5">
            <Meter pct={100 - flowLossPct} tone="sky" />
            <p className="text-xs text-slate-400">
              {t('Kirimning {n}% i ro‘yxatdagi ochiq dalalarga boryapti. Farqqa ro‘yxatda yo‘q dalalar va kanaldagi yo‘qotish kiradi.', {
                n: 100 - flowLossPct,
              })}
            </p>
          </div>
        </div>
      </div>

      <div className={`${CARD} overflow-hidden`}>
        <h3 className="px-4 py-3 border-b border-line text-sm font-semibold text-slate-100">{t('Tayyor hisobotlar')}</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-slate-400 border-b border-line text-left">
                <th className={TH}>{t('Hisobot nomi')}</th>
                <th className={TH}>{t('Davr')}</th>
                <th className={`${TH} text-right`}>
                  {t('Berilgan suv')}, {t('m³')}
                </th>
                <th className={TH}>{t('Telegramga avtomatik')}</th>
                <th className={`${TH} text-right`}>{t('Yuklab olish yoki yuborish')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {reports.map((r) => {
                const auto = autoOf(r.id);
                const from = new Date(Date.now() - (r.days - 1) * 86400000);
                const day = (d: Date) => formatUzTimestamp(d).slice(0, 10);
                return (
                  <tr key={r.id} className="hover:bg-elevated/50">
                    <td className="py-3 px-4 font-medium text-slate-100">{t(r.name)}</td>
                    <td className="py-3 px-4 tabular-nums text-slate-300 whitespace-nowrap">
                      {r.days === 0 ? t('Mavsum boshidan') : r.days === 1 ? day(from) : `${day(from)} – ${day(new Date())}`}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-slate-100">≈{formatM3(volumeOf(r.id))}</td>
                    <td className="py-3 px-4">
                      {auto === null ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <Badge tone={auto ? 'emerald' : 'slate'}>{auto || t('O‘chiq')}</Badge>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex justify-end gap-2">
                        <button type="button" onClick={() => setReport(r.id)} className={BTN}>
                          <Printer className="w-3.5 h-3.5 text-sky-400" />
                          PDF
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            exportFullReportXlsx({
                              farmers,
                              waterActions: actionsOf(r.id),
                              schedules: data.schedules ?? [],
                              filenamePrefix: `suv-hisobot-${r.id}`,
                            })
                          }
                          className={BTN}
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                          Excel
                        </button>
                        <button type="button" disabled={sendingLimit} onClick={() => void sendReport(r.id)} className={BTN}>
                          <Send className="w-3.5 h-3.5 text-sky-400" />
                          Telegram
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {longestDry.length > 0 && (
        <div className={`${CARD} overflow-hidden`}>
          <div className="px-5 py-3.5 border-b border-line text-sm font-semibold text-slate-100">
            {t('Uzoq vaqtdan beri suv olmagan fermerlar')}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-slate-400 border-b border-line text-left">
                  <th className={TH}>{t('Fermer')}</th>
                  <th className={TH}>{t('Hudud')}</th>
                  <th className={`${TH} text-right`}>{t('Mavsumiy sarf')}, {t('m³')}</th>
                  <th className={`${TH} text-right`}>{t('Oxirgi sug‘orish')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {longestDry.map(({ farmer: f, seasonM3, lastMs }) => (
                  <tr key={f.id} className="hover:bg-elevated/40">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-100">{tName(f.name)}</div>
                      <div className="text-xs text-slate-400">{farmNameOf(f)}{f.contourNumber}</div>
                    </td>
                    <td className="py-3 px-4 text-sm text-slate-300">{tData(f.massif)}</td>
                    <td className="py-3 px-4 text-right tabular-nums">{formatM3(seasonM3)}</td>
                    <td className="py-3 px-4 text-right tabular-nums text-amber-400">
                      {lastMs ? formatUzTimestamp(new Date(lastMs)) : t('Qayd yo‘q')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
