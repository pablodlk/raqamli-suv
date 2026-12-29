import { useMemo } from 'react';
import { ArrowRight, Droplets, History } from 'lucide-react';
import { haText, limitText, staffOf } from '../lib/fieldText';
import { normalizeFarmerPlots, shortCropLabel } from '../lib/crops';
import { daysSince, formatM3, formatUzTimestamp } from '../lib/geo';
import { t, tData, tName, type TextKey } from '../lib/i18n';
import { summarizeIrrigation, type Irrigation } from '../lib/irrigation';
import type { Farmer, WaterAction } from '../types';
import { Badge, BTN_PRIMARY, Meter, type Tone } from './ui';

const STATUS: Record<Farmer['status'], { label: TextKey; tone: Tone }> = {
  open: { label: 'Suv ochiq', tone: 'emerald' },
  paused: { label: 'To‘xtatilgan', tone: 'amber' },
  closed: { label: 'Yopilgan', tone: 'slate' },
  over_limit: { label: 'Limitdan oshgan', tone: 'rose' },
};

/** The end of an irrigation, or its start while water still flows. */
const shownAt = (i: Irrigation) => (i.state === 'running' ? i.startMs : i.endMs);

interface FieldInfoProps {
  farmer: Farmer;
  waterActions: WaterAction[];
  onDetails?: () => void;
}

/** What a dispatcher asks about a field first: how often it was watered, when last, how much. */
export function FieldInfo({ farmer: f, waterActions, onDetails }: FieldInfoProps) {
  const row = useMemo(() => summarizeIrrigation([f], waterActions, 'season')[0], [f, waterActions]);
  const last = row.irrigations[0];
  const pct = f.seasonalLimitM3 > 0 ? Math.round((row.seasonM3 / f.seasonalLimitM3) * 100) : 0;
  const lastAt = last ? shownAt(last) : null;
  const days = lastAt === null ? null : daysSince(lastAt);
  const crops = [...new Set(normalizeFarmerPlots(f).map((p) => tData(shortCropLabel(p.cropType))))].join(', ');

  return (
    <div className="space-y-3 text-xs text-slate-300">
      <div className="flex items-start justify-between gap-2 pr-5">
        <div className="min-w-0">
          <div className="text-sm font-bold text-slate-50">{tName(f.name)}</div>
          <div className="text-slate-400">
            {f.contourNumber} · {haText(f.areaHa)} · {crops}
          </div>
        </div>
        <Badge tone={STATUS[f.status].tone}>{t(STATUS[f.status].label)}</Badge>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-canvas border border-line p-2.5">
          <div className="flex items-center gap-1 text-slate-400">
            <Droplets className="w-3.5 h-3.5 text-sky-400" />
            {t('Necha marta sug‘ordi')}
          </div>
          <div className="mt-1 text-lg font-bold tabular-nums text-slate-50">{t('{n} marta', { n: row.count })}</div>
        </div>
        <div className="rounded-lg bg-canvas border border-line p-2.5">
          <div className="flex items-center gap-1 text-slate-400">
            <History className="w-3.5 h-3.5 text-sky-400" />
            {t('Oxirgi sug‘orish')}
          </div>
          <div className="mt-1 text-sm font-bold text-slate-50">
            {last?.state === 'running'
              ? t('hozir ochiq')
              : days === null
                ? t('sug‘orish qaydi yo‘q')
                : days <= 0
                  ? t('bugun sug‘ordi')
                  : t('{n} kun oldin', { n: days })}
          </div>
          {lastAt !== null && (
            <div className="tabular-nums text-slate-400">{formatUzTimestamp(new Date(lastAt))}</div>
          )}
        </div>
      </div>

      <div className="space-y-1">
        <div className="flex justify-between gap-2">
          <span className="text-slate-400">{t('Suv sarfi va limit')}</span>
          <span className="tabular-nums font-semibold text-slate-100">
            ≈{formatM3(row.seasonM3)} / {limitText(f.seasonalLimitM3)}{f.seasonalLimitM3 > 0 && ` (${pct}%)`}
          </span>
        </div>
        <Meter pct={pct} tone={pct > 100 ? 'rose' : pct >= 90 ? 'amber' : 'sky'} />
      </div>

      {row.irrigations.length > 0 && (
        <div>
          <div className="text-slate-400 mb-1">{t('Oxirgi sug‘orishlar')}</div>
          <ul className="divide-y divide-line">
            {row.irrigations.slice(0, 3).map((i) => (
              <li key={i.startMs} className="py-1 flex justify-between gap-2 tabular-nums">
                <span>{formatUzTimestamp(new Date(shownAt(i)))}</span>
                <span className="font-semibold text-slate-100">
                  {i.volumeM3 === null ? '—' : `≈${formatM3(i.volumeM3)} ${t('m³')}`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <span className="text-slate-400">
          {t('Mas’ul')}: <span className="text-slate-200">{staffOf(f)}</span>
        </span>
        {onDetails && (
          <button type="button" onClick={onDetails} className={BTN_PRIMARY}>
            {t('Batafsil')}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
