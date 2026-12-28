import { useMemo, useState, type FormEvent } from 'react';
import { Edit3, Plus, Trash2, X } from 'lucide-react';
import { deleteDocRecord, patchDocRecord, saveDocRecord } from '../lib/dataOps';
import {
  CROP_CATEGORIES,
  PAXTACHI_MASSIFS,
  calculateSuggestedLimitM3,
  getCropColor,
  getCropWaterNormM3PerHa,
  normalizeFarmerPlots,
  shortCropLabel,
} from '../lib/crops';
import { PAXTACHI_FARMLAND_CONTOURS, type PaxtachiFarmlandContour } from '../lib/paxtachiContours';
import { isInsidePaxtachi } from '../lib/paxtachiBoundary';
import { formatM3 } from '../lib/geo';
import type { CropPlot, Farmer } from '../types';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { useAuth } from './AuthProvider';
import { FarmerEditModal } from './FarmerEditModal';
import { FieldContourMap, PaxtachiFieldsMap } from './FieldContourMap';

interface FarmersViewProps {
  data: WorkspaceData;
  globalSearch: string;
  isOnline?: boolean;
}

function makePlotId(): string {
  return `plot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export function FarmersView({ data, globalSearch, isOnline = true }: FarmersViewProps) {
  const { profile, isAdmin, isDispatcherOrAdmin, isLocalSession } = useAuth();
  const [massifFilter, setMassifFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [listTab, setListTab] = useState<'farmers' | 'free_contours'>('farmers');
  const [contourQuery, setContourQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>('');
  const [selectedPlotId, setSelectedPlotId] = useState<string>('');
  const [adding, setAdding] = useState(false);
  const [editingFarmer, setEditingFarmer] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const [deleting, setDeleting] = useState(false);

  // Add farmer state
  const [assignedContour, setAssignedContour] = useState<PaxtachiFarmlandContour | null>(null);
  const [name, setName] = useState('');
  const [farmName, setFarmName] = useState('');
  const [contour, setContour] = useState('');
  const [massif, setMassif] = useState(PAXTACHI_MASSIFS[0]);
  const [areaHa, setAreaHa] = useState('12');
  const [cropType, setCropType] = useState('Paxta');
  const [limitM3, setLimitM3] = useState('25000');
  const [operatorUid, setOperatorUid] = useState('');
  const [saving, setSaving] = useState(false);

  const operators = useMemo(
    () => data.operators.filter((u) => u.role === 'operator'),
    [data.operators]
  );

  // Unassigned Paxtachi farmland contours (matches map filter)
  const freeContours = useMemo(() => {
    const usedCodes = new Set(
      data.farmers.map((f) => f.contourNumber.trim().toLowerCase().replace(/^#/, ''))
    );
    const q = (contourQuery || globalSearch).trim().toLowerCase();
    return PAXTACHI_FARMLAND_CONTOURS.filter((c) => {
      if (!isInsidePaxtachi(c.center.lat, c.center.lng)) return false;
      const codeNorm = c.code.trim().toLowerCase().replace(/^#/, '');
      if (usedCodes.has(codeNorm)) return false;
      const nearFarmer = data.farmers.some(
        (f) =>
          Math.abs(f.lat - c.center.lat) < 0.0005 &&
          Math.abs(f.lng - c.center.lng) < 0.0005
      );
      if (nearFarmer) return false;
      if (!q) return true;
      return (
        c.code.toLowerCase().includes(q) ||
        String(c.ha).includes(q)
      );
    }).sort((a, b) => b.ha - a.ha);
  }, [data.farmers, contourQuery, globalSearch]);

  // Edit crop splits modal state
  const [editingSplits, setEditingSplits] = useState(false);
  const [draftPlots, setDraftPlots] = useState<CropPlot[]>([]);
  const [splitError, setSplitError] = useState<string | null>(null);
  const [savingSplits, setSavingSplits] = useState(false);

  const selected = useMemo(
    () => (selectedId ? data.farmers.find((f) => f.id === selectedId) ?? null : null),
    [data.farmers, selectedId]
  );

  const massifs = useMemo(
    () => Array.from(new Set(data.farmers.map((f) => f.massif))).sort(),
    [data.farmers]
  );

  const filtered = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return data.farmers.filter((f) => {
      if (massifFilter !== 'all' && f.massif !== massifFilter) return false;
      if (statusFilter !== 'all' && f.status !== statusFilter) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        f.farmName.toLowerCase().includes(q) ||
        f.contourNumber.toLowerCase().includes(q) ||
        f.massif.toLowerCase().includes(q)
      );
    });
  }, [data.farmers, massifFilter, statusFilter, globalSearch]);

  const totalArea = data.farmers.reduce((s, f) => s + (f.areaHa || 0), 0);
  const overLimitCount = data.farmers.filter(
    (f) => f.usedM3 > f.seasonalLimitM3 || f.status === 'over_limit'
  ).length;

  const openSplitEditor = (farmer: Farmer) => {
    setDraftPlots(
      normalizeFarmerPlots(farmer).map((p, idx) => ({
        ...p,
        id: p.id || makePlotId(),
        color: p.color || getCropColor(p.cropType, idx),
      }))
    );
    setSplitError(null);
    setEditingSplits(true);
  };

  const addDraftPlotRow = () => {
    if (!selected || draftPlots.length >= 10) return;
    const used = draftPlots.reduce((s, p) => s + (Number(p.areaHa) || 0), 0);
    const remaining = Math.max(0.5, Math.round((selected.areaHa - used) * 10) / 10);
    const nextCrop = draftPlots.some((p) => p.cropType === 'Paxta') ? 'G‘alla (Bug‘doy)' : 'Paxta';
    setDraftPlots((prev) => [
      ...prev,
      {
        id: makePlotId(),
        cropType: nextCrop,
        areaHa: remaining,
        color: getCropColor(nextCrop, prev.length),
      },
    ]);
    setSplitError(null);
  };

  const splitEqually = () => {
    if (!selected || draftPlots.length === 0) return;
    const count = draftPlots.length;
    const each = Math.floor((selected.areaHa / count) * 10) / 10;
    const remainder = Math.round((selected.areaHa - each * count) * 10) / 10;
    setDraftPlots((prev) =>
      prev.map((p, idx) => ({
        ...p,
        areaHa: idx === 0 ? Math.round((each + remainder) * 10) / 10 : each,
      }))
    );
    setSplitError(null);
  };

  const saveSplits = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const cleaned = draftPlots
      .map((p, idx) => ({
        id: p.id || makePlotId(),
        cropType: p.cropType.trim().slice(0, 60),
        areaHa: Math.round((Number(p.areaHa) || 0) * 10) / 10,
        color: getCropColor(p.cropType, idx),
      }))
      .filter((p) => p.cropType.length > 0 && p.areaHa > 0);

    if (cleaned.length === 0) {
      setSplitError('Kamida bitta ekin bo‘lagini kiriting.');
      return;
    }

    const sumHa = cleaned.reduce((s, p) => s + p.areaHa, 0);
    if (sumHa > selected.areaHa + 0.05) {
      setSplitError(
        `Jami ekin maydoni (${sumHa.toFixed(1)} ga) dala o‘lchamidan (${selected.areaHa} ga) oshib ketdi.`
      );
      return;
    }

    const dominant = [...cleaned].sort((a, b) => b.areaHa - a.areaHa)[0];
    setSavingSplits(true);
    setSplitError(null);
    try {
      await patchDocRecord(isLocalSession, 'farmers', selected.id, {
        cropPlots: cleaned,
        cropType: dominant.cropType,
        updatedAt: new Date().toISOString(),
      });
      setSelectedPlotId(cleaned[0].id);
      setEditingSplits(false);
    } catch (err) {
      setSplitError(err instanceof Error ? err.message : 'Saqlashda xatolik');
    } finally {
      setSavingSplits(false);
    }
  };

  const handleAssignContour = (c: PaxtachiFarmlandContour) => {
    setAssignedContour(c);
    setContour(c.code);
    setAreaHa(String(c.ha));
    setLimitM3(String(calculateSuggestedLimitM3([{ id: 'tmp', cropType, areaHa: c.ha }], c.ha)));
    // Pick nearest existing farmer's massif as smart default
    let nearestMassif: string = PAXTACHI_MASSIFS[0];
    let bestDist = Infinity;
    for (const f of data.farmers) {
      const d = Math.hypot(f.lat - c.center.lat, f.lng - c.center.lng);
      if (d < bestDist) {
        bestDist = d;
        nearestMassif = f.massif;
      }
    }
    setMassif(nearestMassif);
    setOperatorUid(operators[0]?.uid ?? profile?.uid ?? '');
    setName('');
    setFarmName('');
    setAdding(true);
  };

  const closeAddModal = () => {
    setAdding(false);
    setAssignedContour(null);
  };

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    const now = new Date().toISOString();
    const id = `farm_${Date.now()}`;
    const safeArea = Math.max(0.1, Number(areaHa) || 1);
    const chosenOp = operators.find((u) => u.uid === operatorUid) ?? profile;
    try {
      const fallbackContour =
        PAXTACHI_FARMLAND_CONTOURS[
          data.farmers.length % PAXTACHI_FARMLAND_CONTOURS.length
        ];
      const targetContour = assignedContour ?? fallbackContour;
      await saveDocRecord(isLocalSession, 'farmers', id, {
        name: name.trim(),
        farmName: farmName.trim(),
        contourNumber: contour.startsWith('#') ? contour.trim() : `#${contour.trim()}`,
        massif,
        areaHa: safeArea,
        cropType,
        cropPlots: [
          {
            id: makePlotId(),
            cropType,
            areaHa: safeArea,
            color: getCropColor(cropType, 0),
          },
        ],
        assignedOperatorUid: chosenOp.uid,
        assignedOperatorName: chosenOp.displayName,
        assignedTabletId: chosenOp.tabletId || profile.tabletId,
        seasonalLimitM3: Math.max(100, Number(limitM3) || 20000),
        usedM3: 0,
        todayUsedM3: 0,
        flowRateLps: 0,
        status: 'closed',
        sessionStartMs: 0,
        accumulatedSeconds: 0,
        lastReason: '',
        lat: targetContour ? targetContour.center.lat : 40.053658,
        lng: targetContour ? targetContour.center.lng : 65.637634,
        polygonPoints: targetContour ? targetContour.points : undefined,
        createdAt: now,
        updatedAt: now,
      });
      setAdding(false);
      setAssignedContour(null);
      setName('');
      setFarmName('');
      setContour('');
      setListTab('farmers');
      setSelectedId(id);
    } finally {
      setSaving(false);
    }
  };

  const draftTotalHa = draftPlots.reduce((s, p) => s + (Number(p.areaHa) || 0), 0);
  const draftOver = selected ? draftTotalHa > selected.areaHa + 0.05 : false;

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={massifFilter}
            onChange={(e) => setMassifFilter(e.target.value)}
            className="h-9 px-3 rounded-lg bg-[#111827] border border-[#1E293B] text-xs text-slate-200 focus:outline-none focus:border-sky-500"
          >
            <option value="all">Barcha massivlar</option>
            {massifs.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 px-3 rounded-lg bg-[#111827] border border-[#1E293B] text-xs text-slate-200 focus:outline-none focus:border-sky-500"
          >
            <option value="all">Barcha holatlar</option>
            <option value="open">Ochiq</option>
            <option value="paused">To‘xtatilgan</option>
            <option value="closed">Yopilgan</option>
            <option value="over_limit">Limitdan oshgan</option>
          </select>
        </div>

        {isDispatcherOrAdmin && (
          <button
            type="button"
            onClick={() => {
              setAssignedContour(null);
              setOperatorUid(operators[0]?.uid ?? profile?.uid ?? '');
              setAdding(true);
            }}
            className="h-9 px-3.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Yangi fermer
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Jami fermerlar</div>
          <div className="text-xl font-bold font-mono tabular-nums mt-1">{data.farmers.length}</div>
        </div>
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Faol sug‘orishda</div>
          <div className="text-xl font-bold font-mono tabular-nums text-emerald-400 mt-1">
            {data.farmers.filter((f) => f.status === 'open').length}
          </div>
        </div>
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Limitdan oshgan</div>
          <div className="text-xl font-bold font-mono tabular-nums text-rose-400 mt-1">
            {overLimitCount}
          </div>
        </div>
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Umumiy maydon</div>
          <div className="text-xl font-bold font-mono tabular-nums mt-1">
            {totalArea.toFixed(1)} ga
          </div>
        </div>
      </div>

      {/* District-wide Paxtachi satellite map when drawer is closed */}
      {!selected && (
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <PaxtachiFieldsMap
            farmers={filtered}
            selectedFarmerId={selectedId}
            onSelectFarmer={(id) => {
              setSelectedId(id);
              setSelectedPlotId('');
              setConfirmDeleteId('');
            }}
            onAssignContour={isDispatcherOrAdmin ? handleAssignContour : undefined}
            heightClass="h-[340px]"
            isOnline={isOnline}
          />
        </div>
      )}

      {/* List tab switcher: Active Farmers vs Free Paxtachi Contours */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-[#111827] border border-[#1E293B] p-1 gap-1">
          <button
            type="button"
            onClick={() => setListTab('farmers')}
            className={`h-9 px-3.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
              listTab === 'farmers'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-300 hover:bg-[#172033]'
            }`}
          >
            Faol fermerlar ({filtered.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setListTab('free_contours');
              setSelectedId('');
            }}
            className={`h-9 px-3.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
              listTab === 'free_contours'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-slate-300 hover:bg-[#172033]'
            }`}
          >
            Bo‘sh konturlar ({freeContours.length})
          </button>
        </div>

        {listTab === 'free_contours' && (
          <input
            type="text"
            value={contourQuery}
            onChange={(e) => setContourQuery(e.target.value)}
            placeholder="Kontur raqami yoki gektar..."
            className="h-9 px-3 rounded-lg bg-[#111827] border border-[#1E293B] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
          />
        )}
      </div>

      {listTab === 'free_contours' ? (
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl overflow-hidden">
          <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-[#111827] z-10">
                <tr className="text-xs text-slate-400 border-b border-[#1E293B] text-left">
                  <th className="py-2.5 px-4 font-medium">Kontur</th>
                  <th className="py-2.5 px-4 font-medium text-right">Maydon</th>
                  <th className="py-2.5 px-4 font-medium">Tavsiya limit</th>
                  <th className="py-2.5 px-4 font-medium">Koordinata</th>
                  <th className="py-2.5 px-4 font-medium text-right">Amal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]">
                {freeContours.map((c) => (
                  <tr key={c.id} className="hover:bg-[#172033]/60">
                    <td className="py-3 px-4 font-bold text-slate-100">
                      Kontur {c.code}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-sky-300">
                      {c.ha} ga
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-300">
                      {formatM3(calculateSuggestedLimitM3([{ id: 'tmp', cropType: 'Paxta', areaHa: c.ha }], c.ha))} m³
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-400">
                      {c.center.lat.toFixed(4)}, {c.center.lng.toFixed(4)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {isDispatcherOrAdmin ? (
                        <button
                          type="button"
                          onClick={() => handleAssignContour(c)}
                          className="h-8 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs whitespace-nowrap"
                        >
                          + Fermer biriktirish
                        </button>
                      ) : (
                        <span className="text-xs text-slate-500">Bo‘sh</span>
                      )}
                    </td>
                  </tr>
                ))}
                {freeContours.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                      Bo‘sh kontur topilmadi.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className={`${selected ? 'lg:col-span-7' : 'lg:col-span-12'} bg-[#111827] border border-[#1E293B] rounded-xl overflow-hidden`}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-slate-400 border-b border-[#1E293B] text-left">
                  <th className="py-2.5 px-4 font-medium">Fermer / Xo‘jalik</th>
                  <th className="py-2.5 px-4 font-medium">Maydon / Ekin</th>
                  <th className="py-2.5 px-4 font-medium">Xodim</th>
                  <th className="py-2.5 px-4 font-medium">Sarf / Limit</th>
                  <th className="py-2.5 px-4 font-medium">Holat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]">
                {filtered.map((f) => {
                  const pct = Math.min(130, Math.round((f.usedM3 / Math.max(1, f.seasonalLimitM3)) * 100));
                  const isOver = pct > 100;
                  const plots = normalizeFarmerPlots(f);
                  const isSelected = selectedId === f.id;
                  return (
                    <tr
                      key={f.id}
                      onClick={() => {
                        setSelectedId(f.id);
                        setSelectedPlotId('');
                      }}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-sky-500/10' : 'hover:bg-[#172033]/60'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-100">{f.name}</div>
                        <div className="text-xs text-slate-500">
                          {f.farmName} · {f.contourNumber}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div className="font-mono tabular-nums text-slate-200">{f.areaHa} ga</div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[11px] text-slate-400">
                          {plots.map((p) => (
                            <span key={p.id} className="inline-flex items-center gap-1">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: p.color || '#10B981' }}
                              />
                              <span>
                                {plots.length > 1
                                  ? `${shortCropLabel(p.cropType)} ${p.areaHa}`
                                  : shortCropLabel(p.cropType)}
                              </span>
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-300">
                        <div>{f.assignedOperatorName}</div>
                        <div className="text-slate-500 font-mono">#{f.assignedTabletId}</div>
                      </td>
                      <td className="py-3 px-4 min-w-[150px]">
                        <div className="flex justify-between text-xs font-mono tabular-nums mb-1">
                          <span className={isOver ? 'text-rose-400' : 'text-slate-200'}>
                            {formatM3(f.usedM3)} / {formatM3(f.seasonalLimitM3)}
                          </span>
                          <span className="text-slate-400">{pct}%</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[#0B1120] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${isOver ? 'bg-rose-500' : pct >= 85 ? 'bg-amber-500' : 'bg-sky-500'}`}
                            style={{ width: `${Math.min(100, pct)}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold">
                        <span
                          className={
                            f.status === 'open'
                              ? 'text-emerald-400'
                              : f.status === 'paused'
                                ? 'text-amber-400'
                                : f.status === 'over_limit'
                                  ? 'text-rose-400'
                                  : 'text-slate-400'
                          }
                        >
                          {f.status === 'open'
                            ? 'OCHIQ'
                            : f.status === 'paused'
                              ? 'TO‘XTATILGAN'
                              : f.status === 'over_limit'
                                ? 'LIMITDAN OSHDI'
                                : 'YOPILGAN'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                      Fermerlar topilmadi.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {selected && editingFarmer && (
          <FarmerEditModal key={selected.id} farmer={selected} onClose={() => setEditingFarmer(false)} />
        )}
        {selected && (
          <div className="lg:col-span-5 bg-[#111827] border border-[#1E293B] rounded-xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-semibold text-slate-100">{selected.name}</h3>
                <div className="text-xs text-slate-400">
                  {selected.farmName} · {selected.contourNumber}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {isDispatcherOrAdmin && (
                  <button
                    type="button"
                    onClick={() => setEditingFarmer(true)}
                    className="px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-500/40 hover:bg-sky-500/25 text-sky-300 text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Edit3 className="w-3 h-3" />
                    Fermerni tahrirlash
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Yopish"
                  onClick={() => {
                    setSelectedId('');
                    setSelectedPlotId('');
                  }}
                >
                  <X className="w-4 h-4 text-slate-400 hover:text-slate-100" />
                </button>
              </div>
            </div>

            {/* Real Satellite Contour Map */}
            <FieldContourMap
              farmer={selected}
              selectedPlotId={selectedPlotId}
              onSelectPlot={setSelectedPlotId}
              heightClass="h-[250px]"
              isOnline={isOnline}
            />

            {/* Split-crop section */}
            <div className="p-3.5 rounded-xl bg-[#0B1120] border border-[#1E293B] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-200">
                  Ekin taqsimoti ({selected.areaHa} ga)
                </span>
                {isDispatcherOrAdmin && (
                  <button
                    type="button"
                    onClick={() => openSplitEditor(selected)}
                    className="px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-500/40 hover:bg-sky-500/25 text-sky-300 text-[11px] font-semibold inline-flex items-center gap-1"
                  >
                    <Edit3 className="w-3 h-3" />
                    Tahrirlash
                  </button>
                )}
              </div>
              <div className="space-y-1.5">
                {normalizeFarmerPlots(selected).map((p) => {
                  const pct = Math.round((p.areaHa / Math.max(0.1, selected.areaHa)) * 100);
                  return (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="inline-flex items-center gap-2 text-slate-200 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: p.color || '#10B981' }}
                        />
                        <span className="truncate">{p.cropType}</span>
                      </span>
                      <span className="font-mono tabular-nums text-slate-300 shrink-0">
                        {p.areaHa} ga <span className="text-slate-500">({pct}%)</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="divide-y divide-[#1E293B] text-xs">
              <div className="py-2 flex justify-between"><span className="text-slate-400">Massiv</span><span>{selected.massif}</span></div>
              <div className="py-2 flex justify-between"><span className="text-slate-400">Mavsumiy limit</span><span className="font-mono">{formatM3(selected.seasonalLimitM3)} m³</span></div>
              <div className="py-2 flex justify-between"><span className="text-slate-400">Sarflangan</span><span className="font-mono text-sky-400">{formatM3(selected.usedM3)} m³</span></div>
              <div className="py-2 flex justify-between"><span className="text-slate-400">GPS</span><span className="font-mono">{selected.lat.toFixed(4)}, {selected.lng.toFixed(4)}</span></div>
              {isDispatcherOrAdmin && isLocalSession && (
                <label className="py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-400 shrink-0">Telegram Chat ID</span>
                  <input
                    key={selected.id}
                    defaultValue={selected.telegramChatId ?? ''}
                    inputMode="numeric"
                    placeholder="Botda /start bosilganda chiqadi"
                    onBlur={(e) => {
                      const telegramChatId = e.target.value.trim();
                      if (telegramChatId === (selected.telegramChatId ?? '')) return;
                      void patchDocRecord(isLocalSession, 'farmers', selected.id, {
                        telegramChatId,
                        updatedAt: new Date().toISOString(),
                      });
                    }}
                    className="h-8 w-[200px] px-2 rounded-lg bg-[#0B1120] border border-[#1E293B] text-slate-100 text-xs font-mono"
                  />
                </label>
              )}
              {isDispatcherOrAdmin && operators.length > 0 && (
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-400 shrink-0">Suvchi</span>
                  <select
                    value={selected.assignedOperatorUid}
                    onChange={(e) => {
                      const nextOp = operators.find((op) => op.uid === e.target.value);
                      if (!nextOp) return;
                      void patchDocRecord(isLocalSession, 'farmers', selected.id, {
                        assignedOperatorUid: nextOp.uid,
                        assignedOperatorName: nextOp.displayName,
                        assignedTabletId: nextOp.tabletId || selected.assignedTabletId,
                        updatedAt: new Date().toISOString(),
                      });
                    }}
                    className="h-8 px-2 rounded-lg bg-[#0B1120] border border-[#1E293B] text-slate-100 text-xs focus:outline-none focus:border-sky-500 max-w-[200px]"
                  >
                    {operators.map((op) => (
                      <option key={op.uid} value={op.uid}>
                        {op.displayName} ({op.tabletId})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {isAdmin && (
              <div className="pt-2 border-t border-[#1E293B]">
                {confirmDeleteId === selected.id ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={async () => {
                        setDeleting(true);
                        try {
                          await deleteDocRecord(isLocalSession, 'farmers', selected.id);
                          setSelectedId('');
                          setSelectedPlotId('');
                          setConfirmDeleteId('');
                        } finally {
                          setDeleting(false);
                        }
                      }}
                      className="h-9 rounded-lg bg-rose-500 hover:bg-rose-400 disabled:opacity-60 text-white font-bold text-xs"
                    >
                      {deleting ? 'O‘chirilmoqda...' : 'Ha, o‘chirish'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId('')}
                      className="h-9 rounded-lg bg-[#0B1120] border border-[#1E293B] text-slate-200 font-semibold text-xs"
                    >
                      Bekor
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(selected.id)}
                    className="w-full h-9 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/40 text-rose-300 font-semibold text-xs inline-flex items-center justify-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Fermerni o‘chirish (konturni bo‘shatish)
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      )}

      {/* Add Farmer Modal */}
      {adding && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleAdd}
            className="w-full max-w-md bg-[#111827] border border-[#1E293B] rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-slate-100">
                {assignedContour
                  ? `Kontur ${assignedContour.code} ga fermer biriktirish`
                  : 'Yangi fermer qo‘shish'}
              </h3>
              <button type="button" onClick={closeAddModal}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            {assignedContour && (
              <div className="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/40 text-xs text-emerald-200 flex items-center justify-between gap-2">
                <span>
                  Aniq kontur xaritadan olindi: <strong>{assignedContour.code}</strong>
                </span>
                <span className="font-mono font-bold text-white">{assignedContour.ha} ga</span>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Fermer ismi" className="h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-slate-100" />
              <input required value={farmName} onChange={(e) => setFarmName(e.target.value)} placeholder="Xo‘jalik nomi" className="h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-slate-100" />
              <input required value={contour} onChange={(e) => setContour(e.target.value)} placeholder="Kontur (#412)" className="h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-slate-100" />
              <select value={massif} onChange={(e) => setMassif(e.target.value)} className="h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-slate-100">
                {PAXTACHI_MASSIFS.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
              <input
                type="number"
                step="0.1"
                value={areaHa}
                onChange={(e) => {
                  const val = e.target.value;
                  setAreaHa(val);
                  const n = Number(val);
                  if (n > 0) {
                    setLimitM3(String(calculateSuggestedLimitM3([{ id: 'tmp', cropType, areaHa: n }], n)));
                  }
                }}
                placeholder="Maydon (ga)"
                className="h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-slate-100"
              />
              <select
                value={cropType}
                onChange={(e) => {
                  const nextCrop = e.target.value;
                  setCropType(nextCrop);
                  const n = Number(areaHa);
                  if (n > 0) {
                    setLimitM3(String(calculateSuggestedLimitM3([{ id: 'tmp', cropType: nextCrop, areaHa: n }], n)));
                  }
                }}
                className="h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-slate-100"
              >
                {CROP_CATEGORIES.map((cat) => (
                  <optgroup key={cat.label} label={cat.label}>
                    {cat.items.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <div className="sm:col-span-2 space-y-1">
                <input
                  type="number"
                  value={limitM3}
                  onChange={(e) => setLimitM3(e.target.value)}
                  placeholder="Limit (m³)"
                  className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-slate-100 font-mono"
                />
                <div className="text-[11px] text-sky-300/90 flex items-center justify-between px-1">
                  <span>{cropType} me’yori: {formatM3(getCropWaterNormM3PerHa(cropType))} m³/ga</span>
                  <span className="font-mono">
                    Tavsiya: {formatM3(calculateSuggestedLimitM3([{ id: 'tmp', cropType, areaHa: Number(areaHa) || 1 }], Number(areaHa) || 1))} m³
                  </span>
                </div>
              </div>
              {operators.length > 0 && (
                <select
                  value={operatorUid}
                  onChange={(e) => setOperatorUid(e.target.value)}
                  className="sm:col-span-2 h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-slate-100"
                >
                  {operators.map((op) => (
                    <option key={op.uid} value={op.uid}>
                      Suvchi: {op.displayName} ({op.tabletId})
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button type="submit" disabled={saving} className="h-10 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm">
                {saving ? 'Saqlanmoqda...' : 'Biriktirish'}
              </button>
              <button type="button" onClick={closeAddModal} className="h-10 rounded-lg bg-[#0B1120] border border-[#1E293B] text-slate-200 font-semibold text-sm">
                Bekor qilish
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Multi-Crop Split Editor Modal */}
      {editingSplits && selected && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void saveSplits(e)}
            className="w-full max-w-lg bg-[#111827] border border-[#1E293B] rounded-2xl overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="px-5 py-4 border-b border-[#1E293B] flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  Ekin taqsimoti — {selected.contourNumber}
                </h3>
                <div className="text-xs text-slate-400">
                  {selected.name} · Umumiy maydon: {selected.areaHa} ga
                </div>
              </div>
              <button type="button" onClick={() => setEditingSplits(false)}>
                <X className="w-4 h-4 text-slate-400 hover:text-slate-100" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Live sum bar */}
              <div className="p-3 rounded-xl bg-[#0B1120] border border-[#1E293B] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">Taqsimlangan maydon</span>
                  <span
                    className={`font-mono tabular-nums font-bold ${
                      draftOver
                        ? 'text-rose-400'
                        : Math.abs(draftTotalHa - selected.areaHa) <= 0.1
                          ? 'text-emerald-400'
                          : 'text-amber-300'
                    }`}
                  >
                    {draftTotalHa.toFixed(1)} / {selected.areaHa} ga
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden flex">
                  {draftPlots.map((p, idx) => {
                    const pct = Math.max(0, ((Number(p.areaHa) || 0) / Math.max(0.1, selected.areaHa)) * 100);
                    return (
                      <div
                        key={p.id}
                        className="h-full transition-all"
                        style={{
                          width: `${Math.min(100, pct)}%`,
                          backgroundColor: getCropColor(p.cropType, idx),
                        }}
                      />
                    );
                  })}
                </div>
                {draftOver && (
                  <p className="text-[11px] text-rose-400">
                    Jami ekin maydoni {selected.areaHa} ga dan oshmasligi kerak.
                  </p>
                )}
              </div>

              {/* Dynamic crop rows */}
              <div className="space-y-2.5">
                {draftPlots.map((row, idx) => (
                  <div
                    key={row.id}
                    className="flex items-center gap-2 bg-[#0B1120] border border-[#1E293B] rounded-xl p-2.5"
                  >
                    <span
                      className="w-3 h-3 rounded-full shrink-0 ml-1"
                      style={{ backgroundColor: getCropColor(row.cropType, idx) }}
                    />
                    <select
                      value={row.cropType}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftPlots((prev) =>
                          prev.map((item) =>
                            item.id === row.id
                              ? { ...item, cropType: val, color: getCropColor(val, idx) }
                              : item
                          )
                        );
                      }}
                      className="flex-1 h-9 px-2.5 rounded-lg bg-[#111827] border border-[#1E293B] text-xs text-slate-100 focus:outline-none focus:border-sky-500 min-w-0"
                    >
                      {CROP_CATEGORIES.map((cat) => (
                        <optgroup key={cat.label} label={cat.label}>
                          {cat.items.map((c) => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    <div className="flex items-center gap-1 shrink-0">
                      <input
                        type="number"
                        step="0.1"
                        min="0.1"
                        max={selected.areaHa}
                        value={row.areaHa}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setDraftPlots((prev) =>
                            prev.map((item) =>
                              item.id === row.id ? { ...item, areaHa: val } : item
                            )
                          );
                        }}
                        className="w-20 h-9 px-2 rounded-lg bg-[#111827] border border-[#1E293B] text-xs font-mono text-right text-slate-100 focus:outline-none focus:border-sky-500"
                      />
                      <span className="text-xs text-slate-400 pr-1">ga</span>
                    </div>
                    {draftPlots.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraftPlots((prev) => prev.filter((item) => item.id !== row.id))
                        }
                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400"
                        title="O‘chirish"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={draftPlots.length >= 10}
                  onClick={addDraftPlotRow}
                  className="px-3 py-2 rounded-lg bg-[#0B1120] border border-dashed border-sky-500/50 hover:border-sky-400 text-sky-300 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Ekin qo‘shish
                </button>
                {draftPlots.length >= 2 && (
                  <button
                    type="button"
                    onClick={splitEqually}
                    className="px-3 py-2 rounded-lg bg-[#0B1120] border border-[#1E293B] hover:border-slate-500 text-slate-300 text-xs font-medium"
                  >
                    Teng bo‘lish
                  </button>
                )}
              </div>

              {splitError && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                  {splitError}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-[#1E293B] grid grid-cols-2 gap-2">
              <button
                type="submit"
                disabled={savingSplits || draftOver}
                className="h-10 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-semibold text-xs"
              >
                {savingSplits ? 'Saqlanmoqda...' : 'Saqlash'}
              </button>
              <button
                type="button"
                onClick={() => setEditingSplits(false)}
                className="h-10 rounded-lg bg-[#0B1120] hover:bg-[#172033] border border-[#1E293B] text-slate-200 font-semibold text-xs"
              >
                Bekor qilish
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
