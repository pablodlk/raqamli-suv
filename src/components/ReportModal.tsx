import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from 'lucide-react';
import { formatCurrency, formatM3, formatUzTimestamp } from '../lib/geo';
import type { BillingInvoice, Farmer } from '../types';

interface ReportModalProps {
  title: string;
  summary: [string, string][];
  farmers: Farmer[];
  invoices: BillingInvoice[];
  onClose: () => void;
}

/** White, printable summary; the browser's print dialog saves it as PDF. */
export function ReportModal({ title, summary, farmers, invoices, onClose }: ReportModalProps) {
  useEffect(() => {
    document.body.classList.add('printing-report');
    return () => document.body.classList.remove('printing-report');
  }, []);
  const debt = new Map(invoices.map((i) => [i.farmerId, i.debtAmount]));

  return createPortal(
    <div className="fixed inset-0 z-[70] bg-black/80 p-4 overflow-y-auto print:static print:bg-white print:p-0">
      <div className="mx-auto max-w-3xl bg-white text-slate-900 rounded-2xl overflow-hidden print:max-w-none print:rounded-none">
        <div className="px-5 py-3 bg-[#0F172A] text-slate-100 flex items-center justify-between print:hidden">
          <span className="text-sm font-semibold">{title}</span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="h-9 px-3.5 rounded-lg bg-sky-500 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5"
            >
              <Printer className="w-4 h-4" />
              Chop etish / PDF
            </button>
            <button type="button" onClick={onClose} aria-label="Yopish" className="h-9 w-9 inline-flex items-center justify-center">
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
                <th className="py-1.5">Xo‘jalik</th>
                <th>Kontur</th>
                <th>Massiv</th>
                <th className="text-right">Sarf / limit, m³</th>
                <th className="text-right">Qarz</th>
              </tr>
            </thead>
            <tbody>
              {farmers.map((f) => (
                <tr key={f.id} className="border-b border-slate-200">
                  <td className="py-1.5">{f.farmName}</td>
                  <td>{f.contourNumber}</td>
                  <td>{f.massif}</td>
                  <td className="text-right font-mono">
                    {formatM3(f.usedM3)} / {formatM3(f.seasonalLimitM3)}
                  </td>
                  <td className="text-right font-mono">{formatCurrency(debt.get(f.id) ?? 0)}</td>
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
