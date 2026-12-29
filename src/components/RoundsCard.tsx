import { useMemo, useState } from 'react';
import { FileSpreadsheet, ListFilter } from 'lucide-react';
import { haText, staffOf } from '../lib/fieldText';
import { normalizeFarmerPlots, PAXTACHI_MASSIFS, shortCropLabel } from '../lib/crops';
import { exportRowsXlsx } from '../lib/excelExport';
import { daysSince, formatM3, formatUzTimestamp, localDateIso } from '../lib/geo';
import { t, tData, tName, type TextKey } from '../lib/i18n';
import { roundState, type FarmerIrrigation, type RoundState } from '../lib/irrigation';
import { Badge, BTN, CARD, SELECT, TH, type Tone } from './ui';

/** Offered even before any field has come that far. */
const USUAL_ROUNDS = 6;
const DRY_DAYS = [5, 7, 10, 15, 20, 30];

const STATES: Record<RoundState, { label: TextKey; tone: Tone }> = {
  done: { label: 'Ichib bo‘ldi', tone: 'emerald' },
  now: { label: 'Hozir ichyapti', tone: 'sky' },
  waiting: { label: 'Hali ichmagan', tone: 'slate' },
};
const STATE_IDS = ['done', 'now', 'waiting'] as const;

const time = (ms: number) => formatUzTimestamp(new Date(ms));
const cropsOf = (row: FarmerIrrigation) =>
  [...new Set(normalizeFarmerPlots(row.farmer).map((p) => shortCropLabel(p.cropType)))];
const sumHa = (rows: FarmerIrrigation[]) =>
  Math.round(rows.reduce((s, r) => s + (r.farmer.areaHa || 0), 0) * 10) / 10;

/** Not watered for at least so many days; a field that never got water always belongs here. */
function isDry(row: FarmerIrrigation, days: number): boolean {
  if (row.farmer.status === 'open') return false;
  return row.lastMs === null ? row.count === 0 : daysSince(row.lastMs) >= days;
}

function FarmCell({ row }: { row: FarmerIrrigation }) {
  const f = row.farmer;
  return (
    <td className="py-2.5 px-4 whitespace-nowrap">
      <div className="font-medium text-slate-100">
        {tName(f.farmName)} <span className="text-slate-400">{f.contourNumber}</span>
      </div>
      <div className="text-xs text-slate-400">
        {f.farmName !== f.name && `${tName(f.name)} · `}{tData(f.massif)}
      </div>
    </td>
  );
}

function AreaCell({ row }: { row: FarmerIrrigation }) {
  return (
    <td className="py-2.5 px-4 whitespace-nowrap">
      <div className="tabular-nums text-slate-200">
        {haText(row.farmer.areaHa)}
      </div>
      <div className="text-xs text-slate-400">{cropsOf(row).map(tData).join(', ')}</div>
    </td>
  );
}

/**
 * Fields picked by a filter: those that got their first, second, third... water of the season,
 * or those left without water for long. Nothing is listed until something is chosen.
 */
