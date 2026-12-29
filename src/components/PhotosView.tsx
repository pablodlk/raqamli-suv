import { useCallback, useMemo, useState } from 'react';
import JSZip from 'jszip';
import { Camera, CheckCircle2, Download, Loader2, MapPin, TriangleAlert } from 'lucide-react';
import { distanceToField, formatM3, formatUzTimestamp, localDateIso } from '../lib/geo';
import { t, tData, tName, useLang } from '../lib/i18n';
import { ACTION_LOOK, hasPosition } from '../lib/photoPoints';
import type { ActionType, Farmer, PhotoProof } from '../types';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { DistrictMap } from './DistrictMap';
import type { MapLabel } from './LeafletMap';
import { PhotoPlace } from './PhotoPlace';
import { Badge, BTN_PRIMARY, CARD, Modal, SectionHead, SELECT, type Tone } from './ui';

const ACTION_TONE: Record<ActionType, Tone> = { open: 'emerald', pause: 'amber', close: 'rose', measure: 'sky' };
const ACTION_COLOR: Record<ActionType, string> = { open: '#10B981', pause: '#F59E0B', close: '#F43F5E', measure: '#0EA5E9' };
const PAGE = 12;
const placeName = (p: PhotoProof) => (p.canalId ? tData(p.farmerName) : tName(p.farmerName));
const placeKey = (p: PhotoProof) => p.canalId || p.farmerId;

interface PhotosViewProps {
  data: WorkspaceData;
  globalSearch: string;
}

function safeFilePart(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) || 'foto';
}

