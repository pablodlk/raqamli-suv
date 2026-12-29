import { FileSpreadsheet } from 'lucide-react';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { balanceTotals, lossNorm, lostLps, waterBalance } from '../lib/balance';
import { exportRowsXlsx } from '../lib/excelExport';
import { formatLps, formatM3, localDateIso } from '../lib/geo';
import { t, tData } from '../lib/i18n';
import type { HistoryPoint } from '../lib/serverSync';
import { lossByDay } from '../lib/usage';
import { BALANCE_LOOK } from './WaterBalanceCard';
import { Badge, BTN, CARD, TH } from './ui';

const DAY_MS = 86_400_000;

/** Unaccounted water of every control place: now, and in m³ for the last week. */
export function LossCard({ data, history, now }: { data: WorkspaceData; history: HistoryPoint[] | null; now: number }) {
  const canals = waterBalance(data.hydroposts, data.farmers, lossNorm(data.settings)).filter((r) => r.post.parentPostId);
  const days = lossByDay(history ?? []);
  const week = Array.from({ length: 7 }, (_, i) => localDateIso(new Date(now - i * DAY_MS)));
  const of = (postId: string, list: string[]) => list.reduce((s, day) => s + (days.get(day)?.[postId] ?? 0), 0);
  // Of the 90 canals only those with water now or a loss in the week
  const rows = canals.filter((r) => r.arrived > 0 || of(r.post.id, week) > 0);
  const totals = balanceTotals(rows);
  const ids = rows.map((r) => r.post.id);
  const all = (list: string[]) => ids.reduce((s, id) => s + of(id, list), 0);
  const periods = [[week[0]], [week[1]], week];
  const measured = rows.some((r) => r.arrived > 0) || all(week) > 0;

  const exportExcel = () =>
    exportRowsXlsx(
      'suv-yoqotish',
      'Topilmagan suv',
      rows.map((b) => ({
        [t('Kanal')]: tData(b.post.name),
        [`${t('Hozir')} (${t('l/s')})`]: lostLps(b),
        ...Object.fromEntries([...week].reverse().map((d) => [`${d} (${t('m³')})`, Math.round(of(b.post.id, [d]))])),
        [`${t('7 kun')} (${t('m³')})`]: Math.round(of(b.post.id, week)),
        [t('Holati')]: t(BALANCE_LOOK[b.state].label),
        [t('Sabab')]: b.state === 'explained' ? (b.post.lossReason ?? '') : '',
      }))
    );

  return (
    <div className={`${CARD} overflow-hidden`}>
      <div className="p-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">{t('Topilmagan suv (yo‘qotish)')}</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            {t('Kanalga ochilgan suv bilan berilgan suv orasidagi farq. m³ har soatlik yozuvdan taxminiy hisoblanadi')}
          </p>
        </div>
        {measured && (
          <button type="button" onClick={exportExcel} className={BTN}>
            <FileSpreadsheet className="w-3.5 h-3.5 text-sky-400" />
            Excel
          </button>
        )}
      </div>
      {!measured ? (
        <p className="px-4 pb-6 text-sm text-slate-400">
          {t('Kanallarga hali suv ochilmagan. Suv ochilgach, yo‘qotish shu yerda chiqadi.')}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-canvas text-xs text-slate-400">
              <tr>
                <th className={TH}>{t('Kanal')}</th>
                <th className={`${TH} text-right`}>{t('Hozir')}</th>
                <th className={`${TH} text-right`}>{t('Bugun')}</th>
                <th className={`${TH} text-right`}>{t('Kecha')}</th>
                <th className={`${TH} text-right`}>{t('7 kun')}</th>
                <th className={TH}>{t('Holati')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((b) => (
                <tr key={b.post.id}>
                  <td className="py-2.5 px-4 font-medium text-slate-100">{tData(b.post.name)}</td>
                  <td className="py-2.5 px-4 text-right tabular-nums whitespace-nowrap text-slate-200">
                    {b.arrived > 0 ? `${formatLps(lostLps(b))} ${t('l/s')}` : '—'}
                  </td>
                  {periods.map((list, i) => (
                    <td key={i} className="py-2.5 px-4 text-right tabular-nums whitespace-nowrap text-slate-200">
                      ≈{formatM3(of(b.post.id, list))} {t('m³')}
                    </td>
                  ))}
                  <td className="py-2.5 px-4">
                    <Badge tone={BALANCE_LOOK[b.state].tone}>{t(BALANCE_LOOK[b.state].label)}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-line font-semibold text-slate-50">
              <tr>
                <td className="py-3 px-4">{t('Jami')}</td>
                <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap">{formatLps(totals.lost)} {t('l/s')}</td>
                {periods.map((list, i) => (
                  <td key={i} className="py-3 px-4 text-right tabular-nums whitespace-nowrap">≈{formatM3(all(list))} {t('m³')}</td>
                ))}
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
