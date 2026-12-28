import { useEffect, useState } from 'react';
import { MapPin, Printer, X } from 'lucide-react';
import QRCode from 'qrcode';
import { formatCropSplitSummary, getCropWaterNormM3PerHa } from '../lib/crops';
import { formatCurrency, formatM3, formatUzTimestamp } from '../lib/geo';
import type { BillingInvoice, Farmer, PhotoProof, WaterAction } from '../types';

interface FarmerPassportModalProps {
  farmer: Farmer;
  invoice?: BillingInvoice | null;
  actions: WaterAction[];
  latestPhoto?: PhotoProof | null;
  onClose: () => void;
}

const ACTION_UZ: Record<WaterAction['actionType'], string> = {
  open: 'Suv ochildi',
  pause: 'To‘xtatildi (pauza)',
  close: 'Suv yopildi',
};

export function FarmerPassportModal({
  farmer,
  invoice,
  actions,
  latestPhoto,
  onClose,
}: FarmerPassportModalProps) {
  const [qr, setQr] = useState('');
  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(`SUV:${farmer.id}`, { width: 220, margin: 1 }).then((url) => {
      if (active) setQr(url);
    });
    return () => {
      active = false;
    };
  }, [farmer.id]);
  const pct =
    farmer.seasonalLimitM3 > 0
      ? Math.min(100, Math.round((farmer.usedM3 / farmer.seasonalLimitM3) * 100))
      : 0;
  const remaining = Math.max(0, farmer.seasonalLimitM3 - farmer.usedM3);
  const norm = getCropWaterNormM3PerHa(farmer.cropType);

  return (
    <div className="fixed inset-0 z-[70] bg-black/80 flex items-center justify-center p-4 overflow-y-auto print:static print:bg-white print:p-0 print:block">
      <div className="w-full max-w-2xl bg-white text-slate-900 rounded-2xl shadow-2xl overflow-hidden print:max-w-none print:rounded-none print:shadow-none">
        <div className="px-5 py-3 bg-[#0F172A] text-slate-100 flex items-center justify-between gap-2 print:hidden">
          <span className="text-sm font-semibold">
            Fermer pasporti — {farmer.contourNumber}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="h-9 px-3.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5"
            >
              <Printer className="w-4 h-4" />
              Chop etish / PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-9 w-9 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center justify-center"
              aria-label="Yopish"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 sm:p-8 space-y-5 text-sm print:p-6">
          <div className="border-b-2 border-slate-900 pb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-xs uppercase tracking-wider font-semibold text-slate-500">
                Samarqand viloyati · Paxtachi tumani
              </div>
              <h2 className="text-xl font-bold text-slate-950 mt-0.5">
                FERMER SUV PASPORTI
              </h2>
              <div className="text-xs text-slate-600 mt-1">
                {farmer.farmName} · Kontur:{' '}
                <strong className="font-mono">{farmer.contourNumber}</strong>
              </div>
            </div>
            {qr && (
              <div className="text-center text-[10px] text-slate-500">
                <img src={qr} alt="Dala QR-kodi" className="w-24 h-24" />
                Shlyuz QR-kodi
              </div>
            )}
            <div className="text-right text-xs text-slate-600 font-mono">
              <div>{formatUzTimestamp(new Date())}</div>
              <div className="mt-1 font-sans font-bold text-slate-900">
                {farmer.status === 'open'
                  ? 'OCHIQ'
                  : farmer.status === 'paused'
                    ? 'PAUZADA'
                    : farmer.status === 'over_limit'
                      ? 'LIMITDAN OSHDI'
                      : 'YOPILGAN'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div className="font-bold text-slate-900 uppercase tracking-wide text-[11px]">
                Asosiy ma’lumotlar
              </div>
              <div>
                <span className="text-slate-500">Fermer:</span>{' '}
                <strong>{farmer.name}</strong>
              </div>
              <div>
                <span className="text-slate-500">Massiv:</span> {farmer.massif}
              </div>
              <div>
                <span className="text-slate-500">Maydon:</span>{' '}
                <strong className="font-mono">{farmer.areaHa} ga</strong>
              </div>
              <div>
                <span className="text-slate-500">Ekinlar:</span>{' '}
                {formatCropSplitSummary(farmer)}
              </div>
              <div>
                <span className="text-slate-500">Ekin me’yori:</span>{' '}
                <span className="font-mono">{formatM3(norm)} m³/ga</span>
              </div>
              <div>
                <span className="text-slate-500">Mas’ul suvchi:</span>{' '}
                {farmer.assignedOperatorName || '—'} (#{farmer.assignedTabletId})
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="font-bold text-slate-900 uppercase tracking-wide text-[11px]">
                Suv limiti va sarfi
              </div>
              <div className="space-y-1 font-mono">
                <div className="flex justify-between">
                  <span className="font-sans text-slate-500">Mavsumiy limit:</span>
                  <span>{formatM3(farmer.seasonalLimitM3)} m³</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-sans text-slate-500">Sarflangan:</span>
                  <strong>{formatM3(farmer.usedM3)} m³ ({pct}%)</strong>
                </div>
                <div className="flex justify-between">
                  <span className="font-sans text-slate-500">Qoldiq limit:</span>
                  <span className="text-emerald-700 font-semibold">{formatM3(remaining)} m³</span>
                </div>
                {invoice && (
                  <>
                    <div className="border-t border-slate-200 my-1.5" />
                    <div className="flex justify-between">
                      <span className="font-sans text-slate-500">Hisoblangan:</span>
                      <span>{formatCurrency(invoice.totalAmount)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-sans text-slate-500">Qarzdorlik:</span>
                      <strong className={invoice.debtAmount > 0 ? 'text-rose-700' : 'text-emerald-700'}>
                        {formatCurrency(invoice.debtAmount)}
                      </strong>
                    </div>
                  </>
                )}
              </div>
              <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className={`h-full rounded-full ${
                    pct >= 100 ? 'bg-rose-600' : pct >= 85 ? 'bg-amber-500' : 'bg-sky-600'
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-900 uppercase tracking-wide">
              Oxirgi sug‘orish harakatlari
            </div>
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 text-left border-b border-slate-200">
                    <th className="py-2 px-3 font-semibold">Sana</th>
                    <th className="py-2 px-3 font-semibold">Amal / Sabab</th>
                    <th className="py-2 px-3 font-semibold">Xodim</th>
                    <th className="py-2 px-3 font-semibold text-right">Hajm</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {actions.slice(0, 6).map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 px-3 font-mono whitespace-nowrap text-slate-600">
                        {formatUzTimestamp(new Date(a.createdAt))}
                      </td>
                      <td className="py-2 px-3">
                        <strong className="text-slate-900">{ACTION_UZ[a.actionType]}</strong>
                        <div className="text-slate-500">{a.reason}</div>
                      </td>
                      <td className="py-2 px-3 text-slate-700">{a.operatorName}</td>
                      <td className="py-2 px-3 text-right font-mono">{formatM3(a.volumeM3)} m³</td>
                    </tr>
                  ))}
                  {actions.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-4 text-center text-slate-500">
                        Harakatlar hali qayd etilmagan.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-900 inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-sky-600" />
                GPS koordinata va foto-tasdiq
              </span>
              <span className="font-mono text-slate-600">
                {latestPhoto
                  ? `${latestPhoto.lat.toFixed(5)}, ${latestPhoto.lng.toFixed(5)} · ${latestPhoto.capturedAtLabel}`
                  : `${farmer.lat.toFixed(5)}, ${farmer.lng.toFixed(5)}`}
              </span>
            </div>
            {latestPhoto && (
              <img
                src={latestPhoto.dataUrl}
                alt="Dala foto-isboti"
                className="w-full max-h-48 object-cover rounded-lg border border-slate-300"
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
