import { useEffect, useState } from 'react';
import { MapPin, Printer, X } from 'lucide-react';
import QRCode from 'qrcode';
import { hasPlace } from '../lib/geo';
import { farmNameOf, haText, limitText, staffOf, tabletTag } from '../lib/fieldText';
import { getCropWaterNormM3PerHa, normalizeFarmerPlots, shortCropLabel } from '../lib/crops';
import { formatM3, formatUzTimestamp } from '../lib/geo';
import { t, tData, tName } from '../lib/i18n';
import { summarizeIrrigation } from '../lib/irrigation';
import type { Farmer, PhotoProof, WaterAction } from '../types';

interface FarmerPassportModalProps {
  farmer: Farmer;
  actions: WaterAction[];
  latestPhoto?: PhotoProof | null;
  onClose: () => void;
}

export function FarmerPassportModal({
  farmer,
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
  const summary = summarizeIrrigation([farmer], actions, 'season')[0];
  const usedM3 = summary.seasonM3;
  const pct =
    farmer.seasonalLimitM3 > 0
      ? Math.round((usedM3 / farmer.seasonalLimitM3) * 100)
      : 0;
  const remaining = Math.max(0, farmer.seasonalLimitM3 - usedM3);
  const norm = getCropWaterNormM3PerHa(farmer.cropType);

  return (
    <div className="fixed inset-0 z-[70] bg-black/80 flex items-start justify-center p-4 overflow-y-auto print:static print:bg-white print:p-0 print:block">
      <div className="w-full max-w-2xl bg-white text-slate-900 rounded-2xl shadow-2xl overflow-hidden print:max-w-none print:rounded-none print:shadow-none">
        <div className="px-5 py-3 bg-panel text-slate-100 flex items-center justify-between gap-2 print:hidden">
          <span className="text-sm font-semibold">
            {t('Fermer pasporti')} — {farmer.contourNumber}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="h-9 px-3.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5"
            >
              <Printer className="w-4 h-4" />
              {t('Chop etish / PDF')}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-9 w-9 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center justify-center"
              aria-label={t('Yopish')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 sm:p-8 space-y-5 text-sm print:p-6">
          <div className="border-b-2 border-slate-900 pb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-xs uppercase tracking-wider font-semibold text-slate-500">
                {t('Samarqand viloyati, Paxtachi tumani')}
              </div>
              <h2 className="text-xl uppercase font-bold text-slate-950 mt-0.5">
                {t('Fermer suv pasporti')}
              </h2>
              <div className="text-xs text-slate-600 mt-1">
                {farmNameOf(farmer)}{t(/^#F-\d+$/.test(farmer.contourNumber) ? 'Ro‘yxat raqami' : 'Kontur')}:{' '}
                <strong className="font-mono">{farmer.contourNumber}</strong>
              </div>
            </div>
            {qr && (
              <div className="text-center text-[10px] text-slate-500">
                <img src={qr} alt={t('Shlyuz QR-kodi')} className="w-24 h-24" />
                {t('Shlyuz QR-kodi')}
              </div>
            )}
            <div className="text-right text-xs text-slate-600 font-mono">
              <div>{formatUzTimestamp(new Date())}</div>
              <div className="mt-1 font-sans uppercase font-bold text-slate-900">
                {farmer.status === 'open'
                  ? t('Ochiq')
                  : farmer.status === 'paused'
                    ? t('To‘xtatilgan')
                    : farmer.status === 'over_limit'
                      ? t('Limitdan oshgan')
                      : t('Yopilgan')}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div className="font-bold text-slate-900 uppercase tracking-wide text-[11px]">
                {t('Asosiy ma’lumotlar')}
              </div>
              <div>
                <span className="text-slate-500">{t('Fermer')}:</span>{' '}
                <strong>{tName(farmer.name)}</strong>
              </div>
              <div>
                <span className="text-slate-500">{t('Hudud')}:</span> {tData(farmer.massif)}
              </div>
              <div>
                <span className="text-slate-500">{t('Maydon')}:</span>{' '}
                <strong className="font-mono">{haText(farmer.areaHa)}</strong>
              </div>
              <div>
                <span className="text-slate-500">{t('Ekinlar')}:</span>{' '}
                {normalizeFarmerPlots(farmer)
                  .map((p) => `${tData(shortCropLabel(p.cropType))} (${haText(p.areaHa)})`)
                  .join(', ')}
              </div>
              <div>
                <span className="text-slate-500">{t('Ekin me’yori')}:</span>{' '}
                <span className="font-mono">{farmer.areaHa > 0 ? `${formatM3(norm)} ${t('m³/ga')}` : '—'}</span>
              </div>
              <div>
                <span className="text-slate-500">{t('Mas’ul xodim')}:</span>{' '}
                {staffOf(farmer)}{tabletTag(farmer.assignedTabletId)}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="font-bold text-slate-900 uppercase tracking-wide text-[11px]">
                {t('Suv limiti va sarfi')}
              </div>
              <div className="space-y-1 font-mono">
                <div className="flex justify-between">
                  <span className="font-sans text-slate-500">{t('Mavsumiy limit')}:</span>
                  <span>{limitText(farmer.seasonalLimitM3)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-sans text-slate-500">{t('Sarflangan')}:</span>
                  <strong>{formatM3(usedM3)} {t('m³')}{farmer.seasonalLimitM3 > 0 && ` (${pct}%)`}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="font-sans text-slate-500">{t('Qoldiq limit')}:</span>
                  <span className="text-emerald-700 font-semibold">{farmer.seasonalLimitM3 > 0 ? `${formatM3(remaining)} ${t('m³')}` : '—'}</span>
                </div>
              </div>
              <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className={`h-full rounded-full ${
                    pct >= 100 ? 'bg-rose-600' : pct >= 85 ? 'bg-amber-500' : 'bg-sky-600'
                  }`}
                  style={{ width: `${Math.min(100, pct)}%` }}
                />
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-900 uppercase tracking-wide">
              {t('Sug‘orishlar soni: {n}', { n: summary.count })}
            </div>
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 text-left border-b border-slate-200">
                    <th className="py-2 px-3 font-semibold">{t('Boshlandi')}</th>
                    <th className="py-2 px-3 font-semibold">{t('Tugadi va sabab')}</th>
                    <th className="py-2 px-3 font-semibold">{t('Xodim')}</th>
                    <th className="py-2 px-3 font-semibold text-right">{t('Sarflangan')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {summary.irrigations.slice(0, 8).map((i) => (
                    <tr key={i.startMs}>
                      <td className="py-2 px-3 font-mono whitespace-nowrap text-slate-600">
                        {formatUzTimestamp(new Date(i.startMs))}
                      </td>
                      <td className="py-2 px-3">
                        <strong className="text-slate-900">
                          {i.state === 'done'
                            ? formatUzTimestamp(new Date(i.endMs))
                            : i.state === 'paused'
                              ? t('Pauzada')
                              : t('Hozir ochiq')}
                        </strong>
                        <div className="text-slate-500">{tData(i.reason)}</div>
                      </td>
                      <td className="py-2 px-3 text-slate-700">{tName(i.operatorName)}</td>
                      <td className="py-2 px-3 text-right font-mono">
                        {i.volumeM3 === null ? '—' : `${formatM3(i.volumeM3)} ${t('m³')}`}
                      </td>
                    </tr>
                  ))}
                  {summary.irrigations.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-4 text-center text-slate-500">
                        {t('Hali sug‘orilmagan.')}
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
                {t('GPS koordinata va foto-tasdiq')}
              </span>
              <span className="font-mono text-slate-600">
                {latestPhoto
                  ? `${latestPhoto.lat.toFixed(5)}, ${latestPhoto.lng.toFixed(5)} · ${latestPhoto.capturedAtLabel}`
                  : hasPlace(farmer) ? `${farmer.lat.toFixed(5)}, ${farmer.lng.toFixed(5)}` : '—'}
              </span>
            </div>
            {latestPhoto && (
              <img
                src={latestPhoto.dataUrl}
                alt={t('Foto-isbotlar')}
                className="w-full max-h-48 object-cover rounded-lg border border-slate-300"
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