function csvCell(v: unknown): string {
  const s = String(v ?? '').replace(/"/g, '""');
  return `"${s}"`;
}

export function PhotosView({ data, globalSearch }: PhotosViewProps) {
  const lang = useLang();
  const [selected, setSelected] = useState<PhotoProof | null>(null);
  const [zipping, setZipping] = useState(false);
  const [zipError, setZipError] = useState<string | null>(null);
  const [day, setDay] = useState('');
  const [massif, setMassif] = useState('');
  const [action, setAction] = useState<ActionType | ''>('');
  const [limit, setLimit] = useState(PAGE);

  const farmerById = useMemo(() => new Map(data.farmers.map((f) => [f.id, f])), [data.farmers]);
  const filtered = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return data.photoProofs
      .filter((p) => {
        if (day && localDateIso(new Date(p.createdAt)) !== day) return false;
        if (massif && p.massif !== massif) return false;
        if (action && p.actionType !== action) return false;
        return !q || `${p.farmerName} ${p.operatorName} ${p.massif} ${p.reason}`.toLowerCase().includes(q);
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [action, data.photoProofs, day, globalSearch, massif]);

  /** Metres from the field when that is further than allowed, otherwise 0. */
  const strayMeters = (p: PhotoProof): number => {
    const farmer = farmerById.get(p.farmerId);
    if (!farmer || !hasPosition(p)) return 0;
    const meters = distanceToField(p.lat, p.lng, farmer);
    return meters > (data.settings.geofenceMaxMeters || 500) ? meters : 0;
  };

  // One marker per field, its newest photo: older ones would lie on the same spot
  const labels = useMemo<MapLabel[]>(() => {
    const newest = new Map<string, PhotoProof>();
    for (const p of filtered) if (hasPosition(p) && !newest.has(placeKey(p))) newest.set(placeKey(p), p);
    return [...newest.values()].map((p) => ({
      id: p.id,
      at: { lat: p.lat, lng: p.lng },
      lines: [`${formatUzTimestamp(new Date(p.createdAt)).replace(/\.\d{4},/, '')} · ${placeName(p)}`],
      color: ACTION_COLOR[p.actionType],
      camera: true,
      onClick: () => setSelected(p),
    }));
  }, [filtered, lang]);
  const lastAction = useMemo(() => {
    const m = new Map<string, ActionType>();
    for (const p of filtered) if (!m.has(p.farmerId)) m.set(p.farmerId, p.actionType);
    return m;
  }, [filtered]);
  const colorOf = useCallback(
    (f: Farmer) => {
      const last = lastAction.get(f.id);
      return last ? ACTION_COLOR[last] : null;
    },
    [lastAction]
  );

  const handleDownloadZip = async () => {
    if (filtered.length === 0 || zipping) return;
    setZipping(true);
    setZipError(null);
    try {
      const zip = new JSZip();
      const rows: string[] = [
        ['Fayl', 'Fermer', 'Massiv', 'Xodim', 'Planshet', 'Amal', 'Sabab', 'Sana', 'Lat', 'Lng', 'Aniqlik(m)']
          .map(csvCell)
          .join(','),
      ];

      for (let i = 0; i < filtered.length; i++) {
        const p = filtered[i];
        const ext = p.dataUrl.startsWith('data:image/png') ? 'png' : 'jpg';
        const fileName = `${String(i + 1).padStart(2, '0')}_${safeFilePart(p.farmerName)}_${safeFilePart(p.actionType)}.${ext}`;
        try {
          const resp = await fetch(p.dataUrl);
          if (resp.ok) {
            const blob = await resp.blob();
            zip.file(fileName, blob);
          }
        } catch {
          // Skip unreadable image entry
        }
        rows.push(
          [
            fileName,
            p.farmerName,
            p.massif,
            p.operatorName,
            p.tabletId,
            ACTION_LOOK[p.actionType].label,
            p.reason,
            p.capturedAtLabel,
            p.lat.toFixed(5),
            p.lng.toFixed(5),
            p.gpsAccuracy,
          ]
            .map(csvCell)
            .join(',')
        );
      }

      // UTF-8 BOM so Excel opens Uzbek letters cleanly
      zip.file('foto_hisobot.csv', '\uFEFF' + rows.join('\r\n'));

      const outBlob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(outBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `foto_isbotlar_${localDateIso()}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setZipError(t('ZIP arxiv yaratishda xatolik yuz berdi.'));
    } finally {
      setZipping(false);
    }
  };

  const change = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setLimit(PAGE);
  };

  return (
    <div className="max-w-[1840px] mx-auto space-y-5">
      <SectionHead
        title={t('Dala ko‘zgusi')}
        note={t('Suv ochilgan joylarning rasmlari va GPS xaritasi. Rasm faqat planshet kamerasidan olinadi, galereyadan yuklab bo‘lmaydi')}
      >
        <input
          type="date"
          aria-label={t('Kun')}
          value={day}
          onChange={(e) => change(setDay)(e.target.value)}
          className={SELECT}
        />
        <select aria-label={t('Hudud')} value={massif} onChange={(e) => change(setMassif)(e.target.value)} className={SELECT}>
          <option value="">{t('Barcha massivlar')}</option>
          {[...new Set(data.photoProofs.map((p) => p.massif))].sort().map((m) => (
            <option key={m} value={m}>
              {tData(m)}
            </option>
          ))}
        </select>
        <select
          aria-label={t('Amal turi')}
          value={action}
          onChange={(e) => change(setAction)(e.target.value as ActionType | '')}
          className={SELECT}
        >
          <option value="">{t('Barcha amallar')}</option>
          {(['open', 'pause', 'close', 'measure'] as const).map((a) => (
            <option key={a} value={a}>
              {t(ACTION_LOOK[a].label)}
            </option>
          ))}
        </select>
        {filtered.length > 0 && (
          <button type="button" disabled={zipping} onClick={() => void handleDownloadZip()} className={BTN_PRIMARY}>
            {zipping ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            {zipping ? t('Yuklanmoqda...') : t('Foto-arxiv (ZIP)')}
          </button>
        )}
      </SectionHead>

      {zipError && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-sm text-rose-400">{zipError}</div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
        <div className={`${CARD} p-4 min-w-0 xl:sticky xl:top-0`}>
          <DistrictMap
            title={t('Rasm olingan joylar')}
            note={t('Har bir dalaning eng yangi rasmi')}
            farmers={data.farmers}
            colorOf={colorOf}
            waterActions={data.waterActions}
            labels={labels}
            heightClass="h-[420px] xl:h-[600px]"
          />
        </div>

        <div className={`${CARD} p-4 space-y-3 min-w-0`}>
          <h3 className="text-sm font-semibold text-slate-100">
            {t('Foto-isbotlar')} <span className="tabular-nums text-slate-400">({filtered.length})</span>
          </h3>
          {filtered.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-400 space-y-2">
              <Camera className="w-7 h-7 mx-auto" />
              <p>{t('Rasm topilmadi. Rasmlar planshetda suv ochilganda yoki yopilganda olinadi.')}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filtered.slice(0, limit).map((p) => {
                const stray = strayMeters(p);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelected(p)}
                    className="bg-canvas border border-line hover:border-sky-500/50 rounded-lg overflow-hidden text-left transition-colors"
                  >
                    <div className="relative">
                      <img src={p.dataUrl} alt={tData(p.reason)} loading="lazy" className="w-full h-36 object-cover bg-black" />
                      {/* Drawn sample pictures were not taken by a camera and must not claim so */}
                      {!p.id.startsWith('demo_') && (
                        <span className="absolute left-2 top-2 px-1.5 py-0.5 rounded bg-rose-600 text-[11px] font-bold uppercase text-white">
                          {t('Jonli kamera')}
                        </span>
                      )}
                    </div>
                    <div className="p-3 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-100 truncate">{placeName(p)}</span>
                        <Badge tone={ACTION_TONE[p.actionType]}>{t(ACTION_LOOK[p.actionType].label)}</Badge>
                      </div>
                      <div className="text-slate-300 truncate">
                        {tName(p.operatorName)} · #{p.tabletId}
                      </div>
                      <div className="text-slate-400 truncate">{tData(p.reason)}</div>
                      <div className="flex items-center gap-1 tabular-nums text-slate-400">
                        <MapPin className="w-3 h-3 shrink-0" />
                        {hasPosition(p) ? `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}` : t('GPS yo‘q')} · {p.capturedAtLabel}
                      </div>
                      <div className={`flex items-center gap-1 font-medium ${stray ? 'text-amber-400' : hasPosition(p) ? 'text-emerald-400' : 'text-slate-400'}`}>
                        {stray || !hasPosition(p) ? <TriangleAlert className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                        {stray
                          ? t('Daladan {n} m uzoqda', { n: formatM3(stray) })
                          : hasPosition(p)
                            ? t(p.canalId ? 'Rasm joyi GPS bilan yozilgan' : 'Joyi tasdiqlandi')
                            : t('Rasm olinganda GPS aniqlanmagan')}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          {filtered.length > limit && (
            <button
              type="button"
              onClick={() => setLimit((n) => n + PAGE)}
              className="w-full h-10 rounded-lg border border-line text-sm text-slate-300 hover:border-sky-500/50"
            >
              {t('Yana ko‘rsatish')} ({filtered.length - limit})
            </button>
          )}
        </div>
      </div>

      {selected && (
        <Modal
          wide
          title={placeName(selected)}
          note={`${tName(selected.operatorName)} (#${selected.tabletId}) · ${selected.capturedAtLabel}`}
          onClose={() => setSelected(null)}
        >
          <img
            src={selected.dataUrl}
            alt={tData(selected.reason)}
            className="w-full max-h-[50vh] object-contain bg-black rounded-lg"
          />
          <div className="text-sm text-slate-300">
            {tData(selected.reason)}
            {hasPosition(selected) && (
              <div className="text-xs tabular-nums text-slate-400">
                GPS {selected.lat.toFixed(5)}, {selected.lng.toFixed(5)} (±{selected.gpsAccuracy} m)
              </div>
            )}
          </div>
          <PhotoPlace proof={selected} farmer={farmerById.get(selected.farmerId)} settings={data.settings} />
        </Modal>
      )}
    </div>
  );
}
