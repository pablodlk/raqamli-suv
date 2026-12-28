import { useState } from 'react';
import { FileSpreadsheet, FileText, MapPin, Printer, Send, X } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatCropSplitSummary } from '../lib/crops';
import { patchDocRecord, recordAuditLog } from '../lib/dataOps';
import { exportBillingXlsx } from '../lib/excelExport';
import { formatCurrency, formatM3, formatUzTimestamp } from '../lib/geo';
import { sendTelegramAlert } from '../lib/serverSync';
import type { BillingInvoice } from '../types';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { useAuth } from './AuthProvider';

interface BillingViewProps {
  data: WorkspaceData;
}

export function BillingView({ data }: BillingViewProps) {
  const { profile, isDispatcherOrAdmin, isLocalSession } = useAuth();
  const [receiptInv, setReceiptInv] = useState<BillingInvoice | null>(null);
  const [alertStatus, setAlertStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [sendingAlert, setSendingAlert] = useState(false);

  const totalBilled = data.invoices.reduce((s, i) => s + i.totalAmount, 0);
  const totalPaid = data.invoices.reduce((s, i) => s + i.paidAmount, 0);
  const totalDebt = data.invoices.reduce((s, i) => s + i.debtAmount, 0);
  const overVolume = data.invoices.reduce((s, i) => s + i.overLimitM3, 0);
  const debtors = data.invoices.filter((i) => i.debtAmount > 0);

  const massifSummary = Array.from(
    data.invoices.reduce((acc, inv) => {
      const prev = acc.get(inv.massif) ?? { name: inv.massif, hisoblangan: 0, tolangan: 0 };
      prev.hisoblangan += Math.round((inv.totalAmount / 1000000) * 10) / 10;
      prev.tolangan += Math.round((inv.paidAmount / 1000000) * 10) / 10;
      acc.set(inv.massif, prev);
      return acc;
    }, new Map<string, { name: string; hisoblangan: number; tolangan: number }>())
  ).map(([, v]) => v);

  const markPaid = async (inv: BillingInvoice) => {
    await patchDocRecord(isLocalSession, 'billingInvoices', inv.id, {
      paidAmount: inv.totalAmount,
      debtAmount: 0,
      status: 'paid',
      updatedAt: new Date().toISOString(),
    });
    await recordAuditLog(
      isLocalSession,
      profile,
      'TO‘LOV',
      `billingInvoices/${inv.id}`,
      `${inv.farmerName} (${inv.contourNumber}) to‘liq to‘landi: ${formatCurrency(inv.totalAmount)}`
    );
    setAlertStatus({ ok: true, text: `${inv.farmerName} to‘lovi qayd etildi.` });
  };

  const remindDebtor = async (inv: BillingInvoice) => {
    setSendingAlert(true);
    setAlertStatus(null);
    try {
      const text = `💳 Qarzdorlik eslatmasi: ${inv.farmerName} (${inv.farmName}, ${inv.contourNumber})\nQarz: ${formatCurrency(inv.debtAmount)}\nOrtiqcha sarf: ${formatM3(inv.overLimitM3)} m³`;
      const res = await sendTelegramAlert(text, data.settings.telegramGroupId);
      setAlertStatus({ ok: res.ok, text: res.message });
      await recordAuditLog(
        isLocalSession,
        profile,
        'QARZ_ESLATMA',
        inv.contourNumber,
        `${inv.farmerName} ga qarz eslatmasi (${formatCurrency(inv.debtAmount)})`
      );
    } finally {
      setSendingAlert(false);
    }
  };

  const remindAllDebtors = async () => {
    if (debtors.length === 0) return;
    setSendingAlert(true);
    setAlertStatus(null);
    try {
      const lines = debtors
        .slice(0, 12)
        .map((d, idx) => `${idx + 1}. ${d.farmerName} (${d.contourNumber}) — ${formatCurrency(d.debtAmount)}`);
      const text = `💳 Umumiy qarzdorlik eslatmasi (${debtors.length} ta xo‘jalik, jami ${formatCurrency(totalDebt)}):\n${lines.join('\n')}`;
      const res = await sendTelegramAlert(text, data.settings.telegramGroupId);
      setAlertStatus({ ok: res.ok, text: res.message });
      await recordAuditLog(
        isLocalSession,
        profile,
        'QARZ_ESLATMA',
        'all_debtors',
        `${debtors.length} ta qarzdorga umumiy eslatma yuborildi`
      );
    } finally {
      setSendingAlert(false);
    }
  };

  const receiptFarmer = receiptInv
    ? data.farmers.find((f) => f.id === receiptInv.farmerId) ?? null
    : null;
  const receiptPhoto = receiptInv
    ? data.photoProofs
        .filter((p) => p.farmerId === receiptInv.farmerId)
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))[0] ?? null
    : null;

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="space-y-5 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-100">Sarf va Billing hisobi</h2>
          <div className="flex flex-wrap items-center gap-2">
            {isDispatcherOrAdmin && debtors.length > 0 && (
              <button
                type="button"
                disabled={sendingAlert}
                onClick={() => void remindAllDebtors()}
                className="h-9 px-3.5 rounded-lg bg-[#111827] hover:bg-[#172033] border border-[#1E293B] text-amber-300 font-medium text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                Qarz eslatmasi ({debtors.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => exportBillingXlsx(data.invoices)}
              className="h-9 px-3.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Hisob-kitob (.xlsx)
            </button>
          </div>
        </div>
        {alertStatus && (
          <div
            className={`px-3.5 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 ${
              alertStatus.ok
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
            }`}
          >
            <span>{alertStatus.text}</span>
            <button type="button" onClick={() => setAlertStatus(null)}>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
            <div className="text-xs text-slate-400">Jami hisoblangan</div>
            <div className="text-lg font-bold font-mono tabular-nums mt-1">{formatCurrency(totalBilled)}</div>
          </div>
          <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
            <div className="text-xs text-slate-400">To‘langan summa</div>
            <div className="text-lg font-bold font-mono tabular-nums text-emerald-400 mt-1">{formatCurrency(totalPaid)}</div>
          </div>
          <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
            <div className="text-xs text-slate-400">Qarzdorlik</div>
            <div className="text-lg font-bold font-mono tabular-nums text-rose-400 mt-1">{formatCurrency(totalDebt)}</div>
          </div>
          <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
            <div className="text-xs text-slate-400">Limitdan oshgan hajm (1.5x)</div>
            <div className="text-lg font-bold font-mono tabular-nums text-amber-400 mt-1">{formatM3(overVolume)} m³</div>
          </div>
        </div>

        {massifSummary.length > 0 && (
          <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-slate-100">Hududlar bo‘yicha to‘lovlar (mln so‘m)</div>
              <div className="text-xs font-mono text-slate-400">
                Tarif: {data.settings.baseTariff} / {data.settings.overLimitTariff} so‘m/m³
              </div>
            </div>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={massifSummary}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                  <XAxis dataKey="name" stroke="#64748B" fontSize={12} />
                  <YAxis stroke="#64748B" fontSize={12} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      borderColor: '#1E293B',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="hisoblangan" name="Hisoblangan" fill="#0EA5E9" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="tolangan" name="To‘langan" fill="#10B981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        <div className="bg-[#111827] border border-[#1E293B] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-slate-400 border-b border-[#1E293B] text-left">
                  <th className="py-2.5 px-4 font-medium">Fermer</th>
                  <th className="py-2.5 px-4 font-medium text-right">Hajm</th>
                  <th className="py-2.5 px-4 font-medium text-right">Jami summa</th>
                  <th className="py-2.5 px-4 font-medium text-right">Qarz</th>
                  <th className="py-2.5 px-4 font-medium">Holat</th>
                  <th className="py-2.5 px-4 font-medium text-right">Amal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]">
                {data.invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-[#172033]/50">
                    <td className="py-3 px-4">
                      <div className="text-slate-100 font-medium">{inv.farmerName}</div>
                      <div className="text-xs text-slate-500">{inv.farmName} · {inv.contourNumber}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs">
                      <div className="text-slate-200">{formatM3(inv.volumeM3)} m³</div>
                      {inv.overLimitM3 > 0 && (
                        <div className="text-amber-400">+{formatM3(inv.overLimitM3)} ortiq</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-200">
                      {formatCurrency(inv.totalAmount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-rose-400">
                      {formatCurrency(inv.debtAmount)}
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold">
                      <span
                        className={
                          inv.status === 'paid'
                            ? 'text-emerald-400'
                            : inv.status === 'partial'
                              ? 'text-amber-400'
                              : 'text-rose-400'
                        }
                      >
                        {inv.status === 'paid'
                          ? 'TO‘LANGAN'
                          : inv.status === 'partial'
                            ? 'QISMAN'
                            : 'QARZDOR'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => setReceiptInv(inv)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-sky-400 hover:text-sky-300"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          Dalolatnoma
                        </button>
                        {inv.debtAmount > 0 && isDispatcherOrAdmin && (
                          <>
                            <button
                              type="button"
                              disabled={sendingAlert}
                              onClick={() => void remindDebtor(inv)}
                              className="text-xs text-amber-400 hover:text-amber-300 font-medium inline-flex items-center gap-1"
                              title="Telegramga eslatma yuborish"
                            >
                              <Send className="w-3 h-3" />
                              Eslatma
                            </button>
                            <button
                              type="button"
                              onClick={() => void markPaid(inv)}
                              className="text-xs text-emerald-400 hover:text-emerald-300 font-semibold"
                            >
                              To‘landi
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {data.invoices.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                      Hisob-fakturalar mavjud emas.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Printable PDF Dalolatnoma Modal */}
      {receiptInv && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 overflow-y-auto print:static print:bg-white print:p-0 print:block">
          <div className="w-full max-w-2xl bg-white text-slate-900 rounded-2xl shadow-2xl overflow-hidden print:max-w-none print:rounded-none print:shadow-none">
            {/* Screen action bar */}
            <div className="px-5 py-3 bg-[#0F172A] text-slate-100 flex items-center justify-between gap-2 print:hidden">
              <span className="text-sm font-bold">Dalolatnoma — {receiptInv.contourNumber}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="h-9 px-3.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5"
                >
                  <Printer className="w-4 h-4" />
                  Chop etish / PDF
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptInv(null)}
                  className="h-9 w-9 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center justify-center"
                  aria-label="Yopish"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* A4 printable receipt body */}
            <div className="p-6 sm:p-8 space-y-5 text-sm print:p-6">
              <div className="border-b-2 border-slate-900 pb-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-xs uppercase tracking-wider font-semibold text-slate-500">
                    Samarqand viloyati · Paxtachi tumani
                  </div>
                  <h2 className="text-xl font-bold text-slate-950 mt-0.5">
                    SUV YETKAZIB BERISH DALOLATNOMASI
                  </h2>
                  <div className="text-xs text-slate-600 mt-1">
                    Hujjat №: <span className="font-mono font-bold">{receiptInv.id}</span> · Davr: {receiptInv.periodLabel}
                  </div>
                </div>
                <div className="text-right text-xs text-slate-600 font-mono">
                  <div>{formatUzTimestamp(new Date())}</div>
                  <div className="mt-1 font-bold text-slate-900">
                    {receiptInv.status === 'paid'
                      ? 'TO‘LANGAN'
                      : receiptInv.status === 'partial'
                        ? 'QISMAN TO‘LANGAN'
                        : 'QARZDORLIK MAVJUD'}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <div className="font-bold text-slate-900 uppercase tracking-wide text-[11px]">
                    Fermer xo‘jaligi
                  </div>
                  <div><span className="text-slate-500">Rahbar:</span> <strong>{receiptInv.farmerName}</strong></div>
                  <div><span className="text-slate-500">Xo‘jalik:</span> {receiptInv.farmName}</div>
                  <div><span className="text-slate-500">Massiv / Kontur:</span> {receiptInv.massif} · <strong>{receiptInv.contourNumber}</strong></div>
                  {receiptFarmer && (
                    <div>
                      <span className="text-slate-500">Maydon / Ekin:</span> {receiptFarmer.areaHa} ga ({formatCropSplitSummary(receiptFarmer)})
                    </div>
                  )}
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 font-mono">
                  <div className="font-sans font-bold text-slate-900 uppercase tracking-wide text-[11px]">
                    Suv va hisob-kitob
                  </div>
                  <div className="flex justify-between"><span className="text-slate-500 font-sans">Berilgan hajm:</span> <strong>{formatM3(receiptInv.volumeM3)} m³</strong></div>
                  <div className="flex justify-between"><span className="text-slate-500 font-sans">Mavsumiy limit:</span> <span>{formatM3(receiptInv.limitM3)} m³</span></div>
                  <div className="flex justify-between"><span className="text-slate-500 font-sans">Limitdan ortiq:</span> <span className="font-bold">{formatM3(receiptInv.overLimitM3)} m³</span></div>
                  <div className="flex justify-between"><span className="text-slate-500 font-sans">Tarif (asosiy / ortiq):</span> <span>{receiptInv.baseTariff} / {receiptInv.overTariff}</span></div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-300 overflow-hidden">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 text-left border-b border-slate-300">
                      <th className="py-2 px-3 font-bold">Ko‘rsatkich</th>
                      <th className="py-2 px-3 font-bold text-right">Summa</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 font-mono">
                    <tr>
                      <td className="py-2 px-3 font-sans">Jami hisoblangan summa</td>
                      <td className="py-2 px-3 text-right font-bold">{formatCurrency(receiptInv.totalAmount)}</td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 font-sans">To‘langan summa</td>
                      <td className="py-2 px-3 text-right text-emerald-700 font-bold">{formatCurrency(receiptInv.paidAmount)}</td>
                    </tr>
                    <tr className="bg-slate-50">
                      <td className="py-2.5 px-3 font-sans font-bold text-slate-950">Qoldiq qarzdorlik</td>
                      <td className="py-2.5 px-3 text-right font-bold text-rose-700">{formatCurrency(receiptInv.debtAmount)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Latest Photo & GPS verification */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-900 inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-sky-600" />
                    GPS va Foto-isbot
                  </span>
                  <span className="font-mono text-slate-600">
                    {receiptPhoto
                      ? `${receiptPhoto.lat.toFixed(5)}, ${receiptPhoto.lng.toFixed(5)} · ${receiptPhoto.capturedAtLabel}`
                      : receiptFarmer
                        ? `${receiptFarmer.lat.toFixed(5)}, ${receiptFarmer.lng.toFixed(5)}`
                        : '—'}
                  </span>
                </div>
                {receiptPhoto ? (
                  <img
                    src={receiptPhoto.dataUrl}
                    alt="Dala foto-isboti"
                    className="w-full max-h-56 object-cover rounded-lg border border-slate-300"
                  />
                ) : (
                  <div className="text-xs text-slate-500 py-2">
                    Ushbu dala uchun kamera foto-isboti hali biriktirilmagan.
                  </div>
                )}
              </div>

              {/* Signature block */}
              <div className="grid grid-cols-3 gap-4 pt-6 text-xs text-slate-700">
                <div className="border-t border-slate-400 pt-2">
                  <div className="font-bold text-slate-900">Dispetcher</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">Imzo / Sana</div>
                </div>
                <div className="border-t border-slate-400 pt-2">
                  <div className="font-bold text-slate-900">Dala xodimi (suvchi)</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {receiptFarmer?.assignedOperatorName || 'Imzo / Sana'}
                  </div>
                </div>
                <div className="border-t border-slate-400 pt-2">
                  <div className="font-bold text-slate-900">Fermer</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{receiptInv.farmerName}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
