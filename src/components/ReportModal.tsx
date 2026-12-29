import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from 'lucide-react';
import { formatM3, formatUzTimestamp } from '../lib/geo';
import { t, tData, tName } from '../lib/i18n';
import type { FarmerIrrigation } from '../lib/irrigation';

interface ReportModalProps {
  title: string;
  summary: [string, string][];
  rows: FarmerIrrigation[];
  onClose: () => void;
}

/** White, printable summary; the browser's print dialog saves it as PDF. */
export function ReportModal({ title, summary, rows, onClose }: ReportModalProps) {
  useEffect(() => {
    document.body.classList.add('printing-report');
    return () => document.body.classList.remove('printing-report');
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-[70] bg-black/80 p-4 overflow-y-auto print:static print:bg-white print:p-0">
      <div className="mx-auto max-w-3xl bg-white text-slate-900 rounded-2xl overflow-hidden print:max-w-none print:rounded-none">
        <div className="px-5 py-3 bg-panel text-slate-100 flex items-center justify-between print:hidden">
          <span className="text-sm font-semibold">{title}</span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="h-9 px-3.5 rounded-lg bg-sky-500 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5"
            >
              <Printer className="w-4 h-4" />
              {t('Chop etish / PDF')}
            </button>
            <button type="button" onClick={onClose} aria-label={t('Yopish')} className="h-9 w-9 inline-flex items-center justify-center">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="p-6 space-y-4 text-xs">
          <div className="flex justify-between border-b-2 border-slate-900 pb-3">
            <h2 className="text-lg font-bold">{title}</h2>
            <span className="font-mono">{formatUzTimestamp(new Date())}</span>
          </div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5">
            {summary.map(([label, value]) => (
              <div key={label} className="flex justify-between border-b border-slate-200 pb-1">
                <dt>{label}</dt>
                <dd className="font-mono font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
          <table className="w-full">
            <thead>
              <tr className="text-left border-b border-slate-400">
                <th className="py-1.5">{t('Xo‘jalik nomi')}</th>
                <th>{t('Kontur')}</th>
                <th>{t('Hudud')}</th>
                <th className="text-right">{t('Suv sarfi va limit')}, {t('m³')}</th>
                <th className="text-right">{t('Necha marta')}</th>
                <th className="text-right">{t('Oxirgi sug‘orish')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ farmer: f, count, seasonM3, lastMs }) => (
                <tr key={f.id} className="border-b border-slate-200">
                  <td className="py-1.5">{tName(f.farmName)}</td>
                  <td>{f.contourNumber}</td>
                  <td>{tData(f.massif)}</td>
                  <td className="text-right font-mono">
                    {formatM3(seasonM3)} / {formatM3(f.seasonalLimitM3)}
                  </td>
                  <td className="text-right font-mono">{count}</td>
                  <td className="text-right font-mono">
                    {lastMs ? formatUzTimestamp(new Date(lastMs)).slice(0, 10) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>,
    document.body
  );
}
