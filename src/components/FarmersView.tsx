import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, Download, Droplets, Edit3, Eye, FileText, Map as MapIcon, Plus, Trash2, Users, Waves, X } from 'lucide-react';
import { farmNameOf, haText, isIncomplete, limitText, staffOf, tabletTag } from '../lib/fieldText';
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
import { formatM3, formatUzTimestamp, hasPlace } from '../lib/geo';
import { t, tData, tName, type TextKey } from '../lib/i18n';
import { liveSeasonM3, roundState, summarizeIrrigation, type FarmerIrrigation } from '../lib/irrigation';
import { ACTION_LOOK } from '../lib/photoPoints';
import type { CropPlot, Farmer } from '../types';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { useAuth } from './AuthProvider';
import { FarmerEditModal } from './FarmerEditModal';
import { exportFullReportXlsx } from '../lib/excelExport';
import { FarmerPassportModal } from './FarmerPassportModal';
import { FieldContourMap, PaxtachiFieldsMap } from './FieldContourMap';
import { Avatar, Badge, BTN, BTN_PRIMARY, CARD, FIELD, Meter, Modal, Pager, SectionHead, Segments, SELECT, StatCard, TH, type Tone } from './ui';

const STATUS: Record<Farmer['status'], { label: TextKey; tone: Tone }> = {
  open: { label: 'Ochiq', tone: 'emerald' },
  paused: { label: 'To‘xtatilgan', tone: 'amber' },
  closed: { label: 'Yopilgan', tone: 'slate' },
  over_limit: { label: 'Limitdan oshgan', tone: 'rose' },
};
const PAGE = 10;

