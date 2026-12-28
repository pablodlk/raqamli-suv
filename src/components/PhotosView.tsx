import { localDateIso } from '../lib/geo';
import { useState } from 'react';
import JSZip from 'jszip';
import { Download, Loader2, MapPin, X } from 'lucide-react';
import { PhotoPlace } from './PhotoPlace';
import type { PhotoProof } from '../types';
import type { WorkspaceData } from '../hooks/useWorkspaceData';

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
  const [selected, setSelected] = useState<PhotoProof | null>(null);
  const [zipping, setZipping] = useState(false);
  const [zipError, setZipError] = useState<string | null>(null);

  const [day, setDay] = useState('');
  const [massif, setMassif] = useState('');

  const filtered = data.photoProofs.filter((p) => {
    if (day && localDateIso(new Date(p.createdAt)) !== day) return false;
    if (massif && p.massif !== massif) return false;
    const q = globalSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      p.farmerName.toLowerCase().includes(q) ||
      p.operatorName.toLowerCase().includes(q) ||
      p.massif.toLowerCase().includes(q) ||
      p.reason.toLowerCase().includes(q)
    );
  });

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
            p.actionType === 'open' ? 'Ochildi' : p.actionType === 'pause' ? 'Pauza' : 'Yopildi',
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
      setZipError('ZIP arxiv yaratishda xatolik yuz berdi.');
    } finally {
      setZipping(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
        <span>Galereyadan yuklash bloklangan · Faqat jonli kamera foto-isbotlari</span>
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="date"
            aria-label="Kun"
            value={day}
            onChange={(e) => setDay(e.target.value)}
            className="h-9 px-2 rounded-lg bg-[#111827] border border-[#1E293B] text-slate-100"
          />
          <select
            aria-label="Massiv"
            value={massif}
            onChange={(e) => setMassif(e.target.value)}
            className="h-9 px-2 rounded-lg bg-[#111827] border border-[#1E293B] text-slate-100"
          >
            <option value="">Barcha massivlar</option>
            {[...new Set(data.photoProofs.map((p) => p.massif))].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
          <span className="font-mono tabular-nums text-slate-200">{filtered.length} ta rasm</span>
          {filtered.length > 0 && (
            <button
              type="button"
              disabled={zipping}
              onClick={() => void handleDownloadZip()}
              className="h-9 px-3.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5"
            >
              {zipping ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              {zipping ? 'Arxivlanmoqda...' : 'ZIP arxiv'}
            </button>
          )}
        </div>
      </div>

      {zipError && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {zipError}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-12 text-center text-sm text-slate-400">
          Hozircha jonli kamera foto-isbotlari yo‘q. Dala Planshet rejimidan rasmga olib saqlang.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setSelected(p)}
              className="bg-[#111827] border border-[#1E293B] hover:border-sky-500/50 rounded-xl overflow-hidden text-left transition-colors"
            >
              <img src={p.dataUrl} alt={p.reason} className="w-full h-44 object-cover bg-black" />
              <div className="p-3.5 space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-100 truncate">{p.farmerName}</span>
                  <span
                    className={`font-semibold shrink-0 ${
                      p.actionType === 'open'
                        ? 'text-emerald-400'
                        : p.actionType === 'pause'
                          ? 'text-amber-400'
                          : 'text-rose-400'
                    }`}
                  >
                    {p.actionType === 'open' ? 'OCHILDI' : p.actionType === 'pause' ? 'PAUZA' : 'YOPILDI'}
                  </span>
                </div>
                <div className="text-slate-400 truncate">{p.reason}</div>
                <div className="flex items-center gap-1 text-[11px] font-mono text-slate-500 pt-1">
                  <MapPin className="w-3 h-3 text-emerald-400" />
                  {p.lat.toFixed(4)}, {p.lng.toFixed(4)} · {p.capturedAtLabel}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {selected && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4">
          <div className="max-w-2xl w-full max-h-full overflow-y-auto bg-[#111827] border border-[#1E293B] rounded-xl">
            <div className="px-4 py-3 border-b border-[#1E293B] flex items-center justify-between">
              <div className="text-sm font-semibold text-slate-100">
                {selected.farmerName} · #{selected.tabletId}
              </div>
              <button type="button" onClick={() => setSelected(null)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <img src={selected.dataUrl} alt={selected.reason} className="w-full max-h-[50vh] object-contain bg-black" />
            <div className="p-4 text-xs text-slate-300 space-y-1">
              <div>{selected.reason}</div>
              <div className="font-mono text-slate-400">
                {selected.operatorName} · {selected.capturedAtLabel} · GPS {selected.lat.toFixed(5)}, {selected.lng.toFixed(5)} (±{selected.gpsAccuracy}m)
              </div>
            </div>
            <PhotoPlace
              proof={selected}
              farmer={data.farmers.find((f) => f.id === selected.farmerId)}
              settings={data.settings}
            />
          </div>
        </div>
      )}
    </div>
  );
}
