import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Droplets,
  Lock,
  MapPin,
  Mic,
  MicOff,
  Pause,
  Pencil,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  Square,
  Trash2,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { haText, limitText, worksOn } from '../lib/fieldText';
import { saveDocRecord, patchDocRecord } from '../lib/dataOps';
import { getFreshFix, NO_FIX, toGpsFix, type GpsFix } from '../lib/gps';
import { savePhotos } from '../lib/savePhotos';
import { t, tData, tName, type TextKey } from '../lib/i18n';
import {
  distanceToField,
  evaluateAntiFraud,
  formatDuration,
  formatM3,
  formatUzTimestamp,
} from '../lib/geo';
import { loadLegacyQueue, loadSyncedHistory, removeLegacyAction } from '../lib/offlineQueue';
import { flushOutbox, setOutboxOwner, waitForDelivery } from '../lib/outbox';
import {
  CROP_CATEGORIES,
  OTHER_CROP_VALUE,
  getCropColor,
  matchExistingCrop,
  normalizeFarmerPlots,
  shortCropLabel,
} from '../lib/crops';
import { LiveCamera, type LiveShot } from './LiveCamera';
import { TabletFieldMap } from './TabletFieldMap';
import { FieldContourMap } from './FieldContourMap';
import type { ActionType, CropPlot, Farmer } from '../types';
import type { PendingItem } from '../hooks/usePendingItems';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { useTabletTelemetry } from '../hooks/useTabletTelemetry';
import { useAuth } from './AuthProvider';
import { FlowInput, parseFlow } from './FlowInput';
import { QrScanner } from './QrScanner';
import { TabletCorrection } from './TabletCorrection';
import { PlaceHint, RemeasurePanel } from './TabletFlow';
import { flowEnteredBy, lossNorm, waterBalance } from '../lib/balance';

interface TabletViewProps {
  data: WorkspaceData;
  globalSearch: string;
  isOnline: boolean;
  pendingItems: PendingItem[];
}

const GPS_MISSING: TextKey =
  'GPS signali topilmadi. Joylashuvga ruxsat bering, ochiq joyga chiqing va rasmni qayta oling.';

type PanelAction = Exclude<ActionType, 'measure'>;
const DURATION_PRESETS = [1, 2, 3, 5, 7, 10];

const REASON_OPTIONS: Record<PanelAction, string[]> = {
  open: [
    'Rejali sug‘orish',
    'Grafik bo‘yicha navbat',
    'Fermer so‘rovi bilan',
  ],
  pause: [
    'Asosiy kanalda suv uzildi',
    'Elektr o‘chdi',
    'Nasos ta’miri',
    'Kanal to‘silib qoldi',
  ],
  close: [
    'Sug‘orish tugadi',
    'Mavsumiy limit to‘ldi',
    'Fermer talabiga ko‘ra',
  ],
};

const SOS_REASONS = [
  'Kanalda suv uzildi',
  'Elektr o‘chdi',
  'Nasos buzildi',
  'Kanal to‘silib qoldi',
  'Bosim tushib ketdi',
];

function formatShortDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}.${mm}.${d.getFullYear()}`;
}

const STATUS_META: Record<Farmer['status'], { label: TextKey; color: string }> = {
  open: { label: 'OCHIQ', color: 'text-emerald-300 border-emerald-500/40 bg-emerald-500/15' },
  paused: { label: 'TO‘XTATILGAN', color: 'text-amber-300 border-amber-500/40 bg-amber-500/15' },
  closed: { label: 'YOPILGAN', color: 'text-slate-300 border-slate-600/50 bg-slate-700/30' },
  over_limit: { label: 'LIMITDAN OSHDI', color: 'text-rose-300 border-rose-500/40 bg-rose-500/15' },
};

function cropText(farmer: Farmer): string {
  const plots = normalizeFarmerPlots(farmer);
  if (plots.length <= 1) return tData(plots[0]?.cropType ?? farmer.cropType);
  return plots.map((p) => `${tData(shortCropLabel(p.cropType))} ${p.areaHa} ${t('ga')}`).join(' + ');
}

interface DraftPlotRow {
  id: string;
  selected: string;
  custom: string;
  areaHa: string;
}

export function TabletView({
  data,
  globalSearch,
  isOnline,
  pendingItems,
}: TabletViewProps) {
  const { profile, isLocalSession } = useAuth();
  const [selectedFarmerId, setSelectedFarmerId] = useState<string>('');
  const [pendingAction, setPendingAction] = useState<PanelAction | null>(null);
  const [durationDays, setDurationDays] = useState<number>(3);
  const [customDays, setCustomDays] = useState<string>('');
  const [flowInput, setFlowInput] = useState('');
  const [selectedCrop, setSelectedCrop] = useState<string>('Paxta');
  const [customCrop, setCustomCrop] = useState<string>('');
  const [selectedPlotId, setSelectedPlotId] = useState<string>('');
  const [editingPlots, setEditingPlots] = useState<boolean>(false);
  const [draftPlots, setDraftPlots] = useState<DraftPlotRow[]>([]);
  const [plotEditError, setPlotEditError] = useState<string | null>(null);
  const [plotSaving, setPlotSaving] = useState<boolean>(false);
  const [showMap, setShowMap] = useState<boolean>(false);
  const [reason, setReason] = useState('');
  const [shots, setShots] = useState<LiveShot[]>([]);
  const [gps, setGps] = useState<GpsFix | null>(null);
  /** A picture has been taken and its position is still being looked for. */
  const [locating, setLocating] = useState(false);
  const batteryPercent = useTabletTelemetry(isLocalSession, gps);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  // Re-read whenever something has been delivered
  const syncedHistory = useMemo(() => loadSyncedHistory(), [pendingItems]);
  const [queueOpen, setQueueOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<'open_fields' | 'farmers' | 'map'>('open_fields');
  const [listening, setListening] = useState(false);
  const [qrInputOpen, setQrInputOpen] = useState(false);
  const [qrCodeText, setQrCodeText] = useState('');

  // 1-tap SOS / Outage report modal state
  const [sosOpen, setSosOpen] = useState(false);
  const [sosReason, setSosReason] = useState(SOS_REASONS[0]);
  const [sosNote, setSosNote] = useState('');
  const [sosFarmerId, setSosFarmerId] = useState('');
  const [sosShots, setSosShots] = useState<LiveShot[]>([]);
  const [sosSending, setSosSending] = useState(false);

  const actionPanelRef = useRef<HTMLDivElement | null>(null);
  const plotEditorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setGps(toGpsFix(pos));
      },
      () => {
        // Its age is shown on screen, and evidence always uses a fresh position
      },
      { enableHighAccuracy: true, maximumAge: 0 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  // Everybody sees their own fields first; a search still finds any field of the district
  const myFarmers = useMemo(() => {
    const own = profile ? data.farmers.filter((f) => worksOn(f, profile)) : [];
    return own.length > 0 ? own : data.farmers;
  }, [data.farmers, profile]);

  const totalAreaHa = useMemo(
    () => myFarmers.reduce((sum, f) => sum + (f.areaHa || 0), 0),
    [myFarmers]
  );

  const openFarmers = useMemo(
    () =>
      myFarmers
        .filter((f) => f.status === 'open')
        .sort((a, b) => (a.plannedEndMs || Number.MAX_SAFE_INTEGER) - (b.plannedEndMs || Number.MAX_SAFE_INTEGER)),
    [myFarmers]
  );

  const openAreaHa = useMemo(
    () => openFarmers.reduce((sum, f) => sum + (f.areaHa || 0), 0),
    [openFarmers]
  );

  const urgentOpenCounts = useMemo(() => {
    let expired = 0;
    let soon = 0;
    for (const f of openFarmers) {
      if (!f.plannedEndMs) continue;
      const remSec = Math.floor((f.plannedEndMs - nowMs) / 1000);
      if (remSec <= 0) expired += 1;
      else if (remSec <= 3 * 3600) soon += 1;
    }
    return { expired, soon, total: expired + soon };
  }, [nowMs, openFarmers]);

  const filteredFarmers = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    const base = q ? data.farmers.filter((f) => activeSection !== 'open_fields' || f.status === 'open') : activeSection === 'open_fields' ? openFarmers : myFarmers;
    return base.filter((f) => {
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        f.farmName.toLowerCase().includes(q) ||
        f.contourNumber.toLowerCase().includes(q) ||
        f.massif.toLowerCase().includes(q)
      );
    });
  }, [activeSection, data.farmers, globalSearch, myFarmers, openFarmers]);

  const irrigationStats = useMemo(() => {
    const map = new Map<string, { openCount: number; lastOpenIso: string }>();
    for (const act of data.waterActions) {
      if (act.actionType === 'open') {
        const prev = map.get(act.farmerId) ?? { openCount: 0, lastOpenIso: '' };
        const newer = !prev.lastOpenIso || act.createdAt > prev.lastOpenIso;
        map.set(act.farmerId, {
          openCount: prev.openCount + 1,
          lastOpenIso: newer ? act.createdAt : prev.lastOpenIso,
        });
      }
    }
    return map;
  }, [data.waterActions]);

  const selectedFarmer = useMemo(() => {
    if (!selectedFarmerId) return null;
    return data.farmers.find((f) => f.id === selectedFarmerId) ?? null;
  }, [data.farmers, selectedFarmerId]);

  const selectedFarmerPlots = useMemo(
    () => (selectedFarmer ? normalizeFarmerPlots(selectedFarmer) : []),
    [selectedFarmer]
  );

  const openFarmerDetail = (farmerId: string) => {
    cancelActionPanel();
    setSelectedPlotId('');
    setEditingPlots(false);
    setPlotEditError(null);
    setShowMap(false);
    setSelectedFarmerId(farmerId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const backToList = () => {
    cancelActionPanel();
    setSelectedPlotId('');
    setEditingPlots(false);
    setPlotEditError(null);
    setShowMap(false);
    setSelectedFarmerId('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectMapPlot = (plotId: string) => {
    setSelectedPlotId(plotId);
    if (pendingAction === 'open') {
      const plot = selectedFarmerPlots.find((p) => p.id === plotId);
      if (plot) {
        const matched = matchExistingCrop(plot.cropType);
        setSelectedCrop(matched.selected);
        setCustomCrop(matched.custom);
      }
    }
  };

  const computeLiveMetrics = (f: Farmer) => {
    const baseSec = f.accumulatedSeconds ?? 0;
    const runningSec =
      f.status === 'open' && f.sessionStartMs
        ? Math.max(0, Math.floor((nowMs - f.sessionStartMs) / 1000))
        : 0;
    const totalSec = baseSec + runningSec;
    const flow = f.status === 'open' ? Math.max(1, f.flowRateLps || 36) : 0;
    const extraM3 = (runningSec * flow) / 1000;
    // todayUsedM3 restarts at midnight, so only the part of the session after it counts today
    const todaySec = Math.min(runningSec, Math.max(0, (nowMs - new Date(nowMs).setHours(0, 0, 0, 0)) / 1000));
    const remainingSec =
      f.status === 'open' && f.plannedEndMs
        ? Math.max(0, Math.floor((f.plannedEndMs - nowMs) / 1000))
        : null;
    const isExpired =
      f.status === 'open' && Boolean(f.plannedEndMs) && nowMs >= (f.plannedEndMs ?? 0);
    const isSoon =
      f.status === 'open' &&
      !isExpired &&
      remainingSec !== null &&
      remainingSec > 0 &&
      remainingSec <= 3 * 3600;
    return {
      totalSec,
      liveUsedM3: f.usedM3 + extraM3,
      liveTodayM3: f.todayUsedM3 + (todaySec * flow) / 1000,
      flowLps: flow,
      remainingSec,
      isExpired,
      isSoon,
    };
  };

  const sendPendingNow = async () => {
    setSyncing(true);
    try {
      await flushOutbox();
    } finally {
      setSyncing(false);
    }
  };

  /** Moves actions stored by older versions of the app into the outbox. */
  const migrateLegacyQueue = async () => {
    if (!profile) return;
    if (isLocalSession) setOutboxOwner(profile.uid);
    try {
      for (const item of loadLegacyQueue().filter((x) => x.operatorUid === profile.uid)) {
        if (item.kind === 'crop_update') {
          await patchDocRecord(isLocalSession, 'farmers', item.farmerId, {
            ...(item.nextCropType ? { cropType: item.nextCropType } : {}),
            ...(item.nextCropPlots && item.nextCropPlots.length > 0
              ? { cropPlots: item.nextCropPlots }
              : {}),
            updatedAt: new Date().toISOString(),
          });
          removeLegacyAction(item.localId);
          continue;
        }
        // Same id on a repeated run, so an interrupted move cannot duplicate the action
        const actionId = `act_${item.localId}_${item.operatorUid}`.slice(0, 90);
        const proofId = item.photoDataUrl ? `ph_${actionId}` : '';

        await saveDocRecord(isLocalSession, 'waterActions', actionId, {
          farmerId: item.farmerId,
          farmerName: item.farmerName,
          farmName: item.farmName,
          contourNumber: item.contourNumber,
          massif: item.massif,
          operatorUid: item.operatorUid,
          operatorName: item.operatorName,
          tabletId: item.tabletId,
          actionType: item.actionType,
          reason: item.reason,
          volumeM3: Number(item.volumeM3.toFixed(1)),
          flowRateLps: item.flowRateLps,
          durationSeconds: item.durationSeconds,
          plannedDurationDays: item.nextPlannedDurationDays ?? 0,
          hasPhoto: Boolean(item.photoDataUrl),
          photoProofId: proofId,
          lat: item.lat,
          lng: item.lng,
          gpsAccuracy: item.gpsAccuracy,
          antiFraudFlag: item.antiFraudFlag,
          distanceFromContourM: item.distanceFromContourM,
          syncedFromOffline: true,
          createdAt: item.createdAt,
        });

        if (item.photoDataUrl) {
          await saveDocRecord(isLocalSession, 'photoProofs', proofId, {
            actionId,
            farmerId: item.farmerId,
            farmerName: item.farmerName,
            operatorUid: item.operatorUid,
            operatorName: item.operatorName,
            tabletId: item.tabletId,
            massif: item.massif,
            actionType: item.actionType,
            reason: item.reason,
            lat: item.lat,
            lng: item.lng,
            gpsAccuracy: item.gpsAccuracy,
            dataUrl: item.photoDataUrl,
            capturedAtLabel: item.capturedAtLabel,
            createdAt: item.createdAt,
          });
        }

        await patchDocRecord(isLocalSession, 'farmers', item.farmerId, {
          status: item.nextStatus,
          sessionStartMs: item.nextSessionStartMs,
          accumulatedSeconds: item.nextAccumulatedSeconds,
          plannedDurationDays: item.nextPlannedDurationDays ?? 0,
          plannedEndMs: item.nextPlannedEndMs ?? 0,
          ...(item.nextCropType ? { cropType: item.nextCropType } : {}),
          ...(item.nextCropPlots && item.nextCropPlots.length > 0
            ? { cropPlots: item.nextCropPlots }
            : {}),
          todayUsedM3: Number(item.nextTodayUsedM3.toFixed(1)),
          usedM3: Number(item.nextUsedM3.toFixed(1)),
          flowRateLps: item.nextFlowRateLps,
          lastReason: item.reason,
          updatedAt: new Date().toISOString(),
        });

        removeLegacyAction(item.localId);
      }
    } catch (err) {
      setFeedback(tData(err instanceof Error ? err.message : 'Sinxronlashda xatolik yuz berdi'));
    }
  };

  useEffect(() => {
    void migrateLegacyQueue();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openPlotEditor = (farmer: Farmer) => {
    const plots = normalizeFarmerPlots(farmer);
    setDraftPlots(
      plots.map((p, idx) => {
        const matched = matchExistingCrop(p.cropType);
        return {
          id: p.id || `plot_${Date.now()}_${idx}`,
          selected: matched.selected,
          custom: matched.custom,
          areaHa: String(p.areaHa),
        };
      })
    );
    setPlotEditError(null);
    setEditingPlots(true);
    window.setTimeout(() => {
      plotEditorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);
  };

  const closePlotEditor = () => {
    setEditingPlots(false);
    setPlotEditError(null);
  };

  const resolveDraftRowCrop = (row: DraftPlotRow) =>
    (row.selected === OTHER_CROP_VALUE ? row.custom : row.selected).trim().slice(0, 60);

  const buildValidatedPlots = (
    farmer: Farmer,
    rows: DraftPlotRow[]
  ): { plots: CropPlot[]; primaryCrop: string; error?: string } => {
    if (rows.length === 0) {
      return { plots: [], primaryCrop: '', error: t('Kamida 1 ta ekin qismi bo‘lishi kerak.') };
    }
    const built: CropPlot[] = [];
    let sum = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const cropName = resolveDraftRowCrop(rows[i]);
      const area = Math.round(Number(rows[i].areaHa) * 10) / 10;
      if (!cropName) {
        return {
          plots: [],
          primaryCrop: '',
          error: t('{n}-qism uchun ekin nomini tanlang yoki yozing.', { n: i + 1 }),
        };
      }
      if (!Number.isFinite(area) || area <= 0) {
        return {
          plots: [],
          primaryCrop: '',
          error: t('{n}-qism ({crop}) uchun gektarni to‘g‘ri kiriting.', { n: i + 1, crop: tData(cropName) }),
        };
      }
      sum = Math.round((sum + area) * 10) / 10;
      built.push({
        id: rows[i].id || `plot_${Date.now()}_${i}`,
        cropType: cropName,
        areaHa: area,
        color: getCropColor(cropName, i),
      });
    }
    if (sum > farmer.areaHa + 0.05) {
      return {
        plots: [],
        primaryCrop: '',
        error: t('Jami {n} ga: dala maydonidan ({ha}) oshib ketdi!', { n: sum, ha: haText(farmer.areaHa) }),
      };
    }
    const largest = built.reduce((best, cur) => (cur.areaHa > best.areaHa ? cur : best), built[0]);
    return {
      plots: built,
      primaryCrop: largest.cropType.slice(0, 60),
    };
  };

  const draftPlotsTotalHa = useMemo(
    () =>
      Math.round(
        draftPlots.reduce((acc, r) => {
          const val = Number(r.areaHa);
          return acc + (Number.isFinite(val) && val > 0 ? val : 0);
        }, 0) * 10
      ) / 10,
    [draftPlots]
  );

  const addDraftPlotRow = () => {
    if (!selectedFarmer || draftPlots.length >= 10) return;
    const remaining = Math.max(0, Math.round((selectedFarmer.areaHa - draftPlotsTotalHa) * 10) / 10);
    setDraftPlots((prev) => [
      ...prev,
      {
        id: `plot_${Date.now()}_${prev.length}`,
        selected: 'Paxta',
        custom: '',
        areaHa: remaining > 0 ? String(remaining) : '',
      },
    ]);
    setPlotEditError(null);
  };

  const splitDraftPlotsEqually = () => {
    if (!selectedFarmer || draftPlots.length === 0) return;
    const count = draftPlots.length;
    const each = Math.floor((selectedFarmer.areaHa / count) * 10) / 10;
    const remainder = Math.round((selectedFarmer.areaHa - each * count) * 10) / 10;
    setDraftPlots((prev) =>
      prev.map((row, idx) => ({
        ...row,
        areaHa: String(
          Math.round((each + (idx === 0 ? remainder : 0)) * 10) / 10
        ),
      }))
    );
    setPlotEditError(null);
  };

  const saveStandalonePlots = async () => {
    if (!selectedFarmer) return;
    const result = buildValidatedPlots(selectedFarmer, draftPlots);
    if (result.error) {
      setPlotEditError(result.error);
      return;
    }
    setPlotSaving(true);
    setPlotEditError(null);
    try {
      await patchDocRecord(isLocalSession, 'farmers', selectedFarmer.id, {
        cropPlots: result.plots,
        cropType: result.primaryCrop,
        updatedAt: new Date().toISOString(),
      });
      const stillExists = result.plots.find((p) => p.id === selectedPlotId);
      const nextSelected = stillExists ?? result.plots[0];
      setSelectedPlotId(result.plots.length > 1 ? nextSelected.id : '');
      const matched = matchExistingCrop(nextSelected.cropType);
      setSelectedCrop(matched.selected);
      setCustomCrop(matched.custom);
      setEditingPlots(false);
      setFeedback(
        isOnline
          ? t('Ekin va gektarlar saqlandi.')
          : t('Ekin va gektarlar planshetda saqlandi, internet kelganda yuboriladi.')
      );
    } catch (err) {
      setPlotEditError(tData(err instanceof Error ? err.message : 'Saqlashda xatolik'));
    } finally {
      setPlotSaving(false);
    }
  };

  const openActionPanel = (farmer: Farmer, action: PanelAction) => {
    // Guard against redundant clicks
    if (action === 'open' && farmer.status === 'open') return;
    if (action === 'pause' && (farmer.status === 'paused' || farmer.status === 'closed' || farmer.status === 'over_limit')) return;
    if (action === 'close' && (farmer.status === 'closed' || farmer.status === 'over_limit')) return;

    setSelectedFarmerId(farmer.id);
    setPendingAction(action);
    setEditingPlots(false);
    setPlotEditError(null);
    setDurationDays(farmer.plannedDurationDays && farmer.plannedDurationDays > 0 ? farmer.plannedDurationDays : 3);
    setCustomDays('');
    setFlowInput('');
    if (action === 'open') {
      const plots = normalizeFarmerPlots(farmer);
      if (plots.length > 1) {
        const existingPlot = plots.find((p) => p.id === selectedPlotId) ?? plots[0];
        setSelectedPlotId(existingPlot.id);
        const matched = matchExistingCrop(existingPlot.cropType);
        setSelectedCrop(matched.selected);
        setCustomCrop(matched.custom);
      } else {
        setSelectedPlotId('');
        const matched = matchExistingCrop(farmer.cropType);
        setSelectedCrop(matched.selected);
        setCustomCrop(matched.custom);
      }
    }
    setReason(REASON_OPTIONS[action][0]);
    setShots([]);
    setFeedback(null);
    window.setTimeout(() => {
      actionPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);
  };

  const cancelActionPanel = () => {
    setPendingAction(null);
    setEditingPlots(false);
    setPlotEditError(null);
    setReason('');
    setShots([]);
  };

  const toggleVoiceReason = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown })
        .webkitSpeechRecognition;
    if (!SpeechRec) {
      setFeedback(t('Bu brauzerda ovozli kiritish qo‘llab-quvvatlanmaydi.'));
      return;
    }
    const rec = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onend: () => void;
      onerror: () => void;
      start: () => void;
    };
    rec.lang = 'uz-UZ';
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (e) => {
      const txt = e.results?.[0]?.[0]?.transcript ?? '';
      if (txt) setReason(txt);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.start();
  };

  const confirmAction = async () => {
    if (!selectedFarmer || !pendingAction || !profile) return;
    const cleanReason = reason.trim();
    if (cleanReason.length < 2) {
      setFeedback(t('Iltimos, sababni kiriting.'));
      return;
    }

    let updatedCropPlots: CropPlot[] | undefined;
    let activePlots = selectedFarmerPlots;
    let primaryCropFromEditor = '';
    if (pendingAction === 'open' && editingPlots) {
      const built = buildValidatedPlots(selectedFarmer, draftPlots);
      if (built.error) {
        setPlotEditError(built.error);
        setFeedback(built.error);
        return;
      }
      updatedCropPlots = built.plots;
      activePlots = built.plots;
      primaryCropFromEditor = built.primaryCrop;
    }

    const chosenPlot =
      pendingAction === 'open' && selectedPlotId && selectedPlotId !== '__all__'
        ? activePlots.find((p) => p.id === selectedPlotId) ?? activePlots[0] ?? null
        : null;

    const resolvedCrop =
      pendingAction === 'open'
        ? (
            selectedPlotId === '__all__'
              ? primaryCropFromEditor || selectedFarmer.cropType
              : chosenPlot
                ? chosenPlot.cropType
                : primaryCropFromEditor ||
                  (selectedCrop === OTHER_CROP_VALUE
                    ? customCrop.trim()
                    : selectedCrop.trim())
          ).slice(0, 60)
        : selectedFarmer.cropType;

    if (pendingAction === 'open' && !resolvedCrop) {
      setFeedback(t('Iltimos, dalaga ekilgan ekin turini tanlang yoki kiriting.'));
      return;
    }

    const measuredFlow = parseFlow(flowInput);
    if (pendingAction === 'open' && measuredFlow === null) {
      setFeedback(t('Necha litr suv ochilganini (l/s) kiriting: hajm shunga qarab hisoblanadi.'));
      return;
    }

    if (data.settings.blockGallery && shots.length === 0) {
      setFeedback(t('Jonli kameradan foto-isbot olish majburiy.'));
      return;
    }

    // Being far away does not block: water is often opened at a gate outside the field.
    // Such an action is flagged and shown on the dispatcher's map instead.
    setSaving(true);
    const fix = shots.length > 0 ? shots[0].fix : await getFreshFix(gps);
    if (!fix && data.settings.requireGpsStamp) {
      setSaving(false);
      setFeedback(t(GPS_MISSING));
      return;
    }
    const place = fix ?? NO_FIX;

    const effectiveDays =
      pendingAction === 'open'
        ? Math.max(1, Math.min(365, Math.round(Number(customDays) || durationDays)))
        : selectedFarmer.plannedDurationDays ?? 0;

    const actionReason =
      pendingAction === 'open' && resolvedCrop
        ? activePlots.length > 1 && selectedPlotId === '__all__'
          ? `${cleanReason} · Butun dala (${haText(selectedFarmer.areaHa, 'ga')})`.slice(0, 240)
          : activePlots.length > 1 && chosenPlot
            ? `${cleanReason} · ${chosenPlot.cropType} (${haText(chosenPlot.areaHa, 'ga')})`.slice(0, 240)
            : `${cleanReason} · Ekin: ${resolvedCrop}`.slice(0, 240)
        : cleanReason;

    const nextFarmerCropType = primaryCropFromEditor || resolvedCrop;

    setFeedback(null);
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const live = computeLiveMetrics(selectedFarmer);
    const { flag, distanceMeters } = evaluateAntiFraud(
      place.lat,
      place.lng,
      selectedFarmer,
      place.accuracy,
      data.settings
    );

    const nextStatus: Farmer['status'] =
      pendingAction === 'open'
        ? 'open'
        : pendingAction === 'pause'
          ? 'paused'
          : selectedFarmer.seasonalLimitM3 > 0 && live.liveUsedM3 > selectedFarmer.seasonalLimitM3
            ? 'over_limit'
            : 'closed';
    const nextSessionStartMs = pendingAction === 'open' ? now : 0;
    const nextAccumulatedSeconds =
      pendingAction === 'pause' ? live.totalSec : pendingAction === 'close' ? 0 : live.totalSec;
    const nextFlowRateLps = pendingAction === 'open' ? (measuredFlow ?? 0) : 0;
    const nextPlannedDurationDays = pendingAction === 'close' ? 0 : effectiveDays;
    const nextPlannedEndMs =
      pendingAction === 'open'
        ? now + effectiveDays * 24 * 3600 * 1000
        : pendingAction === 'pause'
          ? selectedFarmer.plannedEndMs ?? 0
          : 0;

    const actionId = `act_${now}_${Math.random().toString(36).slice(2, 6)}`;
    const proofId = shots.length > 0 ? `ph_${actionId}` : '';

    try {
      await saveDocRecord(isLocalSession, 'waterActions', actionId, {
        farmerId: selectedFarmer.id,
        farmerName: selectedFarmer.name,
        farmName: selectedFarmer.farmName,
        contourNumber: selectedFarmer.contourNumber,
        massif: selectedFarmer.massif,
        operatorUid: profile.uid,
        operatorName: profile.displayName,
        tabletId: profile.tabletId,
        actionType: pendingAction,
        reason: actionReason,
        volumeM3: Number(live.liveUsedM3.toFixed(1)),
        flowRateLps: nextFlowRateLps,
        durationSeconds: live.totalSec,
        plannedDurationDays: nextPlannedDurationDays,
        hasPhoto: shots.length > 0,
        photoProofId: proofId,
        lat: place.lat,
        lng: place.lng,
        gpsAccuracy: place.accuracy,
        antiFraudFlag: flag,
        distanceFromContourM: distanceMeters,
        syncedFromOffline: !isOnline,
        createdAt: nowIso,
      });

      await savePhotos(isLocalSession, proofId, shots, {
        actionId,
        farmerId: selectedFarmer.id,
        farmerName: selectedFarmer.name,
        operatorUid: profile.uid,
        operatorName: profile.displayName,
        tabletId: profile.tabletId,
        massif: selectedFarmer.massif,
        actionType: pendingAction,
        reason: actionReason,
        createdAt: nowIso,
      });

      await patchDocRecord(isLocalSession, 'farmers', selectedFarmer.id, {
        status: nextStatus,
        sessionStartMs: nextSessionStartMs,
        accumulatedSeconds: nextAccumulatedSeconds,
        plannedDurationDays: nextPlannedDurationDays,
        plannedEndMs: nextPlannedEndMs,
        cropType: nextFarmerCropType,
        ...(updatedCropPlots ? { cropPlots: updatedCropPlots } : {}),
        todayUsedM3: Number(live.liveTodayM3.toFixed(1)),
        usedM3: Number(live.liveUsedM3.toFixed(1)),
        flowRateLps: nextFlowRateLps,
        lastReason: actionReason,
        updatedAt: nowIso,
      });

      cancelActionPanel();
      const done =
        pendingAction === 'open'
          ? t('Suv {n} kunga ochildi: {lps} l/s ({crop}).', { n: effectiveDays, lps: nextFlowRateLps, crop: tData(resolvedCrop) })
          : pendingAction === 'pause'
            ? t('Suv vaqtincha to‘xtatildi.')
            : t('Suv yakuniy yopildi.');
      setFeedback(
        isOnline ? done : `${done} ${t('Internet yo‘q: amal planshetda saqlandi, aloqa kelgach yuboriladi.')}`
      );
    } catch (err) {
      setFeedback(tData(err instanceof Error ? err.message : 'Saqlashda xatolik'));
    } finally {
      setSaving(false);
    }
  };

  const handleQrMatch = (text = qrCodeText) => {
    const code = text.trim().toLowerCase().replace(/^suv:/, '');
    if (!code) return;
    const plain = (v: string) => v.toLowerCase().replace(/^#/, '');
    const match =
      data.farmers.find((f) => f.id.toLowerCase() === code || plain(f.contourNumber) === plain(code)) ??
      data.farmers.find((f) => f.contourNumber.toLowerCase().includes(code));
    if (match) {
      if (activeSection === 'open_fields' && match.status !== 'open') {
        setActiveSection('farmers');
      }
      openFarmerDetail(match.id);
      setQrInputOpen(false);
      setQrCodeText('');
    } else {
      setFeedback(t('Kontur topilmadi.'));
    }
  };

  const openSosModal = () => {
    cancelActionPanel();
    setSosReason(SOS_REASONS[0]);
    setSosNote('');
    setSosFarmerId(selectedFarmer?.id || data.farmers[0]?.id || '');
    setSosShots([]);
    setSosOpen(true);
  };

  const closeSosModal = () => {
    setSosOpen(false);
  };

  const submitSosReport = async () => {
    if (!profile) return;
    const targetFarmer = data.farmers.find((f) => f.id === sosFarmerId);
    const combinedReason = (
      sosNote.trim() ? `${sosReason}: ${sosNote.trim()}` : sosReason
    ).slice(0, 280);
    if (combinedReason.length < 2) {
      setFeedback(t('Avariya sababini tanlang.'));
      return;
    }

    setSosSending(true);
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const code = `#AV-${String(now).slice(-4)}`;
    const incId = `inc_${now}_${Math.random().toString(36).slice(2, 5)}`;
    const locationLabel = (
      targetFarmer
        ? `${targetFarmer.farmName}, Kontur ${targetFarmer.contourNumber}`
        : profile.assignedMassif
    ).slice(0, 140);
    const massif = (targetFarmer?.massif || profile.assignedMassif || 'Ziyovuddin massivi').slice(0, 80);

    try {
      await saveDocRecord(isLocalSession, 'incidents', incId, {
        code,
        locationLabel,
        massif,
        kind: 'outage',
        reason: combinedReason,
        responsibleUid: profile.uid,
        responsibleName: profile.displayName,
        tabletId: profile.tabletId,
        status: 'in_progress',
        savedVolumeM3: 0,
        startedLabel: formatUzTimestamp(new Date(now)),
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      if (targetFarmer) {
        await savePhotos(isLocalSession, `ph_${incId}`, sosShots, {
          actionId: incId,
          farmerId: targetFarmer.id,
          farmerName: targetFarmer.name,
          operatorUid: profile.uid,
          operatorName: profile.displayName,
          tabletId: profile.tabletId,
          massif,
          actionType: 'pause',
          reason: `AVARIYA ${code}: ${combinedReason}`.slice(0, 300),
          createdAt: nowIso,
        });
      }

      const delivered = isLocalSession ? await waitForDelivery() : navigator.onLine;
      closeSosModal();
      setFeedback(
        delivered
          ? t('Avariya xabari ({code}) dispetcherga yuborildi.', { code })
          : t('Avariya xabari ({code}) HALI YUBORILMADI: planshetda saqlandi, aloqa kelgach yuboriladi. Shoshilinch bo‘lsa, dispetcherga telefon qiling.', { code })
      );
    } catch (err) {
      setFeedback(
        tData(err instanceof Error ? err.message : 'Avariya xabarini yuborishda xatolik.')
      );
    } finally {
      setSosSending(false);
    }
  };

  const farmerHistory = useMemo(
    () =>
      selectedFarmer
        ? data.waterActions.filter((a) => a.farmerId === selectedFarmer.id).slice(0, 6)
        : [],
    [data.waterActions, selectedFarmer]
  );

  const balance = useMemo(
    () => waterBalance(data.hydroposts, data.farmers, lossNorm(data.settings)),
    [data.farmers, data.hydroposts, data.settings]
  );
  const placeOf = (f: Farmer) => balance.find((b) => b.post.id === f.hydropostId);
  const previousFlow = selectedFarmer
    ? (flowEnteredBy(selectedFarmer.id, data.waterActions)?.flowRateLps ?? null)
    : null;

  const shownFix = shots.length > 0 ? shots[0].fix : gps;
  const sosFarmer = data.farmers.find((f) => f.id === sosFarmerId);
  const selectedLive = selectedFarmer ? computeLiveMetrics(selectedFarmer) : null;

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      {/* Compact Tablet Telemetry Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-surface border border-line rounded-xl px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-3 text-slate-300">
          <span className="font-semibold text-slate-100">{tName(profile?.displayName ?? '')}</span>
          <span className="text-slate-600">·</span>
          <span className="font-mono text-sky-400">#{profile?.tabletId}</span>
          <span className="text-slate-600">·</span>
          <span className={`inline-flex items-center gap-1 ${gps && nowMs - gps.at < 60_000 ? 'text-emerald-400' : 'text-amber-400'}`}>
            <MapPin className="w-3.5 h-3.5" />
            {gps
              ? `GPS ±${gps.accuracy} m${nowMs - gps.at < 60_000 ? '' : ` · ${t('{n} daq oldin', { n: Math.floor((nowMs - gps.at) / 60_000) })}`}`
              : t('GPS kutilmoqda')}
          </span>
          <span className="text-slate-600">·</span>
          <span className="font-mono tabular-nums text-slate-300">
            {t('Batareya')} {batteryPercent === null ? '—' : `${batteryPercent}%`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openSosModal}
            className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/40 hover:bg-rose-500/25 text-rose-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            {t('Avariya')}
          </button>
          <button
            type="button"
            onClick={() => setQueueOpen(true)}
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
              pendingItems.length > 0
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                : 'bg-canvas border-line hover:border-sky-500/50 text-slate-200'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {t('Oflayn navbat')}{pendingItems.length > 0 ? ` (${pendingItems.length})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setQrInputOpen((v) => !v)}
            className="px-2.5 py-1.5 rounded-lg bg-canvas border border-line hover:border-sky-500/50 text-slate-200 inline-flex items-center gap-1.5 transition-colors"
          >
            <QrCode className="w-3.5 h-3.5 text-sky-400" />
            {t('QR / Kontur')}
          </button>
        </div>
      </div>

      {/* Show 3-section switcher & QR search only on the List / Map screen */}
      {!selectedFarmer && (
        <>
          {/* Three Main Sections Switcher: 1) Suv ochilganlar, 2) Fermerlar, 3) Paxtachi xaritasi */}
          <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={() => {
                cancelActionPanel();
                setSelectedFarmerId('');
                setActiveSection('open_fields');
              }}
              className={`flex items-center justify-between gap-2 px-3 py-2.5 sm:px-3.5 sm:py-3 rounded-xl border text-left transition-all ${
                activeSection === 'open_fields'
                  ? 'bg-emerald-500 text-slate-950 border-emerald-200 shadow-md ring-2 ring-emerald-400/40'
                  : 'bg-surface border-slate-700/80 text-slate-200 hover:border-emerald-500/60'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center shrink-0 ${
                    activeSection === 'open_fields'
                      ? 'bg-slate-950/15 text-slate-950'
                      : 'bg-canvas text-emerald-400 border border-slate-700/80'
                  }`}
                >
                  <Droplets className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-semibold truncate leading-tight">
                    <span className="sm:hidden">{t('Ochiq')}</span>
                    <span className="hidden sm:inline">{t('Suv ochilganlar')}</span>
                  </div>
                  <div
                    className={`text-[11px] font-mono tabular-nums truncate mt-0.5 ${
                      activeSection === 'open_fields' ? 'text-slate-900 font-medium' : 'text-slate-400'
                    }`}
                  >
                    {openAreaHa.toFixed(0)} {t('ga')}
                    {urgentOpenCounts.expired > 0 && (
                      <span
                        className={`ml-1 font-sans font-semibold ${
                          activeSection === 'open_fields' ? 'text-rose-900' : 'text-rose-400'
                        }`}
                      >
                        · {urgentOpenCounts.expired}!
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <span
                className={`hidden sm:inline-flex min-w-[28px] h-7 px-2 rounded-lg font-mono tabular-nums text-xs font-semibold items-center justify-center shrink-0 ${
                  activeSection === 'open_fields'
                    ? 'bg-slate-950 text-emerald-300'
                    : 'bg-canvas text-emerald-300 border border-slate-700/80'
                }`}
              >
                {openFarmers.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                cancelActionPanel();
                setSelectedFarmerId('');
                setActiveSection('farmers');
              }}
              className={`flex items-center justify-between gap-2 px-3 py-2.5 sm:px-3.5 sm:py-3 rounded-xl border text-left transition-all ${
                activeSection === 'farmers'
                  ? 'bg-sky-500 text-slate-950 border-sky-200 shadow-md ring-2 ring-sky-400/40'
                  : 'bg-surface border-slate-700/80 text-slate-200 hover:border-sky-500/60'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center shrink-0 ${
                    activeSection === 'farmers'
                      ? 'bg-slate-950/15 text-slate-950'
                      : 'bg-canvas text-sky-400 border border-slate-700/80'
                  }`}
                >
                  <Users className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-semibold truncate leading-tight">
                    {t('Fermerlar')}
                  </div>
                  <div
                    className={`text-[11px] font-mono tabular-nums truncate mt-0.5 ${
                      activeSection === 'farmers' ? 'text-slate-900 font-medium' : 'text-slate-400'
                    }`}
                  >
                    {haText(Math.round(totalAreaHa))}
                  </div>
                </div>
              </div>
              <span
                className={`hidden sm:inline-flex min-w-[28px] h-7 px-2 rounded-lg font-mono tabular-nums text-xs font-semibold items-center justify-center shrink-0 ${
                  activeSection === 'farmers'
                    ? 'bg-slate-950 text-sky-300'
                    : 'bg-canvas text-sky-300 border border-slate-700/80'
                }`}
              >
                {myFarmers.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                cancelActionPanel();
                setSelectedFarmerId('');
                setActiveSection('map');
              }}
              className={`flex items-center justify-between gap-2 px-3 py-2.5 sm:px-3.5 sm:py-3 rounded-xl border text-left transition-all ${
                activeSection === 'map'
                  ? 'bg-indigo-500 text-white border-indigo-200 shadow-md ring-2 ring-indigo-400/40'
                  : 'bg-surface border-slate-700/80 text-slate-200 hover:border-indigo-500/60'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center shrink-0 ${
                    activeSection === 'map'
                      ? 'bg-white/20 text-white'
                      : 'bg-canvas text-indigo-400 border border-slate-700/80'
                  }`}
                >
                  <MapPin className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-semibold truncate leading-tight">
                    <span className="sm:hidden">{t('Xarita')}</span>
                    <span className="hidden sm:inline">{t('Paxtachi xaritasi')}</span>
                  </div>
                  <div
                    className={`text-[11px] truncate mt-0.5 ${
                      activeSection === 'map' ? 'text-indigo-100' : 'text-slate-400'
                    }`}
                  >
                    {t('{n} ta dala', { n: myFarmers.length })}
                  </div>
                </div>
              </div>
            </button>
          </div>

          {qrInputOpen && (
            <div className="bg-surface border border-line rounded-xl p-3 space-y-3">
              <QrScanner onResult={handleQrMatch} />
              <div className="flex items-center gap-2">
              <input
                type="text"
                value={qrCodeText}
                onChange={(e) => setQrCodeText(e.target.value)}
                placeholder={t('Kontur raqami (masalan: 412)...')}
                className="flex-1 h-10 px-3 rounded-lg bg-canvas border border-line text-sm text-slate-100 focus:outline-none focus:border-sky-500"
              />
              <button
                type="button"
                onClick={() => handleQrMatch()}
                className="h-10 px-4 rounded-lg bg-sky-500 text-slate-950 text-xs font-semibold"
              >
                {t('Ochish')}
              </button>
              </div>
            </div>
          )}
        </>
      )}

      {!isOnline && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 flex items-center gap-2">
          <WifiOff className="w-4 h-4 shrink-0" />
          {t('Oflayn rejim faol. Amallar va rasmlar planshetda saqlanadi, aloqa tiklangach avtomatik yuboriladi.')}
        </div>
      )}

      {feedback && (
        <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-200 flex items-center justify-between gap-2">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Screen 2: Selected Farmer / Field Full Detail Screen */}
      {selectedFarmer && selectedLive ? (
        (() => {
          const isOpen = selectedFarmer.status === 'open';
          const isPaused = selectedFarmer.status === 'paused';
          const isClosed =
            selectedFarmer.status === 'closed' || selectedFarmer.status === 'over_limit';
          const openDisabled = isOpen;
          const pauseDisabled = isPaused || isClosed;
          const closeDisabled = isClosed;
          const openSelected = pendingAction === 'open';
          const pauseSelected = pendingAction === 'pause';
          const closeSelected = pendingAction === 'close';
          const limitPct = selectedFarmer.seasonalLimitM3 > 0
            ? Math.min(100, Math.round((selectedLive.liveUsedM3 / selectedFarmer.seasonalLimitM3) * 100))
            : 0;

          const plotEditor = (
            <div
              ref={plotEditorRef}
              className="p-4 sm:p-5 rounded-2xl bg-canvas border-2 border-emerald-500/70 space-y-3 shadow-xl scroll-mt-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-base font-semibold text-white">
                  {t('Ekin va gektarlarni kiritish')}
                </span>
                {(() => {
                  const rem =
                    Math.round((selectedFarmer.areaHa - draftPlotsTotalHa) * 10) / 10;
                  const over = rem < -0.05;
                  return (
                    <span
                      className={`px-3 py-1 rounded-lg font-mono text-xs sm:text-sm font-semibold border ${
                        over
                          ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                          : Math.abs(rem) <= 0.05
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                            : 'bg-amber-500/20 border-amber-400 text-amber-200'
                      }`}
                    >
                      {draftPlotsTotalHa} / {haText(selectedFarmer.areaHa)}
                      {over
                        ? ` (${t('{n} ga oshdi', { n: Math.abs(rem) })})`
                        : rem > 0.05
                          ? ` (${t('{n} ga qoldi', { n: rem })})`
                          : ''}
                    </span>
                  );
                })()}
              </div>

              <div className="space-y-2.5">
                {draftPlots.map((row, idx) => {
                  const dotColor = getCropColor(resolveDraftRowCrop(row) || 'Paxta', idx);
                  return (
                    <div
                      key={row.id}
                      className="p-3 rounded-xl bg-slate-900 border border-slate-700 space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="w-4 h-4 rounded-full shrink-0 ring-2 ring-white/80"
                          style={{ backgroundColor: dotColor }}
                        />
                        <select
                          value={row.selected}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraftPlots((prev) =>
                              prev.map((r) =>
                                r.id === row.id ? { ...r, selected: val } : r
                              )
                            );
                            setPlotEditError(null);
                          }}
                          className="flex-1 min-w-0 h-12 px-3 rounded-xl bg-canvas border-2 border-slate-700 text-base font-bold text-white focus:outline-none focus:border-emerald-400"
                        >
                          {CROP_CATEGORIES.map((cat) => (
                            <optgroup key={cat.label} label={tData(cat.label)}>
                              {cat.items.map((crop) => (
                                <option key={crop} value={crop}>
                                  {tData(crop)}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                          <option value={OTHER_CROP_VALUE}>{t('Boshqa ekin (yozish)')}</option>
                        </select>
                        {draftPlots.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              setDraftPlots((prev) => prev.filter((r) => r.id !== row.id));
                              setPlotEditError(null);
                            }}
                            aria-label={t('O‘chirish')}
                            className="w-12 h-12 shrink-0 rounded-xl bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/50 text-rose-300 inline-flex items-center justify-center"
                          >
                            <Trash2 className="w-5 h-5" />
                          </button>
                        )}
                      </div>
                      {row.selected === OTHER_CROP_VALUE && (
                        <input
                          type="text"
                          value={row.custom}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraftPlots((prev) =>
                              prev.map((r) =>
                                r.id === row.id ? { ...r, custom: val } : r
                              )
                            );
                            setPlotEditError(null);
                          }}
                          maxLength={60}
                          placeholder={t('Ekin nomini yozing...')}
                          className="w-full h-12 px-3 rounded-xl bg-canvas border-2 border-slate-700 text-base text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                        />
                      )}
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-300 shrink-0">
                          {t('Maydon:')}
                        </span>
                        <input
                          type="number"
                          step="0.1"
                          min="0.1"
                          max={selectedFarmer.areaHa}
                          value={row.areaHa}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraftPlots((prev) =>
                              prev.map((r) =>
                                r.id === row.id ? { ...r, areaHa: val } : r
                              )
                            );
                            setPlotEditError(null);
                          }}
                          placeholder="0.0"
                          className="flex-1 h-12 px-3 rounded-xl bg-canvas border-2 border-slate-700 text-base font-mono font-semibold text-sky-300 focus:outline-none focus:border-emerald-400"
                        />
                        <span className="text-base font-semibold text-slate-200 w-8">{t('ga')}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={draftPlots.length >= 10}
                  onClick={addDraftPlotRow}
                  className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border-2 border-slate-600 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  {t('Ekin qo‘shish')}
                </button>
                <button
                  type="button"
                  onClick={splitDraftPlotsEqually}
                  className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 border-2 border-slate-600 text-sky-300 text-sm font-semibold"
                >
                  {t('Teng bo‘lish')}
                </button>
              </div>

              {plotEditError && (
                <p className="text-sm font-bold text-rose-300 bg-rose-500/15 border border-rose-500/40 rounded-xl px-3 py-2">
                  {plotEditError}
                </p>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  disabled={plotSaving}
                  onClick={() => void saveStandalonePlots()}
                  className="h-13 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-base inline-flex items-center justify-center gap-1.5"
                >
                  <Check className="w-5 h-5" />
                  {plotSaving ? t('Saqlanmoqda...') : t('Saqlash')}
                </button>
                <button
                  type="button"
                  onClick={closePlotEditor}
                  className="h-13 rounded-xl bg-slate-800 hover:bg-slate-700 border-2 border-slate-600 text-slate-100 font-bold text-base"
                >
                  {t('Bekor qilish')}
                </button>
              </div>
            </div>
          );

          return (
            <div className="space-y-3.5">
              {/* Back button */}
              <button
                type="button"
                onClick={backToList}
                className="h-10 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-surface border border-slate-700 hover:border-sky-400 text-sm font-medium text-slate-100 transition-colors"
              >
                <ArrowLeft className="w-4 h-4 text-sky-400" />
                {t('Orqaga')}
              </button>

              <div className="bg-surface border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
                {/* Header */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <h2 className="text-xl sm:text-2xl font-semibold text-white tracking-tight leading-snug">
                      {tName(selectedFarmer.name)}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-medium text-sky-300">
                      <span>{selectedFarmer.contourNumber} · {haText(selectedFarmer.areaHa)}</span>
                      <span className="text-slate-300 font-normal">
                        {cropText(selectedFarmer)}
                      </span>
                      {selectedFarmer.areaHa > 0 && <button
                        type="button"
                        onClick={() =>
                          editingPlots ? closePlotEditor() : openPlotEditor(selectedFarmer)
                        }
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-all ${
                          editingPlots
                            ? 'bg-emerald-500 text-slate-950 border-emerald-200'
                            : 'bg-canvas border-sky-500/50 text-sky-200 hover:bg-sky-500/15'
                        }`}
                      >
                        <Pencil className="w-3 h-3" />
                        {t('Ekin / ga')}
                      </button>}
                    </div>
                  </div>
                  <span
                    className={`px-3 py-1.5 rounded-lg border text-xs font-semibold tracking-wide whitespace-nowrap shrink-0 ${
                      isOpen && selectedLive.isExpired
                        ? 'bg-rose-500 text-white border-rose-300 shadow'
                        : isOpen && selectedLive.isSoon
                          ? 'bg-amber-400 text-slate-950 border-amber-200 shadow'
                          : isOpen
                            ? 'bg-emerald-500 text-slate-950 border-emerald-200 shadow'
                            : isPaused
                              ? 'bg-amber-400 text-slate-950 border-amber-200 shadow'
                              : 'bg-slate-700 text-slate-100 border-slate-500'
                    }`}
                  >
                    {isOpen && selectedLive.isExpired
                      ? t('MUDDAT O‘TDI')
                      : isOpen && selectedLive.isSoon
                        ? t('TEZ ORADA')
                        : isOpen
                          ? t('● SUV OCHIQ')
                          : isPaused
                            ? t('TO‘XTATILGAN')
                            : t('YOPILGAN')}
                  </span>
                </div>

                {/* Deadline banner when open */}
                {isOpen && selectedFarmer.plannedEndMs ? (
                  <div
                    className={`px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm flex flex-wrap items-center justify-between gap-2 font-medium ${
                      selectedLive.isExpired
                        ? 'bg-rose-500/15 border-rose-400/70 text-rose-100'
                        : selectedLive.isSoon
                          ? 'bg-amber-500/15 border-amber-400/70 text-amber-100'
                          : 'bg-emerald-500/10 border-emerald-500/50 text-emerald-200'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      {selectedLive.isExpired || selectedLive.isSoon ? (
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                      ) : (
                        <Clock className="w-4 h-4 shrink-0" />
                      )}
                      {selectedLive.isExpired
                        ? t('Muddati o‘tdi, YOPING!')
                        : `${t('Qoldi')}: ${formatDuration(selectedLive.remainingSec ?? 0)}`}
                    </span>
                    <span className="font-mono tabular-nums text-xs">
                      {formatUzTimestamp(new Date(selectedFarmer.plannedEndMs))}
                    </span>
                  </div>
                ) : null}

                {/* Clear state-locked action buttons */}
                <div className="grid grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    disabled={openDisabled}
                    onClick={() => openActionPanel(selectedFarmer, 'open')}
                    className={`min-h-[62px] sm:min-h-[66px] px-2 rounded-xl font-semibold text-xs sm:text-sm tracking-wide flex flex-col items-center justify-center gap-1 transition-all border ${
                      openDisabled
                        ? 'bg-emerald-500 text-slate-950 border-white ring-2 ring-emerald-400/60 shadow-lg cursor-default'
                        : openSelected
                          ? 'bg-emerald-400 text-slate-950 border-white ring-2 ring-white shadow-lg'
                          : pendingAction
                            ? 'bg-canvas border-emerald-900 text-emerald-400/50 opacity-50 hover:opacity-100'
                            : 'bg-canvas border-emerald-400/80 text-emerald-300 hover:bg-emerald-500 hover:text-slate-950'
                    }`}
                  >
                    {openDisabled ? (
                      <>
                        <CheckCircle2 className="w-5 h-5 shrink-0" />
                        <span>{t('OCHILGAN')}</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-5 h-5 fill-current shrink-0" />
                        <span>{isPaused ? t('DAVOM') : t('OCHISH')}</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={pauseDisabled}
                    onClick={() => openActionPanel(selectedFarmer, 'pause')}
                    className={`min-h-[62px] sm:min-h-[66px] px-2 rounded-xl font-semibold text-xs sm:text-sm tracking-wide flex flex-col items-center justify-center gap-1 transition-all border ${
                      isPaused
                        ? 'bg-amber-400 text-slate-950 border-white ring-2 ring-amber-300/60 shadow-lg cursor-default'
                        : pauseDisabled
                          ? 'bg-canvas border-slate-800 text-slate-600 opacity-40 cursor-not-allowed'
                          : pauseSelected
                            ? 'bg-amber-400 text-slate-950 border-white ring-2 ring-white shadow-lg'
                            : pendingAction
                              ? 'bg-canvas border-amber-900 text-amber-400/50 opacity-50 hover:opacity-100'
                              : 'bg-canvas border-amber-400/80 text-amber-300 hover:bg-amber-400 hover:text-slate-950'
                    }`}
                  >
                    {isPaused ? (
                      <>
                        <CheckCircle2 className="w-5 h-5 shrink-0" />
                        <span>{t('PAUZADA')}</span>
                      </>
                    ) : (
                      <>
                        <Pause className="w-5 h-5 fill-current shrink-0" />
                        <span>{t('TO‘XTATISH')}</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={closeDisabled}
                    onClick={() => openActionPanel(selectedFarmer, 'close')}
                    className={`min-h-[62px] sm:min-h-[66px] px-2 rounded-xl font-semibold text-xs sm:text-sm tracking-wide flex flex-col items-center justify-center gap-1 transition-all border ${
                      closeDisabled
                        ? 'bg-slate-600 text-white border-white ring-2 ring-slate-400/40 shadow-lg cursor-default'
                        : closeSelected
                          ? 'bg-rose-500 text-white border-white ring-2 ring-white shadow-lg'
                          : pendingAction
                            ? 'bg-canvas border-rose-950 text-rose-400/50 opacity-50 hover:opacity-100'
                            : 'bg-canvas border-rose-500/80 text-rose-300 hover:bg-rose-500 hover:text-white'
                    }`}
                  >
                    {closeDisabled ? (
                      <>
                        <Lock className="w-5 h-5 shrink-0" />
                        <span>{t('YOPILGAN')}</span>
                      </>
                    ) : (
                      <>
                        <Square className="w-5 h-5 fill-current shrink-0" />
                        <span>{t('YOPISH')}</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Action confirmation menu — renders IMMEDIATELY right below the 3 buttons */}
                {pendingAction && (
                  <div
                    ref={actionPanelRef}
                    className={`p-4 rounded-xl border space-y-4 shadow-lg scroll-mt-4 ${
                      pendingAction === 'open'
                        ? 'bg-emerald-500/[0.06] border-emerald-400/60'
                        : pendingAction === 'pause'
                          ? 'bg-amber-500/[0.06] border-amber-400/60'
                          : 'bg-rose-500/[0.06] border-rose-400/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-sm sm:text-base font-semibold ${
                          pendingAction === 'open'
                            ? 'text-emerald-300'
                            : pendingAction === 'pause'
                              ? 'text-amber-300'
                              : 'text-rose-300'
                        }`}
                      >
                        {pendingAction === 'open'
                          ? t('Suv ochishni tasdiqlash')
                          : pendingAction === 'pause'
                            ? t('Suvni to‘xtatish (pauza)')
                            : t('Suvni yakuniy yopish')}
                      </span>
                      <div className="flex items-center gap-2">
                        {data.settings.blockGallery && (
                          <span className="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-600 text-[11px] font-medium text-slate-200 whitespace-nowrap">
                            {t('Foto majburiy')}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={cancelActionPanel}
                          aria-label={t('Yopish')}
                          className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 inline-flex items-center justify-center"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {pendingAction === 'open' && (
                      <div className="space-y-5">
                        {/* Duration */}
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between text-base">
                            <span className="font-bold text-white">{t('Muddat')}</span>
                            <span className="font-mono text-sky-300 font-semibold">
                              {t('{n} kun', { n: Math.max(1, Math.round(Number(customDays) || durationDays)) })}
                            </span>
                          </div>
                          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                            {DURATION_PRESETS.map((d) => {
                              const active = !customDays && durationDays === d;
                              return (
                                <button
                                  key={d}
                                  type="button"
                                  onClick={() => {
                                    setDurationDays(d);
                                    setCustomDays('');
                                  }}
                                  className={`h-12 rounded-xl text-sm font-semibold border-2 transition-all ${
                                    active
                                      ? 'bg-sky-400 text-slate-950 border-white ring-2 ring-sky-300/60 shadow'
                                      : 'bg-canvas text-slate-100 border-slate-700 hover:border-sky-400'
                                  }`}
                                >
                                  {t('{n} kun', { n: d })}
                                </button>
                              );
                            })}
                          </div>
                          <input
                            type="number"
                            min={1}
                            max={365}
                            value={customDays}
                            onChange={(e) => setCustomDays(e.target.value)}
                            placeholder={t('Boshqa kun soni...')}
                            className="w-full h-12 px-4 rounded-xl bg-canvas border-2 border-slate-700 text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                          />
                        </div>

                        <div className="space-y-2.5">
                          <FlowInput
                            key={selectedFarmer.id}
                            label={t('Necha litr suv ochildi? (l/s)')}
                            value={flowInput}
                            onChange={setFlowInput}
                            previous={previousFlow}
                          />
                          <PlaceHint farmerId={selectedFarmer.id} balance={placeOf(selectedFarmer)} entered={parseFlow(flowInput)} />
                        </div>

                        {/* Crop & Split-Plot Selection + Inline Worker Editor */}
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="text-base font-bold text-white">
                              {selectedFarmerPlots.length > 1
                                ? t('Qaysi bo‘lak?')
                                : t('Ekin turi')}
                            </label>
                            {selectedFarmer.areaHa > 0 && <button
                              type="button"
                              onClick={() =>
                                editingPlots ? closePlotEditor() : openPlotEditor(selectedFarmer)
                              }
                              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border-2 text-xs sm:text-sm font-semibold transition-all ${
                                editingPlots
                                  ? 'bg-slate-700 border-slate-400 text-white'
                                  : 'bg-canvas border-emerald-400/80 text-emerald-300 hover:bg-emerald-500/20'
                              }`}
                            >
                              {editingPlots ? (
                                <>
                                  <X className="w-3.5 h-3.5" />
                                  {t('Muharrirni yopish')}
                                </>
                              ) : (
                                <>
                                  <Pencil className="w-3.5 h-3.5" />
                                  {t('Ekin / ga kiritish')}
                                </>
                              )}
                            </button>}
                          </div>

                          {editingPlots ? (
                            plotEditor
                          ) : selectedFarmerPlots.length > 1 ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              {selectedFarmerPlots.map((plot) => {
                                const active = selectedPlotId === plot.id;
                                return (
                                  <button
                                    key={plot.id}
                                    type="button"
                                    onClick={() => handleSelectMapPlot(plot.id)}
                                    className={`min-h-[54px] px-4 py-2 rounded-xl border-2 text-left flex items-center justify-between gap-2 transition-all ${
                                      active
                                        ? 'bg-slate-800 text-white border-white ring-2 ring-emerald-400 shadow-lg font-semibold'
                                        : 'bg-canvas border-slate-700 text-slate-200 hover:border-slate-400 font-bold'
                                    }`}
                                  >
                                    <span className="inline-flex items-center gap-2.5 min-w-0">
                                      <span
                                        className={`w-4 h-4 rounded-full shrink-0 ${
                                          active
                                            ? 'ring-2 ring-white shadow-sm'
                                            : 'border border-white/30'
                                        }`}
                                        style={{ backgroundColor: plot.color || '#10B981' }}
                                      />
                                      <span className="text-sm sm:text-base truncate">
                                        {tData(shortCropLabel(plot.cropType))}
                                      </span>
                                    </span>
                                    <span
                                      className={`font-mono tabular-nums text-sm shrink-0 ${
                                        active ? 'text-emerald-300' : 'text-sky-300'
                                      }`}
                                    >
                                      {haText(plot.areaHa)}
                                    </span>
                                  </button>
                                );
                              })}
                              <button
                                type="button"
                                onClick={() => setSelectedPlotId('__all__')}
                                className={`min-h-[54px] px-4 py-2 rounded-xl border-2 text-left flex items-center justify-between gap-2 transition-all ${
                                  selectedPlotId === '__all__'
                                    ? 'bg-sky-400 text-slate-950 border-white ring-2 ring-sky-300/70 font-semibold'
                                    : 'bg-canvas border-slate-700 text-slate-200 hover:border-slate-400 font-bold'
                                }`}
                              >
                                <span className="text-sm sm:text-base">{t('Butun dala')}</span>
                                <span
                                  className={`font-mono tabular-nums text-sm ${
                                    selectedPlotId === '__all__' ? 'text-slate-950' : 'text-sky-300'
                                  }`}
                                >
                                  {haText(selectedFarmer.areaHa)}
                                </span>
                              </button>
                            </div>
                          ) : (
                            <div className="space-y-2.5">
                              <select
                                value={selectedCrop}
                                onChange={(e) => setSelectedCrop(e.target.value)}
                                className="w-full h-12 px-4 rounded-xl bg-canvas border-2 border-slate-700 text-base font-bold text-slate-100 focus:outline-none focus:border-emerald-400"
                              >
                                {!selectedCrop && <option value="">{t('Ekinni tanlang')}</option>}
                                {CROP_CATEGORIES.map((cat) => (
                                  <optgroup key={cat.label} label={tData(cat.label)}>
                                    {cat.items.map((crop) => (
                                      <option key={crop} value={crop}>
                                        {tData(crop)}
                                      </option>
                                    ))}
                                  </optgroup>
                                ))}
                                <option value={OTHER_CROP_VALUE}>
                                  {t('Boshqa ekin (qo‘lda kiritish)')}
                                </option>
                              </select>
                              {selectedCrop === OTHER_CROP_VALUE && (
                                <input
                                  type="text"
                                  value={customCrop}
                                  onChange={(e) => setCustomCrop(e.target.value)}
                                  maxLength={60}
                                  placeholder={t('Ekin nomini yozing...')}
                                  className="w-full h-12 px-4 rounded-xl bg-canvas border-2 border-slate-700 text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                                />
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Live Camera Capture */}
                    <div className="space-y-2">
                      <LiveCamera
                        caption={`${selectedFarmer.name} (${selectedFarmer.contourNumber})`}
                        place={selectedFarmer}
                        profile={profile!}
                        gps={gps}
                        requireGps={data.settings.requireGpsStamp}
                        shots={shots}
                        onShots={setShots}
                        onBusy={setLocating}
                      />
                      {shownFix &&
                        distanceToField(shownFix.lat, shownFix.lng, selectedFarmer) > data.settings.geofenceMaxMeters && (
                          <p className="text-sm text-amber-300">
                            {t(shots.length > 0 ? 'Rasm daladan {m} m uzoqda olingan. Joyi xaritada belgilanadi va dispetcher tekshiradi.' : 'Siz daladan {m} m uzoqdasiz. Rasm joyi xaritada belgilanadi va dispetcher tekshiradi.', {
                              m: formatM3(distanceToField(shownFix.lat, shownFix.lng, selectedFarmer)),
                            })}
                          </p>
                        )}
                    </div>

                    {/* Reason — Preset chips + single editable input (no duplicate select+input!) */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-base font-bold text-white">
                          {t('Sabab')}
                        </label>
                        <button
                          type="button"
                          onClick={toggleVoiceReason}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-sm font-bold transition-colors ${
                            listening
                              ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                              : 'bg-canvas border-slate-700 text-sky-300 hover:border-sky-400'
                          }`}
                        >
                          {listening ? (
                            <MicOff className="w-4 h-4 text-rose-400" />
                          ) : (
                            <Mic className="w-4 h-4" />
                          )}
                          {listening ? t('Tinglanmoqda...') : t('Ovoz bilan')}
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {REASON_OPTIONS[pendingAction].map((opt) => {
                          const active = reason === opt;
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => setReason(opt)}
                              className={`h-11 px-3.5 rounded-xl border-2 text-sm font-bold transition-all ${
                                active
                                  ? 'bg-sky-400 text-slate-950 border-white ring-2 ring-sky-300/60 font-semibold'
                                  : 'bg-canvas border-slate-700 text-slate-200 hover:border-sky-400'
                              }`}
                            >
                              {tData(opt)}
                            </button>
                          );
                        })}
                      </div>
                      <input
                        type="text"
                        value={REASON_OPTIONS[pendingAction].includes(reason) ? '' : reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder={t('Boshqa sabab yozing (ixtiyoriy)...')}
                        className="w-full h-12 px-4 rounded-xl bg-canvas border-2 border-slate-700 text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                      />
                    </div>

                    {/* Action-matched Confirm / Cancel buttons */}
                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => void confirmAction()}
                        disabled={saving || locating}
                        className={`h-14 rounded-xl disabled:opacity-60 font-semibold text-base inline-flex items-center justify-center gap-2 border-2 border-white/80 shadow-lg transition-all ${
                          pendingAction === 'open'
                            ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                            : pendingAction === 'pause'
                              ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                              : 'bg-rose-500 hover:bg-rose-400 text-white'
                        }`}
                      >
                        <Check className="w-5 h-5" />
                        {saving
                          ? t('Saqlanmoqda...')
                          : pendingAction === 'open'
                            ? t('Ochishni tasdiqlash')
                            : pendingAction === 'pause'
                              ? t('To‘xtatish')
                              : t('Yopishni tasdiqlash')}
                      </button>
                      <button
                        type="button"
                        onClick={cancelActionPanel}
                        className="h-14 rounded-xl bg-canvas hover:bg-slate-800 border-2 border-slate-600 text-slate-100 font-bold text-base"
                      >
                        {t('Bekor qilish')}
                      </button>
                    </div>
                  </div>
                )}

                {/* Standalone inline crop/hectare editor (when opened from header button) */}
                {!pendingAction && editingPlots && plotEditor}

                {isOpen && !pendingAction && profile && (
                  <RemeasurePanel
                    key={selectedFarmer.id}
                    farmer={selectedFarmer}
                    profile={profile}
                    isLocal={isLocalSession}
                    gps={gps}
                    balance={placeOf(selectedFarmer)}
                    onDone={setFeedback}
                  />
                )}

                {!pendingAction && profile && isLocalSession && (
                  <TabletCorrection
                    key={`fix_${selectedFarmer.id}`}
                    farmer={selectedFarmer}
                    data={data}
                    profile={profile}
                    onDone={setFeedback}
                  />
                )}

                {/* Clean water meter box */}
                <div className="p-4 rounded-xl bg-canvas border border-slate-700/80 space-y-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-3xl sm:text-4xl font-semibold font-mono tabular-nums text-white tracking-tight">
                      {formatM3(selectedLive.liveUsedM3)}{' '}
                      <span className="text-lg text-sky-400 font-medium">{t('m³')}</span>
                    </span>
                    <span className="text-xs sm:text-sm font-mono font-medium tabular-nums text-slate-300">
                      {t('Limit')}: {limitText(selectedFarmer.seasonalLimitM3)}
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        limitPct >= 100
                          ? 'bg-rose-500'
                          : limitPct >= 85
                            ? 'bg-amber-400'
                            : 'bg-sky-400'
                      }`}
                      style={{ width: `${limitPct}%` }}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-800">
                    <div>
                      <div className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">{t('Vaqt')}</div>
                      <div className="text-base font-mono font-semibold tabular-nums text-white mt-0.5">
                        {isClosed ? '—' : formatDuration(selectedLive.totalSec)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">{t('Tezlik')}</div>
                      <div className="text-base font-mono font-semibold tabular-nums text-sky-300 mt-0.5">
                        {selectedLive.flowLps} {t('l/s')}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Real satellite contour map + multi-crop splits (collapsed by default) */}
                <div className="rounded-xl bg-canvas border border-slate-700/80 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowMap((v) => !v)}
                    className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-sm font-medium hover:bg-elevated transition-colors"
                  >
                    <span className="text-slate-100 inline-flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-sky-400" />
                      {t('Dala xaritasi')}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-sky-300">
                      {showMap ? t('Yashirish') : t('Ochish')}
                      {showMap ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </span>
                  </button>
                  {showMap && (
                    <div className="p-3 pt-2 border-t border-slate-800">
                      <FieldContourMap
                        farmer={selectedFarmer}
                        operatorGps={gps}
                        selectedPlotId={selectedPlotId === '__all__' ? '' : selectedPlotId}
                        onSelectPlot={handleSelectMapPlot}
                        heightClass="h-[300px] sm:h-[360px]"
                        isOnline={isOnline}
                      />
                    </div>
                  )}
                </div>

                {/* Recent history */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-300">
                    {t('Oxirgi harakatlar')}
                  </div>
                  {farmerHistory.length === 0 ? (
                    <p className="text-xs text-slate-400 py-2">
                      {t('Harakatlar hali yo‘q. Yuqoridagi faol tugmalardan birini bosing.')}
                    </p>
                  ) : (
                    <div className="divide-y divide-line rounded-xl bg-canvas border border-line px-3.5">
                      {farmerHistory.map((act) => (
                        <div
                          key={act.id}
                          className="py-3 flex items-start justify-between gap-3 text-xs sm:text-sm"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-100">
                              {act.actionType === 'open'
                                ? `${t('Suv ochildi')}: ${act.flowRateLps} ${t('l/s')}${act.plannedDurationDays ? ` (${t('{n} kun', { n: act.plannedDurationDays })})` : ''}`
                                : act.actionType === 'measure'
                                  ? t('O‘lchov')
                                : act.actionType === 'pause'
                                  ? t('Suv to‘xtatildi')
                                  : t('Suv yopildi')}
                              {' · '}
                              <span className="text-slate-300 font-normal">{tData(act.reason)}</span>
                            </div>
                            <div className="text-slate-400 mt-0.5 text-[11px] font-mono tabular-nums">
                              {formatUzTimestamp(new Date(act.createdAt))} · {tName(act.operatorName)}
                            </div>
                          </div>
                          <span className="font-mono font-semibold tabular-nums text-sky-400 shrink-0 text-xs sm:text-sm">
                            {formatM3(act.volumeM3)} {t('m³')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()
      ) : activeSection === 'map' ? (
        /* Screen 3: Dedicated Paxtachi District Map Tab */
        <TabletFieldMap
          data={data}
          farmers={filteredFarmers}
          profile={profile!}
          isLocal={isLocalSession}
          isOnline={isOnline}
          gps={gps}
          onSelectFarmer={openFarmerDetail}
          onDone={setFeedback}
        />
      ) : filteredFarmers.length === 0 ? (
        <div className="bg-surface border border-line rounded-xl p-10 text-center space-y-3">
          <div className="text-sm text-slate-400">
            {activeSection === 'open_fields'
              ? t('Hozircha suv ochilgan dala yo‘q.')
              : t('Biriktirilgan fermerlar topilmadi.')}
          </div>
          {activeSection === 'open_fields' && data.farmers.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveSection('farmers')}
              className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors"
            >
              {t('Fermerlar ro‘yxatiga o‘tish')}
            </button>
          )}
        </div>
      ) : (
        /* Screen 1: Clean Full-Width List View */
        <div className="space-y-2">
          {filteredFarmers.map((farmer) => {
            const live = computeLiveMetrics(farmer);
            const meta = STATUS_META[farmer.status];
            const stat = irrigationStats.get(farmer.id);
            const openCount = stat?.openCount ?? 0;
            const lastOpenDate = formatShortDate(stat?.lastOpenIso);
            const hasIrrigatedBefore = openCount > 0 || farmer.usedM3 > 0;
            const isOpen = farmer.status === 'open';

            const cardToneClass =
              activeSection === 'open_fields' && live.isExpired
                ? 'border-rose-500/70 bg-rose-500/[0.04]'
                : activeSection === 'open_fields' && live.isSoon
                  ? 'border-amber-500/70 bg-amber-500/[0.04]'
                  : 'border-line hover:border-sky-500/60';

            return (
              <button
                key={farmer.id}
                type="button"
                onClick={() => openFarmerDetail(farmer.id)}
                className={`w-full text-left bg-surface border rounded-xl p-3.5 sm:p-4 space-y-2.5 transition-colors ${cardToneClass}`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-semibold text-white truncate">
                        {tName(farmer.name)}
                      </h3>
                      <span
                        className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                          isOpen && live.isExpired
                            ? 'bg-rose-500 text-white border-rose-300'
                            : isOpen && live.isSoon
                              ? 'bg-amber-400 text-slate-950 border-amber-200'
                              : isOpen
                                ? 'bg-emerald-500 text-slate-950 border-emerald-200'
                                : farmer.status === 'paused'
                                  ? 'bg-amber-400 text-slate-950 border-amber-200'
                                  : meta.color
                        }`}
                      >
                        {isOpen && live.isExpired
                          ? t('O‘TDI')
                          : isOpen && live.isSoon
                            ? t('TEZDA')
                            : isOpen
                              ? t('OCHIQ')
                              : farmer.status === 'paused'
                                ? t('PAUZADA')
                                : t(meta.label)}
                      </span>
                    </div>
                    <div className="text-xs sm:text-sm font-medium text-sky-300 truncate">
                      {farmer.contourNumber} · {haText(farmer.areaHa)}
                      <span className="text-slate-300 font-normal ml-2">
                        {cropText(farmer)}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400">
                      {openCount > 0
                        ? t('{n}-marta', { n: openCount })
                        : hasIrrigatedBefore
                          ? t('Avval ichgan')
                          : t('Ichmagan')}
                      {lastOpenDate ? ` · ${lastOpenDate}` : ''}
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
                </div>

                {/* Live deadline & metrics on open fields tab */}
                {activeSection === 'open_fields' && isOpen && (
                  <>
                    {farmer.plannedEndMs ? (
                      <div
                        className={`px-3 py-2 rounded-lg border text-xs sm:text-sm font-medium flex flex-wrap items-center justify-between gap-2 ${
                          live.isExpired
                            ? 'bg-rose-500/15 border-rose-400/70 text-rose-100'
                            : live.isSoon
                              ? 'bg-amber-500/15 border-amber-400/70 text-amber-100'
                              : 'bg-emerald-500/10 border-emerald-500/50 text-emerald-200'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          {live.isExpired || live.isSoon ? (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                          )}
                          {live.isExpired
                            ? t('Muddati o‘tdi!')
                            : `${t('Qoldi')}: ${formatDuration(live.remainingSec ?? 0)}`}
                        </span>
                      </div>
                    ) : null}

                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800">
                      <div>
                        <div className="text-[11px] font-medium text-slate-400">{t('Vaqt')}</div>
                        <div className="text-xs sm:text-sm font-mono font-semibold tabular-nums text-white mt-0.5">
                          {formatDuration(live.totalSec)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-medium text-slate-400">{t('Sarf')}</div>
                        <div className="text-xs sm:text-sm font-mono font-semibold tabular-nums text-white mt-0.5">
                          {formatM3(live.liveUsedM3)} {t('m³')}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[11px] font-medium text-slate-400">{t('Tezlik')}</div>
                        <div className="text-xs sm:text-sm font-mono font-semibold tabular-nums text-sky-300 mt-0.5">
                          {live.flowLps} l/s
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </button>
            );
          })}
        </div>
      )}
      {queueOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-surface border border-line rounded-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">{t('Oflayn navbat')}</h3>
                <div className="text-xs text-slate-400">
                  {pendingItems.length > 0
                    ? t('{n} ta amal yuborilishini kutmoqda', { n: pendingItems.length })
                    : t('Barcha amallar yuborilgan')}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQueueOpen(false)}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Pending items */}
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-amber-300">
                  {t('Yuborilmagan')} ({pendingItems.length})
                </div>
                {pendingItems.length === 0 ? (
                  <div className="p-3 rounded-lg bg-canvas border border-line text-xs text-slate-400">
                    {t('Internet yo‘qligida saqlangan amallar shu yerda chiqadi.')}
                  </div>
                ) : (
                  pendingItems.map((item) => (
                    <div
                      key={item.key}
                      className="flex items-center gap-3 p-3 rounded-xl bg-canvas border border-amber-500/30"
                    >
                      {item.photoDataUrl ? (
                        <img
                          src={item.photoDataUrl}
                          alt={item.detail}
                          className="w-14 h-14 rounded-lg object-cover shrink-0 border border-line"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-lg bg-surface border border-line flex items-center justify-center text-[11px] text-slate-400 shrink-0">
                          {t('Rasm yo‘q')}
                        </div>
                      )}
                      <div className="min-w-0 flex-1 text-xs space-y-0.5">
                        <div className="font-semibold text-slate-100 truncate">{item.title}</div>
                        <div className="text-amber-300 font-medium">{item.label}</div>
                        <div className="text-slate-400 truncate">{item.detail}</div>
                        {item.createdAt && (
                          <div className="text-[11px] font-mono text-slate-500">
                            {formatUzTimestamp(new Date(item.createdAt))}
                          </div>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Recently synced items */}
              {syncedHistory.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-emerald-400">
                    {t('Oxirgi yuborilganlar')}
                  </div>
                  <div className="divide-y divide-line rounded-xl bg-canvas border border-line px-3">
                    {syncedHistory.slice(0, 6).map((rec) => (
                      <div
                        key={rec.localId}
                        className="py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="text-slate-200 truncate">
                            {tName(rec.farmerName)} ({rec.contourNumber})
                          </div>
                          <div className="text-slate-500 truncate">{tData(rec.reason)}</div>
                        </div>
                        <span
                          className={`font-medium text-right ${rec.rejected ? 'text-rose-400' : 'text-emerald-400 shrink-0'}`}
                        >
                          {rec.rejected ? `${t('Rad etildi')}: ${tData(rec.rejected)}` : t('Yuborildi')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-line flex items-center justify-between gap-2">
              <span className={`text-xs ${isOnline ? 'text-emerald-400' : 'text-amber-400'}`}>
                {isOnline ? t('Internet bor') : t('Internet yo‘q')}
              </span>
              <button
                type="button"
                disabled={!isOnline || pendingItems.length === 0 || syncing}
                onClick={() => void sendPendingNow()}
                className="h-9 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? t('Yuborilmoqda...') : t('Hozir yuborish')}
              </button>
            </div>
          </div>
        </div>
      )}
      {sosOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-surface border border-rose-500/40 rounded-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-rose-500/15 border border-rose-500/40 flex items-center justify-center text-rose-400">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">
                    {t('Suv kelmadi / Avariya xabari')}
                  </h3>
                  <div className="text-xs text-slate-400">
                    {isOnline
                      ? t('Markaziy dispetcherga darhol yuboriladi')
                      : t('Internet yo‘q: xabar aloqa kelgach yuboriladi')}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={closeSosModal}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-300">
                  {t('Sababni tanlang')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {SOS_REASONS.map((r) => {
                    const active = sosReason === r;
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setSosReason(r)}
                        className={`h-10 px-3 rounded-lg border text-xs font-semibold text-left transition-all ${
                          active
                            ? 'bg-rose-500 text-white border-rose-400'
                            : 'bg-canvas border-line text-slate-300 hover:border-rose-500/40'
                        }`}
                      >
                        {tData(r)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {data.farmers.length > 0 && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-300">
                    {t('Dala / Fermer')}
                  </label>
                  <select
                    value={sosFarmerId}
                    onChange={(e) => setSosFarmerId(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg bg-canvas border border-line text-sm text-slate-100 focus:outline-none focus:border-rose-500"
                  >
                    {data.farmers.map((f) => (
                      <option key={f.id} value={f.id}>
                        {tName(f.name)}{f.farmName !== f.name && ` — ${tName(f.farmName)}`} ({f.contourNumber})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">
                  {t('Qo‘shimcha izoh (ixtiyoriy)')}
                </label>
                <input
                  type="text"
                  value={sosNote}
                  onChange={(e) => setSosNote(e.target.value)}
                  maxLength={180}
                  placeholder={t('Masalan: PK-24 yaqinida suv to‘xtab qoldi...')}
                  className="w-full h-10 px-3 rounded-lg bg-canvas border border-line text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-rose-500"
                />
              </div>

              {/* Optional live photo for emergency report */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-300">
                  {t('Rasm (ixtiyoriy · jonli kamera)')}
                </div>
                <LiveCamera
                  emergency
                  caption={sosFarmer ? `${sosFarmer.name} (${sosFarmer.contourNumber})` : (profile?.assignedMassif ?? '')}
                  place={sosFarmer ?? { id: 'sos', lat: 0, lng: 0, areaHa: 0 }}
                  profile={profile!}
                  gps={gps}
                  requireGps={false}
                  shots={sosShots}
                  onShots={setSosShots}
                  onBusy={setLocating}
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-line grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={sosSending || locating}
                onClick={() => void submitSosReport()}
                className="h-11 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white font-semibold text-xs inline-flex items-center justify-center gap-1.5"
              >
                <AlertTriangle className="w-4 h-4" />
                {sosSending ? t('Yuborilmoqda...') : t('Dispetcherga yuborish')}
              </button>
              <button
                type="button"
                onClick={closeSosModal}
                className="h-11 rounded-lg bg-canvas hover:bg-elevated border border-line text-slate-200 font-semibold text-xs"
              >
                {t('Bekor qilish')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