/** Water of each irrigation of the season, from the first to the latest, and all together. */
function RoundsList({ row }: { row: FarmerIrrigation }) {
  const rounds = Array.from({ length: row.count }, (_, i) => ({ n: i + 1, ...roundState(row, i + 1) }));
  const day = (ms: number) => formatUzTimestamp(new Date(ms)).slice(0, 5);
  const listed = rounds.reduce((s, r) => s + (r.irrigation?.volumeM3 ?? 0), 0);
  // Readings older than the kept actions still belong to the season total
  const rest = row.seasonM3 - listed;
  return (
    <div className="p-3.5 rounded-xl bg-canvas border border-line">
      <h4 className="text-xs font-semibold text-slate-200">{t('Har bir suvda qancha sarfladi')}</h4>
      <ul className="mt-1 divide-y divide-line text-sm">
        {rounds.map(({ n, state, irrigation }) => (
          <li key={n} className="py-2 flex items-center justify-between gap-3">
            <span className="min-w-0">
              <strong className="text-slate-100">{t('{n}-suv', { n })}</strong>{' '}
              <span className="text-xs tabular-nums text-slate-400">
                {irrigation ? `${day(irrigation.startMs)} – ${state === 'now' ? t('hozir') : day(irrigation.endMs)}` : ''}
              </span>
            </span>
            <span className="tabular-nums whitespace-nowrap text-slate-100">
              {irrigation && irrigation.volumeM3 !== null ? `≈${formatM3(irrigation.volumeM3)} ${t('m³')}` : t('yozuvi saqlanmagan')}
            </span>
          </li>
        ))}
        {rest > 1 && (
          <li className="py-2 flex justify-between gap-3 text-xs text-slate-400">
            <span>{t('Suvlarga ajratilmagan')}</span>
            <span className="tabular-nums">≈{formatM3(rest)} {t('m³')}</span>
          </li>
        )}
        <li className="pt-2.5 flex items-center justify-between gap-3 font-semibold text-slate-50">
          <span>{t('Jami suv sarfi')}</span>
          <span className="text-base tabular-nums text-sky-400">≈{formatM3(row.seasonM3)} {t('m³')}</span>
        </li>
      </ul>
    </div>
  );
}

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
  const [staffFilter, setStaffFilter] = useState('all');
  const [listTab, setListTab] = useState<'farmers' | 'free_contours'>('farmers');
  const [contourQuery, setContourQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>('');
  const [selectedPlotId, setSelectedPlotId] = useState<string>('');
  const [adding, setAdding] = useState(false);
  const [editingFarmer, setEditingFarmer] = useState(false);
  const [passportOpen, setPassportOpen] = useState(false);
  const [cropFilter, setCropFilter] = useState('all');
  const [page, setPage] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);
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
  /** Farmer of the list who gets the chosen contour; '' adds a new one. */
  const [listedId, setListedId] = useState('');
  const unplaced = useMemo(
    () => data.farmers.filter((f) => !hasPlace(f)).sort((a, b) => a.name.localeCompare(b.name)),
    [data.farmers]
  );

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

  const isOver = (f: Farmer) =>
    f.status === 'over_limit' || (f.seasonalLimitM3 > 0 && liveSeasonM3(f, now) > f.seasonalLimitM3);
  const filtered = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return data.farmers.filter((f) => {
      if (massifFilter !== 'all' && f.massif !== massifFilter) return false;
      if (staffFilter !== 'all' && f.assignedOperatorUid !== staffFilter && f.secondOperatorUid !== staffFilter) return false;
      if (statusFilter === 'incomplete') {
        if (!isIncomplete(f)) return false;
      } else if (statusFilter === 'over_limit' ? !isOver(f) : statusFilter !== 'all' && f.status !== statusFilter) return false;
      if (cropFilter !== 'all' && !normalizeFarmerPlots(f).some((p) => p.cropType === cropFilter)) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        f.farmName.toLowerCase().includes(q) ||
        f.contourNumber.toLowerCase().includes(q) ||
        f.massif.toLowerCase().includes(q) ||
        `${f.assignedOperatorName} ${f.secondOperatorName ?? ''}`.toLowerCase().includes(q)
      );
    });
  }, [data.farmers, massifFilter, staffFilter, statusFilter, cropFilter, globalSearch, now]);
  const crops = useMemo(
    () => [...new Set(data.farmers.flatMap((f) => normalizeFarmerPlots(f).map((p) => p.cropType)))].sort(),
    [data.farmers]
  );
  const irrigation = useMemo(
    () => new Map(summarizeIrrigation(data.farmers, data.waterActions, 'season', now).map((r) => [r.farmer.id, r])),
    [data.farmers, data.waterActions, now]
  );
  const sumM3 = (list: Farmer[]) => list.reduce((s, f) => s + liveSeasonM3(f, now), 0);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const pageNow = Math.min(page, pages - 1);
  const shown = filtered.slice(pageNow * PAGE, (pageNow + 1) * PAGE);
  const openFarms = data.farmers.filter((f) => f.status === 'open');

  const totalArea = data.farmers.reduce((s, f) => s + (f.areaHa || 0), 0);
  const overLimit = data.farmers.filter(isOver);
  const selectedAll = useMemo(
    () =>
      selectedId
        ? data.waterActions
            .filter((a) => a.farmerId === selectedId)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        : [],
    [data.waterActions, selectedId]
  );
  const latestPhoto = data.photoProofs
    .filter((p) => p.farmerId === selectedId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const selectedActions = selectedAll.slice(0, 4);
  const pickFarmer = (id: string) => {
    setSelectedId(id);
    setSelectedPlotId('');
    setConfirmDeleteId('');
  };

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
      setSplitError(t('Kamida bitta ekin bo‘lagini kiriting.'));
      return;
    }

    const sumHa = cleaned.reduce((s, p) => s + p.areaHa, 0);
    if (sumHa > selected.areaHa + 0.05) {
      setSplitError(
        t('Jami ekin maydoni {ha} ga dan oshmasligi kerak.', { ha: selected.areaHa })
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
      setSplitError(tData(err instanceof Error ? err.message : 'Saqlashda xatolik'));
    } finally {
      setSavingSplits(false);
    }
  };

  const handleAssignContour = (c: PaxtachiFarmlandContour) => {
    setAssignedContour(c);
    setListedId('');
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
    const listed = assignedContour && unplaced.find((f) => f.id === listedId);
    try {
      if (listed) {
        await patchDocRecord(isLocalSession, 'farmers', listed.id, {
          contourNumber: `#${contour.trim().replace(/^#/, '')}`,
          massif,
          areaHa: safeArea,
          cropType,
          cropPlots: [{ id: makePlotId(), cropType, areaHa: safeArea, color: getCropColor(cropType, 0) }],
          seasonalLimitM3: Math.max(100, Number(limitM3) || 20000),
          lat: assignedContour.center.lat,
          lng: assignedContour.center.lng,
          polygonPoints: assignedContour.points,
          updatedAt: now,
        });
        closeAddModal();
        setListTab('farmers');
        setSelectedId(listed.id);
        return;
      }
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
        assignedTabletId: chosenOp.tabletId,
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
    <div className="max-w-[1840px] mx-auto space-y-5">
      <SectionHead title={t('Fermer xo‘jaliklari va yer maydonlari')} note={t('Suv limiti, sarfi va dala konturlari')}>
        {isDispatcherOrAdmin && (
          <button
            type="button"
            onClick={() => {
              setAssignedContour(null);
              setListedId('');
              setOperatorUid(operators[0]?.uid ?? profile?.uid ?? '');
              setAdding(true);
            }}
            className={BTN_PRIMARY}
          >
            <Plus className="w-4 h-4" />
            {t('Fermer qo‘shish')}
          </button>
        )}
        <button
          type="button"
          onClick={() => exportFullReportXlsx({ farmers: filtered, waterActions: data.waterActions, schedules: data.schedules ?? [], irrigation })}
          className={BTN}
        >
          <Download className="w-3.5 h-3.5 text-sky-400" />
          {t('Eksport')} (Excel)
        </button>
      </SectionHead>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          title={t('Jami fermerlar')}
          value={String(data.farmers.length)}
          note={t('Ro‘yxatga olingan xo‘jaliklar')}
          icon={Users}
          tone="sky"
        />
        <StatCard
          title={t('Hozir sug‘orilmoqda')}
          value={String(openFarms.length)}
          unit={t('ta fermer')}
          note={t('Suv ochiq maydon: {ha} ga', { ha: openFarms.reduce((x, f) => x + f.areaHa, 0).toFixed(1) })}
          icon={Droplets}
          tone="emerald"
        />
        <StatCard
          title={t('Limitdan oshgan')}
          value={String(overLimit.length)}
          unit={t('ta fermer')}
          note={overLimit.length > 0 ? overLimit.slice(0, 4).map((f) => f.contourNumber).join(', ') : t('Hammasi me’yorda')}
          icon={AlertTriangle}
          tone={overLimit.length > 0 ? 'rose' : 'emerald'}
        />
        <StatCard
          title={t('Jami suv sarfi')}
          value={`≈${formatM3(sumM3(data.farmers))}`}
          unit={t('m³')}
          note={t('Mavsum boshidan, {ha} ga maydonga', { ha: totalArea.toFixed(1) })}
          icon={Waves}
          tone="sky"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segments
          value={listTab}
          onChange={(id) => {
            setListTab(id);
            if (id === 'free_contours') setSelectedId('');
          }}
          items={[
            { id: 'farmers', label: t('Fermerlar'), count: filtered.length },
            { id: 'free_contours', label: t('Bo‘sh konturlar'), count: freeContours.length },
          ]}
        />
        {listTab === 'free_contours' ? (
          <input
            type="text"
            value={contourQuery}
            onChange={(e) => setContourQuery(e.target.value)}
            placeholder={t('Kontur raqami yoki gektar...')}
            className={SELECT}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label={t('Xodim')} value={staffFilter} onChange={(e) => { setStaffFilter(e.target.value); setPage(0); }} className={SELECT}>
              <option value="all">{t('Barcha xodimlar')}</option>
              {operators.map((o) => (
                <option key={o.uid} value={o.uid}>{tName(o.displayName)} ({data.farmers.filter((f) => f.assignedOperatorUid === o.uid || f.secondOperatorUid === o.uid).length})</option>
              ))}
            </select>
            <select aria-label={t('Hudud')} value={massifFilter} onChange={(e) => setMassifFilter(e.target.value)} className={SELECT}>
              <option value="all">{t('Barcha massivlar')}</option>
              {massifs.map((m) => (
                <option key={m} value={m}>{tData(m)}</option>
              ))}
            </select>
            <select aria-label={t('Holati')} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={SELECT}>
              <option value="all">{t('Barcha holatlar')}</option>
              {(['open', 'paused', 'closed', 'over_limit'] as const).map((x) => (
                <option key={x} value={x}>{t(STATUS[x].label)}</option>
              ))}
              <option value="incomplete">{t('Ma’lumoti to‘liq emas')} ({data.farmers.filter(isIncomplete).length})</option>
            </select>
            <select aria-label={t('Ekin')} value={cropFilter} onChange={(e) => setCropFilter(e.target.value)} className={SELECT}>
              <option value="all">{t('Barcha ekinlar')}</option>
              {crops.map((c) => (
                <option key={c} value={c}>{tData(c)}</option>
              ))}
            </select>
          </div>
        )}
      </div>

      {listTab === 'free_contours' ? (
        <div className="bg-surface border border-line rounded-xl overflow-hidden">
          <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-surface z-10">
                <tr className="text-xs text-slate-400 border-b border-line text-left">
                  <th className="py-2.5 px-4 font-medium">{t('Kontur')}</th>
                  <th className="py-2.5 px-4 font-medium text-right">{t('Maydon')}</th>
                  <th className="py-2.5 px-4 font-medium">{t('Tavsiya etilgan limit')}</th>
                  <th className="py-2.5 px-4 font-medium">{t('Koordinata')}</th>
                  <th className="py-2.5 px-4" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {freeContours.map((c) => (
                  <tr key={c.id} className="hover:bg-elevated/60">
                    <td className="py-3 px-4 font-bold text-slate-100">
                      {t('Kontur')} {c.code}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-sky-300">
                      {c.ha} {t('ga')}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-300">
                      {formatM3(calculateSuggestedLimitM3([{ id: 'tmp', cropType: 'Paxta', areaHa: c.ha }], c.ha))} {t('m³')}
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
                          {t('Fermer biriktirish')}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-500">{t('Bo‘sh dala')}</span>
                      )}
                    </td>
                  </tr>
                ))}
                {freeContours.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                      {t('Bo‘sh kontur topilmadi.')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-start">
        <div className={`${CARD} xl:col-span-2 min-w-0 overflow-hidden`}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-slate-400 border-b border-line text-left">
                  <th className={TH}>{t('Fermer va xo‘jalik')}</th>
                  <th className={TH}>{t('Maydon va ekin')}</th>
                  <th className={`${TH} hidden 2xl:table-cell`}>{t('Xodim')}</th>
                  <th className={TH}>{t('Jami suv sarfi')}</th>
                  <th className={TH}>{t('Holati')}</th>
                  <th className={TH} />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {shown.map((f) => {
                  const used = liveSeasonM3(f, now);
                  const pct = f.seasonalLimitM3 > 0 ? Math.round((used / f.seasonalLimitM3) * 100) : 0;
                  const look = STATUS[isOver(f) && f.status !== 'open' ? 'over_limit' : f.status];
                  return (
                    <tr
                      key={f.id}
                      onClick={() => pickFarmer(f.id)}
                      className={`cursor-pointer transition-colors ${selectedId === f.id ? 'bg-sky-500/10' : 'hover:bg-elevated/50'}`}
                    >
                      <td className="py-3 px-4">
                        <button type="button" className="text-left font-semibold text-slate-100">{tName(f.name)}</button>
                        {f.farmName !== f.name && <div className="text-xs text-slate-400">{tName(f.farmName)}</div>}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="tabular-nums text-slate-200">
                          {haText(f.areaHa)} <span className="text-xs text-slate-400">{f.contourNumber}</span>
                        </div>
                        <div className="flex flex-wrap gap-x-2 text-xs text-slate-400">
                          {normalizeFarmerPlots(f).map((p) => (
                            <span key={p.id} className="inline-flex items-center gap-1">
                              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: p.color || '#10B981' }} />
                              {tData(shortCropLabel(p.cropType))}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="hidden 2xl:table-cell py-3 px-4 whitespace-nowrap">
                        <div className="text-slate-200">{staffOf(f)}</div>
                        {f.assignedTabletId && <div className="text-xs text-slate-400">#{f.assignedTabletId}</div>}
                      </td>
                      <td className="py-3 px-4 min-w-36">
                        <div className="flex items-baseline justify-between gap-3 tabular-nums whitespace-nowrap">
                          <strong className="text-slate-50">≈{formatM3(used)} {t('m³')}</strong>
                          <span className="text-xs text-slate-300">{t('{n} ta suv', { n: irrigation.get(f.id)?.count ?? 0 })}</span>
                        </div>
                        <div className={`text-xs tabular-nums mb-1 whitespace-nowrap ${pct > 100 ? 'text-rose-400 font-semibold' : 'text-slate-400'}`}>
                          {t('Limit')}: {f.seasonalLimitM3 > 0 ? `${formatM3(f.seasonalLimitM3)} (${pct}%)` : '—'}
                        </div>
                        <Meter pct={pct} tone={pct > 100 ? 'rose' : pct >= 85 ? 'amber' : 'sky'} />
                      </td>
                      <td className="py-3 px-4">
                        <Badge tone={look.tone}>{t(look.label)}</Badge>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex justify-end gap-2">
                          <button type="button" aria-label={t('Ko‘rish')} title={t('Ko‘rish')} className={BTN}>
                            <Eye className="w-3.5 h-3.5 text-sky-400" />
                            <span className="hidden 2xl:inline">{t('Ko‘rish')}</span>
                          </button>
                          {isDispatcherOrAdmin && (
                            <button
                              type="button"
                              aria-label={t('Tahrirlash')}
                              title={t('Tahrirlash')}
                              onClick={() => setEditingFarmer(true)}
                              className={BTN}
                            >
                              <Edit3 className="w-3.5 h-3.5 text-sky-400" />
                              <span className="hidden 2xl:inline">{t('Tahrirlash')}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-sm text-slate-400">{t('Fermerlar topilmadi.')}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {filtered.length > 0 && (
            <div className="px-4 py-3 border-t border-line flex justify-between gap-3 text-sm font-semibold text-slate-50">
              <span>{t('Jami')}: {t('{n} ta fermer', { n: filtered.length })}</span>
              <span className="tabular-nums text-sky-400">≈{formatM3(sumM3(filtered))} {t('m³')}</span>
            </div>
          )}
          <Pager page={pageNow} size={PAGE} total={filtered.length} onPage={setPage} />
        </div>

        {!selected && (
          <div className={`${CARD} p-4 min-w-0`}>
            <PaxtachiFieldsMap
              farmers={filtered}
              waterActions={data.waterActions}
              onSelectFarmer={pickFarmer}
              onAssignContour={isDispatcherOrAdmin ? handleAssignContour : undefined}
              heightClass="h-[440px]"
              isOnline={isOnline}
            />
            <p className="mt-3 text-xs text-slate-400 flex items-center gap-1.5">
              <MapIcon className="w-3.5 h-3.5 shrink-0" />
              {t('Batafsil ko‘rish uchun fermerni jadvaldan yoki xaritadan tanlang')}
            </p>
          </div>
        )}
        {selected && passportOpen && (
          <FarmerPassportModal
            farmer={selected}
            actions={selectedAll}
            latestPhoto={latestPhoto}
            onClose={() => setPassportOpen(false)}
          />
        )}
        {selected && editingFarmer && (
          <FarmerEditModal key={selected.id} farmer={selected} places={data.hydroposts} onClose={() => setEditingFarmer(false)} />
        )}
        {selected && (
          <div className={`${CARD} p-4 space-y-4 min-w-0`}>
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar name={selected.name} />
                <div className="min-w-0">
                  <h3 className="font-semibold text-slate-100">{tName(selected.name)}</h3>
                  <div className="text-xs text-slate-400">
                    {farmNameOf(selected)}{tData(selected.massif)}
                  </div>
                </div>
              </div>
              <button type="button" aria-label={t('Yopish')} onClick={() => pickFarmer('')} className="p-1">
                <X className="w-4 h-4 text-slate-400 hover:text-slate-100" />
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {isDispatcherOrAdmin && (
                <button type="button" onClick={() => setEditingFarmer(true)} className={`${BTN} flex-1`}>
                  <Edit3 className="w-3.5 h-3.5 text-sky-400" />
                  {t('Tahrirlash')}
                </button>
              )}
              <button type="button" onClick={() => setPassportOpen(true)} className={`${BTN} flex-1`}>
                <FileText className="w-3.5 h-3.5 text-sky-400" />
                {t('Pasport (PDF)')}
              </button>
            </div>

            {irrigation.get(selected.id) && <RoundsList row={irrigation.get(selected.id)!} />}

            <FieldContourMap
              farmer={selected}
              selectedPlotId={selectedPlotId}
              onSelectPlot={setSelectedPlotId}
              heightClass="h-[250px]"
              isOnline={isOnline}
            />

            {/* Split-crop section */}
            <div className="p-3.5 rounded-xl bg-canvas border border-line space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-200">
                  {t('Ekin taqsimoti')} ({haText(selected.areaHa)})
                </span>
                {isDispatcherOrAdmin && (
                  <button
                    type="button"
                    // Without an area there is nothing to divide yet
                    onClick={() => (selected.areaHa > 0 ? openSplitEditor(selected) : setEditingFarmer(true))}
                    className="px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-500/40 hover:bg-sky-500/25 text-sky-300 text-[11px] font-semibold inline-flex items-center gap-1"
                  >
                    <Edit3 className="w-3 h-3" />
                    {t('Tahrirlash')}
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
                        <span className="truncate">{tData(p.cropType)}</span>
                      </span>
                      <span className="font-mono tabular-nums text-slate-300 shrink-0">
                        {haText(p.areaHa)} {p.areaHa > 0 && <span className="text-slate-500">({pct}%)</span>}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="divide-y divide-line text-xs">
              <div className="py-2 flex justify-between"><span className="text-slate-400">{t('Mavsumiy limit')}</span><span className="tabular-nums">{limitText(selected.seasonalLimitM3)}</span></div>
              <div className="py-2 flex justify-between"><span className="text-slate-400">{t('Mavsumiy sarf')}</span><span className="tabular-nums font-semibold text-sky-400">≈{formatM3(liveSeasonM3(selected, now))} {t('m³')}</span></div>
              <div className="py-2 flex justify-between"><span className="text-slate-400">GPS</span><span className="tabular-nums">{hasPlace(selected) ? `${selected.lat.toFixed(4)}, ${selected.lng.toFixed(4)}` : '—'}</span></div>
              {isDispatcherOrAdmin && isLocalSession && (
                <label className="py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-400 shrink-0">Telegram Chat ID</span>
                  <input
                    key={selected.id}
                    defaultValue={selected.telegramChatId ?? ''}
                    inputMode="numeric"
                    placeholder={t('Botda /start bosilganda chiqadi')}
                    onBlur={(e) => {
                      const telegramChatId = e.target.value.trim();
                      if (telegramChatId === (selected.telegramChatId ?? '')) return;
                      void patchDocRecord(isLocalSession, 'farmers', selected.id, {
                        telegramChatId,
                        updatedAt: new Date().toISOString(),
                      });
                    }}
                    className="h-8 w-[200px] px-2 rounded-lg bg-canvas border border-line text-slate-100 text-xs font-mono"
                  />
                </label>
              )}
              {isDispatcherOrAdmin && operators.length > 0 && (
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-400 shrink-0">{t('Xodim')}</span>
                  <select
                    value={selected.assignedOperatorUid}
                    onChange={(e) => {
                      const nextOp = operators.find((op) => op.uid === e.target.value);
                      if (!nextOp) return;
                      void patchDocRecord(isLocalSession, 'farmers', selected.id, {
                        assignedOperatorUid: nextOp.uid,
                        assignedOperatorName: nextOp.displayName,
                        assignedTabletId: nextOp.tabletId,
                        ...(nextOp.uid === selected.secondOperatorUid ? { secondOperatorUid: '', secondOperatorName: '' } : {}),
                        updatedAt: new Date().toISOString(),
                      });
                    }}
                    className="h-8 px-2 rounded-lg bg-canvas border border-line text-slate-100 text-xs focus:outline-none focus:border-sky-500 max-w-[200px]"
                  >
                    {operators.map((op) => (
                      <option key={op.uid} value={op.uid}>
                        {tName(op.displayName)}{tabletTag(op.tabletId)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {selected.secondOperatorName && (
                <div className="py-2 flex justify-between"><span className="text-slate-400">{t('Ikkinchi xodim')}</span><span>{tName(selected.secondOperatorName)}</span></div>
              )}
            </div>

            {selectedActions.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-slate-200">{t('Oxirgi harakatlar')}</h4>
                <ul className="space-y-1.5 text-xs">
                  {selectedActions.map((a) => (
                    <li key={a.id} className="flex justify-between gap-3">
                      <span className="text-slate-200">
                        <strong>{t(ACTION_LOOK[a.actionType].label)}</strong> · {tData(a.reason)}
                      </span>
                      <span className="tabular-nums text-slate-400 whitespace-nowrap">{formatUzTimestamp(new Date(a.createdAt))}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {isAdmin && (
              <div className="pt-2 border-t border-line">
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
                      {deleting ? t('O‘chirilmoqda...') : t('Ha, o‘chirish')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId('')}
                      className="h-9 rounded-lg bg-canvas border border-line text-slate-200 font-semibold text-xs"
                    >
                      {t('Bekor qilish')}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(selected.id)}
                    className="w-full h-9 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/40 text-rose-300 font-semibold text-xs inline-flex items-center justify-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {t('Fermerni o‘chirish')}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      )}

      {adding && (
        <Modal
          title={assignedContour ? t('Fermer biriktirish') : t('Yangi fermer qo‘shish')}
          note={assignedContour ? `${t('Kontur')} ${assignedContour.code} · ${assignedContour.ha} ${t('ga')}` : undefined}
          onClose={closeAddModal}
        >
          <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-400">
            {assignedContour && unplaced.length > 0 && (
              <label className="sm:col-span-2 block space-y-1">
                <span>{t('Kimga biriktiriladi')}</span>
                <select value={listedId} onChange={(e) => setListedId(e.target.value)} className={FIELD}>
                  <option value="">{t('Yangi fermer qo‘shish')}</option>
                  {unplaced.map((f) => (
                    <option key={f.id} value={f.id}>{tName(f.name)} ({f.contourNumber}, {staffOf(f)})</option>
                  ))}
                </select>
              </label>
            )}
            {!listedId && (
              <>
                <label className="block space-y-1">
                  <span>{t('Fermer ismi')}</span>
                  <input required value={name} onChange={(e) => setName(e.target.value)} className={FIELD} />
                </label>
                <label className="block space-y-1">
                  <span>{t('Xo‘jalik nomi')}</span>
                  <input required value={farmName} onChange={(e) => setFarmName(e.target.value)} className={FIELD} />
                </label>
              </>
            )}
            <label className="block space-y-1">
              <span>{t('Kontur raqami')}</span>
              <input required value={contour} onChange={(e) => setContour(e.target.value)} placeholder="#412" className={FIELD} />
            </label>
            <label className="block space-y-1">
              <span>{t('Hudud')}</span>
              <select value={massif} onChange={(e) => setMassif(e.target.value)} className={FIELD}>
                {PAXTACHI_MASSIFS.map((m) => (
                  <option key={m} value={m}>{tData(m)}</option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span>{t('Maydon')}, {t('ga')}</span>
              <input
                type="number"
                step="0.1"
                value={areaHa}
                onChange={(e) => {
                  setAreaHa(e.target.value);
                  const n = Number(e.target.value);
                  if (n > 0) setLimitM3(String(calculateSuggestedLimitM3([{ id: 'tmp', cropType, areaHa: n }], n)));
                }}
                className={FIELD}
              />
            </label>
            <label className="block space-y-1">
              <span>{t('Ekin')}</span>
              <select
                value={cropType}
                onChange={(e) => {
                  setCropType(e.target.value);
                  const n = Number(areaHa);
                  if (n > 0) {
                    setLimitM3(String(calculateSuggestedLimitM3([{ id: 'tmp', cropType: e.target.value, areaHa: n }], n)));
                  }
                }}
                className={FIELD}
              >
                {CROP_CATEGORIES.map((cat) => (
                  <optgroup key={cat.label} label={tData(cat.label)}>
                    {cat.items.map((c) => (
                      <option key={c} value={c}>{tData(c)}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <label className="sm:col-span-2 block space-y-1">
              <span>{t('Mavsumiy limit')}, {t('m³')}</span>
              <input type="number" value={limitM3} onChange={(e) => setLimitM3(e.target.value)} className={FIELD} />
              <span className="block text-slate-400">
                {t('Me’yor bo‘yicha: {n} m³/ga', { n: formatM3(getCropWaterNormM3PerHa(cropType)) })}
              </span>
            </label>
            {operators.length > 0 && !listedId && (
              <label className="sm:col-span-2 block space-y-1">
                <span>{t('Xodim')}</span>
                <select value={operatorUid} onChange={(e) => setOperatorUid(e.target.value)} className={FIELD}>
                  {operators.map((op) => (
                    <option key={op.uid} value={op.uid}>
                      {tName(op.displayName)}{tabletTag(op.tabletId)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button type="submit" disabled={saving} className={BTN_PRIMARY}>
              {saving ? t('Saqlanmoqda...') : t('Saqlash')}
            </button>
            <button type="button" onClick={closeAddModal} className={BTN}>
              {t('Bekor qilish')}
            </button>
          </form>
        </Modal>
      )}

      {/* Multi-Crop Split Editor Modal */}
      {editingSplits && selected && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void saveSplits(e)}
            className="w-full max-w-lg bg-surface border border-line rounded-2xl overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  {t('Ekin taqsimoti')} — {selected.contourNumber}
                </h3>
                <div className="text-xs text-slate-400">
                  {tName(selected.name)} · {t('Umumiy maydon')}: {haText(selected.areaHa)}
                </div>
              </div>
              <button type="button" onClick={() => setEditingSplits(false)}>
                <X className="w-4 h-4 text-slate-400 hover:text-slate-100" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Live sum bar */}
              <div className="p-3 rounded-xl bg-canvas border border-line space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">{t('Taqsimlangan maydon')}</span>
                  <span
                    className={`font-mono tabular-nums font-bold ${
                      draftOver
                        ? 'text-rose-400'
                        : Math.abs(draftTotalHa - selected.areaHa) <= 0.1
                          ? 'text-emerald-400'
                          : 'text-amber-300'
                    }`}
                  >
                    {draftTotalHa.toFixed(1)} / {haText(selected.areaHa)}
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
                    {t('Jami ekin maydoni {ha} ga dan oshmasligi kerak.', { ha: selected.areaHa })}
                  </p>
                )}
              </div>

              {/* Dynamic crop rows */}
              <div className="space-y-2.5">
                {draftPlots.map((row, idx) => (
                  <div
                    key={row.id}
                    className="flex items-center gap-2 bg-canvas border border-line rounded-xl p-2.5"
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
                      className="flex-1 h-9 px-2.5 rounded-lg bg-surface border border-line text-xs text-slate-100 focus:outline-none focus:border-sky-500 min-w-0"
                    >
                      {CROP_CATEGORIES.map((cat) => (
                        <optgroup key={cat.label} label={tData(cat.label)}>
                          {cat.items.map((c) => (
                            <option key={c} value={c}>{tData(c)}</option>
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
                        className="w-20 h-9 px-2 rounded-lg bg-surface border border-line text-xs font-mono text-right text-slate-100 focus:outline-none focus:border-sky-500"
                      />
                      <span className="text-xs text-slate-400 pr-1">{t('ga')}</span>
                    </div>
                    {draftPlots.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraftPlots((prev) => prev.filter((item) => item.id !== row.id))
                        }
                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400"
                        title={t('O‘chirish')}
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
                  className="px-3 py-2 rounded-lg bg-canvas border border-dashed border-sky-500/50 hover:border-sky-400 text-sky-300 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {t('Ekin qo‘shish')}
                </button>
                {draftPlots.length >= 2 && (
                  <button
                    type="button"
                    onClick={splitEqually}
                    className="px-3 py-2 rounded-lg bg-canvas border border-line hover:border-slate-500 text-slate-300 text-xs font-medium"
                  >
                    {t('Teng bo‘lish')}
                  </button>
                )}
              </div>

              {splitError && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                  {splitError}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-line grid grid-cols-2 gap-2">
              <button
                type="submit"
                disabled={savingSplits || draftOver}
                className="h-10 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-semibold text-xs"
              >
                {savingSplits ? t('Saqlanmoqda...') : t('Saqlash')}
              </button>
              <button
                type="button"
                onClick={() => setEditingSplits(false)}
                className="h-10 rounded-lg bg-canvas hover:bg-elevated border border-line text-slate-200 font-semibold text-xs"
              >
                {t('Bekor qilish')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
