import { Fragment, useCallback, useState } from 'react';
import { ChevronDown, ChevronUp, FileSpreadsheet } from 'lucide-react';
import { usePolledJson } from '../hooks/usePolledJson';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { canalUse, sumUse, type CanalUse } from '../lib/canalLog';
import { haText } from '../lib/fieldText';
import { formatLps, formatM3, formatUzTimestamp, localDateIso } from '../lib/geo';
import { t, tData, tName, type TextKey } from '../lib/i18n';
import { fetchCanalLog } from '../lib/serverSync';
import { downloadOffice, styledWorkbook } from '../lib/styledXlsx';
import type { CanalLogKind } from '../types';
import { BTN, CARD, Meter, SELECT, Segments, TH } from './ui';

const DAY = 86_400_000;
type Period = 'today' | 'week' | 'month' | 'all' | 'dates';

export const LOG_LABEL: Record<CanalLogKind, TextKey> = {
  open: 'Ochildi',
  change: 'O‘zgartirildi',
  pause: 'To‘xtatildi',
  close: 'Yopildi',
};

const startOfDay = (iso: string) => new Date(`${iso}T00:00:00`).getTime();
const hours = (seconds: number) => Math.round((seconds / 3600) * 10) / 10;

export interface Chief {
  uid: string;
  name: string;
}