export function RoundsCard({ rows, globalSearch }: { rows: FarmerIrrigation[]; globalSearch: string }) {
  /** '' | 'round:3' | 'dry:10' | 'never' | 'since' */
  const [filter, setFilter] = useState('');
  const [state, setState] = useState<RoundState>('done');
  const [since, setSince] = useState('');
  const [massif, setMassif] = useState('all');
  const today = localDateIso();

  const q = globalSearch.trim().toLowerCase();
  const fields = useMemo(
    () =>
      rows.filter(
        ({ farmer: f }) =>
          (massif === 'all' || f.massif === massif) &&
          (!q || `${f.name} ${f.farmName} ${f.contourNumber} ${f.massif}`.toLowerCase().includes(q))
      ),
    [rows, massif, q]
  );
  const rounds = Array.from({ length: Math.max(USUAL_ROUNDS, ...rows.map((r) => r.count)) }, (_, i) => i + 1);
  const [kind, value] = filter.split(':');
  const round = kind === 'round' ? Number(value) : 0;

  const inRound = round ? fields.map((row) => ({ row, ...roundState(row, round) })) : [];
  const roundRows = inRound
    .filter((x) => x.state === state)
    .sort((a, b) => (b.irrigation?.endMs ?? 0) - (a.irrigation?.endMs ?? 0));

  const never = fields.filter((r) => r.count === 0 && r.farmer.status !== 'open');
  const waiting = round > 0 && state === 'waiting';
  const dryRows = (
    waiting
      ? roundRows.map((x) => x.row)
      : kind === 'dry'
      ? fields.filter((r) => isDry(r, Number(value)))
      : kind === 'never'
        ? never
        : kind === 'since' && since
          ? fields.filter((r) => isDry(r, 0) && (r.lastMs === null || localDateIso(new Date(r.lastMs)) < since))
          : []
  ).sort((a, b) => (a.lastMs ?? 0) - (b.lastMs ?? 0));

  /** Fields that got the chosen water have its dates; the others show when they last drank. */
  const watered = round > 0 && !waiting;
  const listed = watered ? roundRows.map((x) => x.row) : dryRows;
  const ready = Boolean(filter) && (kind !== 'since' || Boolean(since));

  const download = () => {
    const base = (row: FarmerIrrigation) => ({
      'Fermer xo‘jaligi': row.farmer.farmName,
      Fermer: row.farmer.name,
      Kontur: row.farmer.contourNumber,
      Massiv: row.farmer.massif,
      'Maydon (ga)': row.farmer.areaHa,
      Ekin: cropsOf(row).join(', '),
    });
    if (watered) {
      exportRowsXlsx(
        `paxtachi-${round}-suv`,
        `${round}-suv`,
        roundRows.map(({ row, irrigation }) => ({
          ...base(row),
          Suv: `${round}-suv`,
          Holat: STATES[state].label,
          Boshlandi: irrigation ? time(irrigation.startMs) : '',
          Tugadi: irrigation && state === 'done' ? time(irrigation.endMs) : '',
          'Berilgan suv (m³)': irrigation?.volumeM3 == null ? '' : Math.round(irrigation.volumeM3),
          'Oxirgi suv': row.lastMs === null ? '' : time(row.lastMs),
          Xodim: irrigation?.operatorName ?? row.farmer.assignedOperatorName,
        }))
      );
    } else {
      exportRowsXlsx(
        waiting ? `paxtachi-${round}-suv-ichmagan` : 'paxtachi-suv-ichmagan-dalalar',
        'Suv ichmagan',
        dryRows.map((row) => ({
          ...base(row),
          'Nechta suv ichgan': row.count,
          'Oxirgi suv': row.lastMs === null ? '' : time(row.lastMs),
          'Necha kun o‘tdi': row.lastMs === null ? '' : daysSince(row.lastMs),
          Xodim: row.farmer.assignedOperatorName,
        }))
      );
    }
  };

  return (
    <div className={`${CARD} overflow-hidden`}>
      <div className="p-4 space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">{t('Dalalar sug‘orilishi bo‘yicha hisobot')}</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            {t('Nechanchi suvni ichgan yoki anchadan beri suv ichmagan dalalarni filterdan tanlang')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ListFilter className="w-4 h-4 text-sky-400" />
          <select
            aria-label={t('Filter')}
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setState('done');
            }}
            className={`${SELECT} min-w-56`}
          >
            <option value="">{t('Filterni tanlang')}</option>
            <optgroup label={t('Nechanchi suv')}>
              {rounds.map((n) => (
                <option key={n} value={`round:${n}`}>
                  {t('{n}-suv', { n })}
                </option>
              ))}
            </optgroup>
            <optgroup label={t('Suv ichmagan dalalar')}>
              {DRY_DAYS.map((n) => (
                <option key={n} value={`dry:${n}`}>
                  {t('{n} kundan beri ichmagan', { n })} ({fields.filter((r) => isDry(r, n)).length})
                </option>
              ))}
              <option value="never">
                {t('Mavsumda umuman ichmagan')} ({never.length})
              </option>
              <option value="since">{t('Tanlangan sanadan beri ichmagan')}</option>
            </optgroup>
          </select>
          {round > 0 && (
            <select
              aria-label={t('Holati')}
              value={state}
              onChange={(e) => setState(e.target.value as RoundState)}
              className={SELECT}
            >
              {STATE_IDS.map((s) => (
                <option key={s} value={s}>
                  {t(STATES[s].label)} ({inRound.filter((x) => x.state === s).length})
                </option>
              ))}
            </select>
          )}
          {kind === 'since' && (
            <input
              type="date"
              aria-label={t('Sana')}
              value={since}
              max={today}
              onChange={(e) => setSince(e.target.value)}
              className={SELECT}
            />
          )}
          <select aria-label={t('Hudud')} value={massif} onChange={(e) => setMassif(e.target.value)} className={SELECT}>
            <option value="all">{t('Barcha massivlar')}</option>
            {PAXTACHI_MASSIFS.map((m) => (
              <option key={m} value={m}>
                {tData(m)}
              </option>
            ))}
          </select>
          {ready && (
            <>
              <span className="text-xs tabular-nums text-slate-300">
                {t('{n} ta dala ({ha} ga)', { n: listed.length, ha: sumHa(listed) })}
              </span>
              <button type="button" onClick={download} disabled={listed.length === 0} className={`${BTN} sm:ml-auto`}>
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                Excel
              </button>
            </>
          )}
        </div>
      </div>

      {ready && (
        <div className="overflow-auto max-h-[460px] border-t border-line">
          <table className="w-full text-sm text-left">
            <thead className="bg-canvas text-xs text-slate-400 sticky top-0">
              <tr>
                <th className={TH}>{t('Fermer xo‘jaligi')}</th>
                <th className={TH}>{t('Maydon va ekin')}</th>
                {watered ? (
                  <>
                    <th className={TH}>{t('Boshlandi')}</th>
                    <th className={TH}>{t('Tugadi')}</th>
                    <th className={`${TH} text-right`}>{t('Berilgan suv')}</th>
                  </>
                ) : (
                  <th className={TH}>{t('Nechta suv ichgan')}</th>
                )}
                {!watered && <th className={TH}>{t('Oxirgi suv')}</th>}
                <th className={TH}>{t('Xodim')}</th>
                {watered && <th className={TH}>{t('Holati')}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {watered
                ? roundRows.map(({ row, irrigation }) => (
                    <tr key={row.farmer.id}>
                      <FarmCell row={row} />
                      <AreaCell row={row} />
                      <td className="py-2.5 px-4 whitespace-nowrap tabular-nums text-slate-300">
                        {irrigation ? time(irrigation.startMs) : '—'}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap tabular-nums text-slate-300">
                        {irrigation && state === 'done' ? time(irrigation.endMs) : '—'}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap tabular-nums text-right font-semibold text-slate-100">
                        {irrigation?.volumeM3 == null ? '—' : `≈${formatM3(irrigation.volumeM3)} ${t('m³')}`}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap text-slate-300">
                        {irrigation?.operatorName ? tName(irrigation.operatorName) : staffOf(row.farmer)}
                      </td>
                      <td className="py-2.5 px-4">
                        {irrigation?.state === 'paused' ? (
                          <Badge tone="amber">{t('To‘xtatilgan')}</Badge>
                        ) : (
                          <Badge tone={STATES[state].tone}>{t(STATES[state].label)}</Badge>
                        )}
                      </td>
                    </tr>
                  ))
                : dryRows.map((row) => (
                    <tr key={row.farmer.id}>
                      <FarmCell row={row} />
                      <AreaCell row={row} />
                      <td className="py-2.5 px-4 whitespace-nowrap tabular-nums text-slate-200">
                        {t('{n} ta suv', { n: row.count })}
                      </td>
                      <LastCell row={row} />
                      <td className="py-2.5 px-4 whitespace-nowrap text-slate-300">
                        {staffOf(row.farmer)}
                      </td>
                    </tr>
                  ))}
              {listed.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    {t('Bu ro‘yxatda dala yo‘q.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** When the field last got water, and how long ago that was. */
function LastCell({ row }: { row: FarmerIrrigation }) {
  if (row.farmer.status === 'open') {
    return (
      <td className="py-2.5 px-4 whitespace-nowrap">
        <Badge tone="sky">{t('hozir ochiq')}</Badge>
      </td>
    );
  }
  if (row.lastMs === null) {
    return <td className="py-2.5 px-4 whitespace-nowrap text-rose-400">{t('sug‘orish qaydi yo‘q')}</td>;
  }
  const days = daysSince(row.lastMs);
  return (
    <td className="py-2.5 px-4 whitespace-nowrap tabular-nums">
      <div className="text-slate-100">{time(row.lastMs)}</div>
      <div className={`text-xs font-medium ${days >= 10 ? 'text-rose-400' : days >= 7 ? 'text-amber-400' : 'text-slate-400'}`}>
        {days <= 0 ? t('Bugun') : t('{n} kun oldin', { n: days })}
      </div>
    </td>
  );
}
