import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarDays, Droplets, Plus, Waves } from 'lucide-react';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { lossNorm, waterBalance } from '../lib/balance';
import { formatLps, formatM3, localDateIso } from '../lib/geo';
import { t, tData, tName, useLang } from '../lib/i18n';
import { liveSeasonM3 } from '../lib/irrigation';
import type { DashboardSection } from '../types';
import { SendMessageModal } from './SendMessageModal';

const CHIP = 'h-9 px-3 rounded-lg border text-xs inline-flex items-center gap-1.5 whitespace-nowrap';

interface StatusStripProps {
  data: WorkspaceData;
  onNavigateSection?: (section: DashboardSection) => void;
}

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** The district in four numbers, on top of every section. */
export function StatusStrip({ data, onNavigateSection }: StatusStripProps) {
  const now = useNow();
  const [messageOpen, setMessageOpen] = useState(false);
  const flow = data.farmers.filter((f) => f.status === 'open').reduce((s, f) => s + (f.flowRateLps || 0), 0);
  const used = data.farmers.reduce((s, f) => s + liveSeasonM3(f, now), 0);
  const today = localDateIso(new Date(now));
  const turns = (data.schedules ?? []).filter((s) => s.date === today).length;
  const incidents = data.incidents.filter((i) => i.status !== 'resolved').length;

  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      <span className={`${CHIP} bg-sky-500/10 border-sky-500/30 text-sky-300`}>
        <Waves className="w-4 h-4" />
        {t('Umumiy oqim')}: <strong className="tabular-nums">≈{formatM3(flow)} {t('l/s')}</strong>
      </span>
      <span className={`${CHIP} bg-sky-500/10 border-sky-500/30 text-sky-300`}>
        <Droplets className="w-4 h-4" />
        {t('Mavsumda berildi')}: <strong className="tabular-nums">≈{formatM3(used)} {t('m³')}</strong>
      </span>
      <button
        type="button"
        onClick={() => onNavigateSection?.('schedule')}
        className={`${CHIP} bg-emerald-500/10 border-emerald-500/30 text-emerald-400`}
      >
        <CalendarDays className="w-4 h-4" />
        {t('Bugungi navbatlar')}: <strong className="tabular-nums">{turns}</strong>
      </button>
      <button
        type="button"
        onClick={() => onNavigateSection?.('incidents')}
        className={`${CHIP} ${
          incidents > 0 ? 'bg-rose-500/10 border-rose-500/40 text-rose-400' : 'bg-surface border-line text-slate-400'
        }`}
      >
        <AlertTriangle className="w-4 h-4" />
        {t('Faol avariyalar')}: <strong className="tabular-nums">{incidents}</strong>
      </button>
      <button
        type="button"
        onClick={() => setMessageOpen(true)}
        className="sm:ml-auto h-9 px-3.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5"
      >
        <Plus className="w-4 h-4" />
        {t('Yangi topshiriq / Telegram xabar')}
      </button>
      {messageOpen && <SendMessageModal data={data} onClose={() => setMessageOpen(false)} />}
    </div>
  );
}

/** What needs attention now, along the bottom edge of the screen. */
export function AlertBar({ data, onNavigateSection }: StatusStripProps) {
  const now = useNow();
  const lang = useLang();
  const alerts = useMemo(() => {
    const list: { id: string; text: string; section: DashboardSection }[] = [];
    for (const c of data.corrections) {
      if (c.status === 'pending')
        list.push({ id: c.id, text: `${tName(c.operatorName)}: ${t('tuzatish so‘rovi, {n}', { n: c.contourNumber })}`, section: 'requests' });
    }
    for (const b of waterBalance(data.hydroposts, data.farmers, lossNorm(data.settings))) {
      if (b.state === 'missing')
        list.push({ id: `loss_${b.post.id}`, text: `${tData(b.post.name)}: ${t('{n} l/s suv topilmadi', { n: formatLps(b.missing) })}`, section: 'hydroposts' });
    }
    for (const i of data.incidents) {
      if (i.status !== 'resolved') list.push({ id: i.id, text: `${tData(i.locationLabel)}: ${tData(i.reason)}`, section: 'incidents' });
    }
    for (const h of data.hydroposts) {
      if (h.status !== 'normal') list.push({ id: h.id, text: `${tData(h.name)}: ${t('Limitga yaqin')}`, section: 'hydroposts' });
    }
    for (const o of data.operators) {
      if (o.batteryPercent !== undefined && o.batteryPercent <= 20)
        list.push({ id: o.id, text: `#${o.tabletId}: ${t('Batareya {n}%', { n: o.batteryPercent })}`, section: 'tablets' });
    }
    for (const f of data.farmers) {
      const pct = f.seasonalLimitM3 > 0 ? Math.round((liveSeasonM3(f, now) / f.seasonalLimitM3) * 100) : 0;
      if (pct >= 90) list.push({ id: f.id, text: `${tName(f.name)}: ${t('limitning {n}% i', { n: pct })}`, section: 'farmers' });
    }
    return list;
  }, [data.corrections, data.farmers, data.hydroposts, data.incidents, data.operators, data.settings, lang, now]);

  if (alerts.length === 0) return null;
  return (
    <div className="shrink-0 flex items-center gap-4 h-10 px-4 lg:px-6 border-t border-amber-500/40 bg-amber-500/15 text-xs print:hidden">
      <span className="inline-flex items-center gap-1.5 font-bold uppercase text-amber-400 whitespace-nowrap">
        <AlertTriangle className="w-4 h-4" />
        <span className="hidden sm:inline">{t('Tezkor bildirishnomalar')}</span>
      </span>
      <div className="flex-1 min-w-0 flex items-center gap-4 overflow-x-auto [scrollbar-width:none]">
        {alerts.map((a) => (
          <button
            key={a.id}
            type="button"
            onClick={() => onNavigateSection?.(a.section)}
            className="text-slate-200 hover:text-sky-400 whitespace-nowrap border-l border-amber-500/40 pl-4"
          >
            {a.text}
          </button>
        ))}
      </div>
    </div>
  );
}