/** How much water a head of canals let in over a period, canal by canal, and which farmers it was given to. */
export function CanalReportCard({ data, chief, chiefs, onChief }: { data: WorkspaceData; chief: string; chiefs: Chief[]; onChief: (uid: string) => void }) {
  const [period, setPeriod] = useState<Period>('month');
  const today = localDateIso();
  const [fromDay, setFromDay] = useState(today);
  const [toDay, setToDay] = useState(today);
  const [openId, setOpenId] = useState('');

  const from =
    period === 'today'
      ? startOfDay(today)
      : period === 'week'
        ? startOfDay(today) - 6 * DAY
        : period === 'month'
          ? startOfDay(today) - 29 * DAY
          : period === 'dates'
            ? startOfDay(fromDay || today)
            : 0;
  // A new record of any canal is a reason to load again at once
  const stamp = data.hydroposts.reduce((s, h) => (h.canalNo && (h.measuredAt ?? '') > s ? h.measuredAt! : s), '');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(() => fetchCanalLog(from), [from, stamp]);
  const log = usePolledJson(load, 60_000);

  const to = period === 'dates' ? Math.min(Date.now(), startOfDay(toDay || today) + DAY) : Date.now();
  const all = canalUse(log ?? [], from, to);
  const rows = all.filter((r) => !chief || r.chiefUid === chief);
  const sum = sumUse(rows);
  const most = Math.max(1, ...rows.map((r) => r.m3));
  const byId = new Map(data.farmers.map((f) => [f.id, f]));
  const post = new Map(data.hydroposts.map((h) => [h.id, h]));
  const nowLps = (r: CanalUse) => {
    const p = post.get(r.canalId);
    return p && p.responsibleUid === r.chiefUid ? p.flowRateLps : 0;
  };
  const farmersOf = (r: CanalUse) => [...r.farmers].sort((a, b) => b[1] - a[1]);
  const farmerName = (id: string) => tName(byId.get(id)?.name ?? t('O‘chirilgan fermer'));
  const own = data.hydroposts.filter((h) => h.canalNo && (!chief || h.responsibleUid === chief)).length;
  const chiefName = tName(chiefs.find((c) => c.uid === chief)?.name ?? '');
  const day = (ms: number) => formatUzTimestamp(new Date(ms));
  const first = log?.reduce((s, e) => (s && s < e.at ? s : e.at), '') ?? '';
  const periodText = `${day(from || Date.parse(first || new Date().toISOString()))} – ${day(to)}`;

  const exportExcel = () => {
    const title = `${t('Kanallarga ochilgan suv')}${chief ? `: ${chiefName}` : ''}`;
    const note = `${periodText} · ${t('Hajm suv oqimi va vaqtdan hisoblangan, taxminiy')}`;
    const kept = new Set(rows.map((r) => `${r.canalId}|${r.chiefUid}`));
    const records = (log ?? [])
      .filter((e) => kept.has(`${e.canalId}|${e.chiefUid}`) && Date.parse(e.at) >= from && Date.parse(e.at) <= to)
      .sort((a, b) => b.at.localeCompare(a.at));
    void downloadOffice(
      styledWorkbook([
        {
          name: t('Kanallar'),
          title,
          note,
          columns: [
            { head: t('Kanal'), width: 14, kind: 'text' },
            { head: t('Kanal boshlig‘i'), width: 26, kind: 'text' },
            { head: `${t('Hozir ochiq')}, ${t('l/s')}`, width: 14, kind: 'dec' },
            { head: t('Necha marta ochildi'), width: 14, kind: 'int' },
            { head: `${t('Suv oqqan vaqt')}, ${t('soat')}`, width: 14, kind: 'dec' },
            { head: `${t('Jami suv')}, ${t('m³')}`, width: 16, kind: 'int' },
            { head: `${t('Aholiga')}, ${t('m³')}`, width: 16, kind: 'int' },
            { head: `${t('Fermerlarga')}, ${t('m³')}`, width: 16, kind: 'int' },
          ],
          rows: rows.map((r) => [
            t('{n}-kanal', { n: r.canalNo }),
            tName(r.chiefName) || t('Belgilanmagan'),
            nowLps(r),
            r.openings,
            hours(r.seconds),
            Math.round(r.m3),
            Math.round(r.populationM3),
            Math.round(r.m3 - r.populationM3),
          ]),
          total: [
            t('Jami'),
            '',
            rows.reduce((s, r) => s + nowLps(r), 0),
            rows.reduce((s, r) => s + r.openings, 0),
            hours(rows.reduce((s, r) => s + r.seconds, 0)),
            Math.round(sum.m3),
            Math.round(sum.populationM3),
            Math.round(sum.m3 - sum.populationM3),
          ],
        },
        {
          name: t('Fermerlar'),
          title: `${title}. ${t('Fermerlarga ajratilgan')}`,
          note,
          columns: [
            { head: t('Kanal'), width: 14, kind: 'text' },
            { head: t('Fermer'), width: 34, kind: 'text' },
            { head: t('Kontur raqami'), width: 16, kind: 'center' },
            { head: t('Kanal boshlig‘i'), width: 26, kind: 'text' },
            { head: `${t('Ajratilgan suv')}, ${t('m³')}`, width: 18, kind: 'int' },
          ],
          rows: rows.flatMap((r) =>
            farmersOf(r).map(([id, m3]) => [
              t('{n}-kanal', { n: r.canalNo }),
              farmerName(id),
              byId.get(id)?.contourNumber ?? '',
              tName(r.chiefName),
              Math.round(m3),
            ])
          ),
        },
        {
          name: t('Yozuvlar'),
          title: `${title}. ${t('Ochish va yopish yozuvlari')}`,
          note,
          columns: [
            { head: t('Vaqti'), width: 20, kind: 'center' },
            { head: t('Kanal'), width: 14, kind: 'text' },
            { head: t('Amal'), width: 18, kind: 'text' },
            { head: `${t('Suv')}, ${t('l/s')}`, width: 12, kind: 'dec' },
            { head: `${t('Aholiga')}, ${t('l/s')}`, width: 12, kind: 'dec' },
            { head: t('Kanal boshlig‘i'), width: 26, kind: 'text' },
          ],
          rows: records.map((e) => [formatUzTimestamp(new Date(e.at)), t('{n}-kanal', { n: e.canalNo }), t(LOG_LABEL[e.kind]), e.flowRateLps, e.populationLps, tName(e.chiefName)]),
        },
      ]),
      'kanal-boshliqlari',
      'xlsx'
    );
  };

  const tiles: [TextKey, string, string][] = [
    ['Suv ochilgan kanallar', `${sum.canals}`, `/ ${own}`],
    ['Jami ochilgan suv', `≈${formatM3(sum.m3)}`, t('m³')],
    ['Aholiga', `≈${formatM3(sum.populationM3)}`, t('m³')],
    ['Fermerlarga', `≈${formatM3(sum.m3 - sum.populationM3)}`, t('m³')],
  ];

  return (
    <div className={`${CARD} min-w-0 overflow-hidden`}>
      <div className="p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">{t('Kanal boshliqlari qancha suv ochdi')}</h3>
            <p className="text-xs text-slate-400 mt-0.5">{t('Hajm suv oqimi va vaqtdan hisoblangan, taxminiy')}</p>
          </div>
          <button type="button" disabled={rows.length === 0} onClick={exportExcel} className={BTN}>
            <FileSpreadsheet className="w-3.5 h-3.5 text-sky-400" />
            {t('Excel yuklab olish')}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <select value={chief} onChange={(e) => onChief(e.target.value)} aria-label={t('Kanal boshlig‘i')} className={SELECT}>
            <option value="">{t('Barcha boshliqlar')}</option>
            {chiefs.map((c) => (
              <option key={c.uid} value={c.uid}>{tName(c.name)}</option>
            ))}
          </select>
          <Segments
            value={period}
            onChange={setPeriod}
            items={[
              { id: 'today', label: t('Bugun') },
              { id: 'week', label: t('7 kun') },
              { id: 'month', label: t('30 kun') },
              { id: 'all', label: t('Hamma vaqt') },
              { id: 'dates', label: t('Sana tanlash') },
            ]}
          />
          {period === 'dates' && (
            <span className="inline-flex items-center gap-2 text-xs text-slate-400">
              <input type="date" max={today} value={fromDay} onChange={(e) => setFromDay(e.target.value)} aria-label={t('Qaysi kundan')} className={SELECT} />
              –
              <input type="date" min={fromDay} max={today} value={toDay} onChange={(e) => setToDay(e.target.value)} aria-label={t('Qaysi kungacha')} className={SELECT} />
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-2">
          {tiles.map(([label, value, unit]) => (
            <div key={label} className="rounded-lg bg-canvas border border-line p-3">
              <div className="text-xs text-slate-400">{t(label)}</div>
              <div className="text-xl font-bold tabular-nums text-slate-50">
                {value} <span className="text-xs font-medium text-slate-400">{unit}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-canvas text-xs text-slate-400">
            <tr>
              <th className={TH}>{t('Kanal')}</th>
              <th className={`${TH} text-right`}>{t('Hozir ochiq')}</th>
              <th className={`${TH} text-right`}>{t('Necha marta ochildi')}</th>
              <th className={`${TH} text-right`}>{t('Suv oqqan vaqt')}</th>
              <th className={`${TH} text-right`}>{t('Jami suv')}</th>
              <th className={`${TH} text-right`}>{t('Aholiga')}</th>
              <th className={`${TH} text-right`}>{t('Fermerlarga')}</th>
              <th className={TH} />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => {
              const key = `${r.canalId}|${r.chiefUid}`;
              const open = openId === key;
              const Icon = open ? ChevronUp : ChevronDown;
              return (
                <Fragment key={key}>
                  <tr onClick={() => setOpenId(open ? '' : key)} className="cursor-pointer hover:bg-elevated/50">
                    <td className="py-3 px-4">
                      <button type="button" aria-expanded={open} className="text-left font-medium text-slate-100">{t('{n}-kanal', { n: r.canalNo })}</button>
                      <div className="text-xs text-slate-400">{tName(r.chiefName) || t('Belgilanmagan')}</div>
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap text-sky-400">{nowLps(r) > 0 ? `${formatLps(nowLps(r))} ${t('l/s')}` : '—'}</td>
                    <td className="py-3 px-4 text-right tabular-nums text-slate-200">{r.openings || '—'}</td>
                    <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap text-slate-200">{hours(r.seconds)} {t('soat')}</td>
                    <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap min-w-32">
                      <strong className="text-slate-50">≈{formatM3(r.m3)} {t('m³')}</strong>
                      <div className="mt-1.5"><Meter pct={(r.m3 / most) * 100} tone="sky" /></div>
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap text-slate-200">≈{formatM3(r.populationM3)} {t('m³')}</td>
                    <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap text-slate-200">≈{formatM3(r.m3 - r.populationM3)} {t('m³')}</td>
                    <td className="py-3 px-4"><Icon className="w-4 h-4 text-slate-400" /></td>
                  </tr>
                  {open && (
                    <tr className="bg-canvas">
                      <td colSpan={8} className="px-4 py-3">
                        <div className="text-xs text-slate-400 mb-1">{t('Shu kanaldan fermerlarga ajratilgan')}</div>
                        <ul className="divide-y divide-line">
                          {farmersOf(r).map(([id, m3]) => (
                            <li key={id} className="py-2 flex items-center justify-between gap-3">
                              <span className="text-slate-100">
                                {farmerName(id)}{' '}
                                <span className="text-xs text-slate-400">{byId.has(id) && `${byId.get(id)!.contourNumber} · ${haText(byId.get(id)!.areaHa)} · ${tData(byId.get(id)!.cropType)}`}</span>
                              </span>
                              <strong className="tabular-nums whitespace-nowrap text-slate-50">≈{formatM3(m3)} {t('m³')}</strong>
                            </li>
                          ))}
                          {r.farmers.size === 0 && <li className="py-2 text-slate-400">{t('Fermer tanlanmagan.')}</li>}
                        </ul>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="py-8 text-center text-slate-400">{log ? t('Bu vaqtda suv ochilmagan.') : t('Yuklanmoqda...')}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="px-4 py-3 border-t border-line text-xs text-slate-400">
        {t('Tarix shu dastur yangilangan kundan yig‘iladi. Birinchi yozuv')}: <span className="tabular-nums">{first ? formatUzTimestamp(new Date(first)) : '—'}</span>
      </p>
    </div>
  );
}
