import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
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
import { saveDocRecord, patchDocRecord } from '../lib/dataOps';
import { createPhotoMap } from '../lib/photoMap';
import {
  distanceToField,
  evaluateAntiFraud,
  formatDuration,
  formatM3,
  formatUzTimestamp,
} from '../lib/geo';
import {
  enqueueOfflineAction,
  loadOfflineQueue,
  loadSyncedHistory,
  recordSyncedItem,
  removeOfflineAction,
  type SyncedQueueRecord,
} from '../lib/offlineQueue';
import {
  CROP_CATEGORIES,
  OTHER_CROP_VALUE,
  formatCropSplitSummary,
  getCropColor,
  matchExistingCrop,
  normalizeFarmerPlots,
  shortCropLabel,
} from '../lib/crops';
import { FieldContourMap, PaxtachiFieldsMap } from './FieldContourMap';
import type { ActionType, CropPlot, Farmer, OfflinePendingAction } from '../types';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { useTabletTelemetry } from '../hooks/useTabletTelemetry';
import { useAuth } from './AuthProvider';
import { QrScanner } from './QrScanner';

interface TabletViewProps {
  data: WorkspaceData;
  globalSearch: string;
  isOnline: boolean;
  onQueueCountChange: (count: number) => void;
}

const DURATION_PRESETS = [1, 2, 3, 5, 7, 10];

const REASON_OPTIONS: Record<ActionType, string[]> = {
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

const STATUS_META: Record<Farmer['status'], { label: string; color: string }> = {
  open: { label: 'OCHIQ', color: 'text-emerald-300 border-emerald-500/40 bg-emerald-500/15' },
  paused: { label: 'TO‘XTATILGAN', color: 'text-amber-300 border-amber-500/40 bg-amber-500/15' },
  closed: { label: 'YOPILGAN', color: 'text-slate-300 border-slate-600/50 bg-slate-700/30' },
  over_limit: { label: 'LIMITDAN OSHDI', color: 'text-rose-300 border-rose-500/40 bg-rose-500/15' },
};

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
  onQueueCountChange,
}: TabletViewProps) {
  const { profile, isLocalSession } = useAuth();
  const [selectedFarmerId, setSelectedFarmerId] = useState<string>('');
  const [pendingAction, setPendingAction] = useState<ActionType | null>(null);
  const [durationDays, setDurationDays] = useState<number>(3);
  const [customDays, setCustomDays] = useState<string>('');
  const [selectedCrop, setSelectedCrop] = useState<string>('Paxta');
  const [customCrop, setCustomCrop] = useState<string>('');
  const [selectedPlotId, setSelectedPlotId] = useState<string>('');
  const [editingPlots, setEditingPlots] = useState<boolean>(false);
  const [draftPlots, setDraftPlots] = useState<DraftPlotRow[]>([]);
  const [plotEditError, setPlotEditError] = useState<string | null>(null);
  const [plotSaving, setPlotSaving] = useState<boolean>(false);
  const [showMap, setShowMap] = useState<boolean>(false);
  const [reason, setReason] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState('');
  const [capturedAtLabel, setCapturedAtLabel] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [gps, setGps] = useState({ lat: 40.053658, lng: 65.637634, accuracy: 999 });
  // Until the first real fix the coordinates above are only a map centre, never evidence
  const [gpsReady, setGpsReady] = useState(false);
  const batteryPercent = useTabletTelemetry(isLocalSession, gpsReady ? gps : null);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [queue, setQueue] = useState<OfflinePendingAction[]>(() => loadOfflineQueue());
  const [syncedHistory, setSyncedHistory] = useState<SyncedQueueRecord[]>(() =>
    loadSyncedHistory()
  );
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
  const [sosPhotoDataUrl, setSosPhotoDataUrl] = useState('');
  const [sosCapturedLabel, setSosCapturedLabel] = useState('');
  const [sosCameraActive, setSosCameraActive] = useState(false);
  const [sosCameraError, setSosCameraError] = useState<string | null>(null);
  const [sosSending, setSosSending] = useState(false);

  const actionPanelRef = useRef<HTMLDivElement | null>(null);
  const plotEditorRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sosVideoRef = useRef<HTMLVideoElement | null>(null);
  const sosStreamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    if (!navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setGps({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy: Math.max(1, Math.round(pos.coords.accuracy * 10) / 10),
        });
        setGpsReady(true);
      },
      () => {
        // Keep last known coords
      },
      { enableHighAccuracy: true, maximumAge: 10000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const stopSosCamera = () => {
    if (sosStreamRef.current) {
      sosStreamRef.current.getTracks().forEach((tr) => tr.stop());
      sosStreamRef.current = null;
    }
    setSosCameraActive(false);
  };

  useEffect(() => () => {
    stopCamera();
    stopSosCamera();
  }, []);

  const totalAreaHa = useMemo(
    () => data.farmers.reduce((sum, f) => sum + (f.areaHa || 0), 0),
    [data.farmers]
  );

  const openFarmers = useMemo(
    () =>
      data.farmers
        .filter((f) => f.status === 'open')
        .sort((a, b) => (a.plannedEndMs || Number.MAX_SAFE_INTEGER) - (b.plannedEndMs || Number.MAX_SAFE_INTEGER)),
    [data.farmers]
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
    const base = activeSection === 'open_fields' ? openFarmers : data.farmers;
    return base.filter((f) => {
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        f.farmName.toLowerCase().includes(q) ||
        f.contourNumber.toLowerCase().includes(q) ||
        f.massif.toLowerCase().includes(q)
      );
    });
  }, [activeSection, data.farmers, globalSearch, openFarmers]);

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

  const syncOfflineQueue = async () => {
    const current = loadOfflineQueue();
    if (current.length === 0 || !isOnline) return;
    setSyncing(true);
    let syncedCount = 0;
    try {
      for (const item of current) {
        if (item.kind === 'crop_update') {
          await patchDocRecord(isLocalSession, 'farmers', item.farmerId, {
            ...(item.nextCropType ? { cropType: item.nextCropType } : {}),
            ...(item.nextCropPlots && item.nextCropPlots.length > 0
              ? { cropPlots: item.nextCropPlots }
              : {}),
            updatedAt: new Date().toISOString(),
          });
          const nextHist = recordSyncedItem(item);
          setSyncedHistory(nextHist);
          const nextQ = removeOfflineAction(item.localId);
          setQueue(nextQ);
          onQueueCountChange(nextQ.length);
          syncedCount += 1;
          continue;
        }
        const actionId = `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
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

        const nextHist = recordSyncedItem(item);
        setSyncedHistory(nextHist);
        const nextQ = removeOfflineAction(item.localId);
        setQueue(nextQ);
        onQueueCountChange(nextQ.length);
        syncedCount += 1;
      }
      if (syncedCount > 0) {
        setFeedback(`${syncedCount} ta oflayn amal serverga sinxronlandi.`);
      }
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'Sinxronlashda xatolik yuz berdi'
      );
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    if (isOnline && queue.length > 0) {
      void syncOfflineQueue();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline]);

  const startLiveCamera = async () => {
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);
    } catch {
      setCameraError('Kameraga ruxsat berilmadi yoki kamera topilmadi.');
    }
  };

  const captureWatermarkedPhoto = () => {
    if (!videoRef.current || !selectedFarmer || !profile) return;
    const video = videoRef.current;
    const w = 640;
    const h = 420;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, w, h);

    const grad = ctx.createLinearGradient(0, h - 96, 0, h);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(2,6,23,0.92)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, h - 96, w, 96);

    const tsLabel = formatUzTimestamp(new Date());
    ctx.fillStyle = '#EF4444';
    ctx.fillRect(14, 14, 128, 24);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 12px monospace';
    ctx.fillText('JONLI KAMERA', 24, 30);

    ctx.fillStyle = '#F8FAFC';
    ctx.font = 'bold 13px monospace';
    ctx.fillText(`${selectedFarmer.farmName} (${selectedFarmer.contourNumber})`, 14, h - 46);
    ctx.fillStyle = '#BAE6FD';
    ctx.font = '12px monospace';
    ctx.fillText(
      gpsReady ? `GPS: ${gps.lat.toFixed(4)} N, ${gps.lng.toFixed(4)} E (±${gps.accuracy}m)` : 'GPS ANIQLANMADI',
      14,
      h - 26
    );
    ctx.fillStyle = '#E2E8F0';
    ctx.fillText(`${tsLabel} · ${profile.displayName} (#${profile.tabletId})`, 14, h - 10);

    const photoMap = gpsReady ? createPhotoMap(selectedFarmer, { lat: gps.lat, lng: gps.lng }) : null;
    photoMap?.draw(ctx, w - 190, 14);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.62);
    setPhotoDataUrl(dataUrl);
    setCapturedAtLabel(tsLabel);
    stopCamera();

    void photoMap?.loadTiles().then((tiles) => {
      if (tiles.length === 0) return;
      photoMap.draw(ctx, w - 190, 14, tiles);
      const withImagery = canvas.toDataURL('image/jpeg', 0.7);
      // Skip if the photo was retaken, cancelled or already sent meanwhile
      setPhotoDataUrl((current) => (current === dataUrl ? withImagery : current));
    });
  };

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
      return { plots: [], primaryCrop: '', error: 'Kamida 1 ta ekin qismi bo‘lishi kerak.' };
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
          error: `${i + 1}-qism uchun ekin nomini tanlang yoki yozing.`,
        };
      }
      if (!Number.isFinite(area) || area <= 0) {
        return {
          plots: [],
          primaryCrop: '',
          error: `${i + 1}-qism (${cropName}) uchun gektarni to‘g‘ri kiriting.`,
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
        error: `Jami ${sum} ga — dala maydonidan (${farmer.areaHa} ga) oshib ketdi!`,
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
    if (!isOnline) {
      const nowIso = new Date().toISOString();
      const queued = enqueueOfflineAction({
        localId: `crop_${Date.now()}`,
        kind: 'crop_update',
        farmerId: selectedFarmer.id,
        farmerName: selectedFarmer.name,
        farmName: selectedFarmer.farmName,
        contourNumber: selectedFarmer.contourNumber,
        massif: selectedFarmer.massif,
        operatorUid: profile?.uid ?? '',
        operatorName: profile?.displayName ?? '',
        tabletId: profile?.tabletId ?? '',
        actionType: 'open',
        reason: `Ekin yangilandi: ${result.primaryCrop}`,
        volumeM3: 0,
        flowRateLps: selectedFarmer.flowRateLps,
        durationSeconds: 0,
        lat: gps.lat,
        lng: gps.lng,
        gpsAccuracy: gps.accuracy,
        antiFraudFlag: 'verified',
        distanceFromContourM: 0,
        photoDataUrl: '',
        capturedAtLabel: formatUzTimestamp(new Date()),
        createdAt: nowIso,
        nextStatus: selectedFarmer.status,
        nextSessionStartMs: selectedFarmer.sessionStartMs ?? 0,
        nextAccumulatedSeconds: selectedFarmer.accumulatedSeconds ?? 0,
        nextCropType: result.primaryCrop,
        nextCropPlots: result.plots,
        nextTodayUsedM3: selectedFarmer.todayUsedM3,
        nextUsedM3: selectedFarmer.usedM3,
        nextFlowRateLps: selectedFarmer.flowRateLps,
      });
      setQueue(queued);
      onQueueCountChange(queued.length);
      setEditingPlots(false);
      setFeedback('Oflayn rejim: ekin va gektar o‘zgarishi navbatga saqlandi, internet kelganda yuboriladi.');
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
      setFeedback('Ekin va gektarlar saqlandi.');
    } catch (err) {
      setPlotEditError(err instanceof Error ? err.message : 'Saqlashda xatolik');
    } finally {
      setPlotSaving(false);
    }
  };

  const openActionPanel = (farmer: Farmer, action: ActionType) => {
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
    setPhotoDataUrl('');
    setCapturedAtLabel('');
    setFeedback(null);
    setCameraError(null);
    window.setTimeout(() => {
      actionPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);
  };

  const cancelActionPanel = () => {
    stopCamera();
    setPendingAction(null);
    setEditingPlots(false);
    setPlotEditError(null);
    setReason('');
    setPhotoDataUrl('');
  };

  const toggleVoiceReason = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown })
        .webkitSpeechRecognition;
    if (!SpeechRec) {
      setFeedback('Bu brauzerda ovozli kiritish qo‘llab-quvvatlanmaydi.');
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
      setFeedback('Iltimos, sababni kiriting.');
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
      setFeedback('Iltimos, dalaga ekilgan ekin turini tanlang yoki kiriting.');
      return;
    }

    if (data.settings.blockGallery && !photoDataUrl) {
      setFeedback('Jonli kameradan foto-isbot olish majburiy.');
      return;
    }

    // Being far away does not block: water is often opened at a gate outside the field.
    // Such an action is flagged and shown on the dispatcher's map instead.
    if (data.settings.requireGpsStamp && !gpsReady) {
      setFeedback('GPS aniqlanmadi. Joylashuvga ruxsat bering va ochiq joyda qayta urinib ko‘ring.');
      return;
    }

    const effectiveDays =
      pendingAction === 'open'
        ? Math.max(1, Math.min(365, Math.round(Number(customDays) || durationDays)))
        : selectedFarmer.plannedDurationDays ?? 0;

    const actionReason =
      pendingAction === 'open' && resolvedCrop
        ? activePlots.length > 1 && selectedPlotId === '__all__'
          ? `${cleanReason} · Butun dala (${selectedFarmer.areaHa} ga)`.slice(0, 240)
          : activePlots.length > 1 && chosenPlot
            ? `${cleanReason} · ${chosenPlot.cropType} (${chosenPlot.areaHa} ga)`.slice(0, 240)
            : `${cleanReason} · Ekin: ${resolvedCrop}`.slice(0, 240)
        : cleanReason;

    const nextFarmerCropType = primaryCropFromEditor || resolvedCrop;

    setSaving(true);
    setFeedback(null);
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const live = computeLiveMetrics(selectedFarmer);
    const { flag, distanceMeters } = evaluateAntiFraud(
      gps.lat,
      gps.lng,
      selectedFarmer,
      gps.accuracy,
      data.settings
    );

    const nextStatus: Farmer['status'] =
      pendingAction === 'open'
        ? 'open'
        : pendingAction === 'pause'
          ? 'paused'
          : live.liveUsedM3 > selectedFarmer.seasonalLimitM3
            ? 'over_limit'
            : 'closed';
    const nextSessionStartMs = pendingAction === 'open' ? now : 0;
    const nextAccumulatedSeconds =
      pendingAction === 'pause' ? live.totalSec : pendingAction === 'close' ? 0 : live.totalSec;
    const nextFlowRateLps =
      pendingAction === 'open' ? Math.max(25, selectedFarmer.flowRateLps || 42) : 0;
    const nextPlannedDurationDays = pendingAction === 'close' ? 0 : effectiveDays;
    const nextPlannedEndMs =
      pendingAction === 'open'
        ? now + effectiveDays * 24 * 3600 * 1000
        : pendingAction === 'pause'
          ? selectedFarmer.plannedEndMs ?? 0
          : 0;

    if (!isOnline) {
      const offlineItem: OfflinePendingAction = {
        localId: `off_${now}`,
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
        volumeM3: live.liveUsedM3,
        flowRateLps: nextFlowRateLps,
        durationSeconds: live.totalSec,
        lat: gps.lat,
        lng: gps.lng,
        gpsAccuracy: gps.accuracy,
        antiFraudFlag: flag,
        distanceFromContourM: distanceMeters,
        photoDataUrl,
        capturedAtLabel: capturedAtLabel || formatUzTimestamp(new Date(now)),
        createdAt: nowIso,
        nextStatus,
        nextSessionStartMs,
        nextAccumulatedSeconds,
        nextPlannedDurationDays,
        nextPlannedEndMs,
        nextCropType: nextFarmerCropType,
        ...(updatedCropPlots ? { nextCropPlots: updatedCropPlots } : {}),
        nextTodayUsedM3: live.liveTodayM3,
        nextUsedM3: live.liveUsedM3,
        nextFlowRateLps,
      };
      const nextQ = enqueueOfflineAction(offlineItem);
      setQueue(nextQ);
      onQueueCountChange(nextQ.length);
      setSaving(false);
      cancelActionPanel();
      setFeedback('Internet yo‘q — amal planshetda saqlandi, aloqa kelgach yuboriladi.');
      return;
    }

    const actionId = `act_${now}_${Math.random().toString(36).slice(2, 6)}`;
    const proofId = photoDataUrl ? `ph_${actionId}` : '';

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
        hasPhoto: Boolean(photoDataUrl),
        photoProofId: proofId,
        lat: gps.lat,
        lng: gps.lng,
        gpsAccuracy: gps.accuracy,
        antiFraudFlag: flag,
        distanceFromContourM: distanceMeters,
        syncedFromOffline: false,
        createdAt: nowIso,
      });

      if (photoDataUrl) {
        await saveDocRecord(isLocalSession, 'photoProofs', proofId, {
          actionId,
          farmerId: selectedFarmer.id,
          farmerName: selectedFarmer.name,
          operatorUid: profile.uid,
          operatorName: profile.displayName,
          tabletId: profile.tabletId,
          massif: selectedFarmer.massif,
          actionType: pendingAction,
          reason: actionReason,
          lat: gps.lat,
          lng: gps.lng,
          gpsAccuracy: gps.accuracy,
          dataUrl: photoDataUrl,
          capturedAtLabel: capturedAtLabel || formatUzTimestamp(new Date(now)),
          createdAt: nowIso,
        });
      }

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
      setFeedback(
        pendingAction === 'open'
          ? `Suv ${effectiveDays} kun muddatga ochildi (${resolvedCrop}).`
          : pendingAction === 'pause'
            ? 'Suv vaqtincha to‘xtatildi.'
            : 'Suv yakuniy yopildi.'
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Saqlashda xatolik');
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
      setFeedback('Kontur topilmadi.');
    }
  };

  const openSosModal = () => {
    cancelActionPanel();
    setSosReason(SOS_REASONS[0]);
    setSosNote('');
    setSosFarmerId(selectedFarmer?.id || data.farmers[0]?.id || '');
    setSosPhotoDataUrl('');
    setSosCapturedLabel('');
    setSosCameraError(null);
    setSosOpen(true);
  };

  const closeSosModal = () => {
    stopSosCamera();
    setSosOpen(false);
  };

  const startSosCamera = async () => {
    setSosCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      sosStreamRef.current = stream;
      setSosCameraActive(true);
      window.setTimeout(() => {
        if (sosVideoRef.current) {
          sosVideoRef.current.srcObject = stream;
          void sosVideoRef.current.play();
        }
      }, 60);
    } catch {
      setSosCameraError('Kameraga ruxsat berilmadi yoki kamera topilmadi.');
    }
  };

  const captureSosPhoto = () => {
    if (!sosVideoRef.current || !profile) return;
    const targetFarmer = data.farmers.find((f) => f.id === sosFarmerId);
    const w = 640;
    const h = 420;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(sosVideoRef.current, 0, 0, w, h);
    const grad = ctx.createLinearGradient(0, h - 96, 0, h);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(2,6,23,0.92)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, h - 96, w, 96);

    const tsLabel = formatUzTimestamp(new Date());
    ctx.fillStyle = '#E11D48';
    ctx.fillRect(14, 14, 144, 24);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 12px monospace';
    ctx.fillText('AVARIYA FOTO', 24, 30);

    ctx.fillStyle = '#F8FAFC';
    ctx.font = 'bold 13px monospace';
    ctx.fillText(
      targetFarmer
        ? `${targetFarmer.farmName} (${targetFarmer.contourNumber})`
        : profile.assignedMassif,
      14,
      h - 46
    );
    ctx.fillStyle = '#FECDD3';
    ctx.font = '12px monospace';
    ctx.fillText(
      gpsReady ? `GPS: ${gps.lat.toFixed(4)} N, ${gps.lng.toFixed(4)} E (±${gps.accuracy}m)` : 'GPS ANIQLANMADI',
      14,
      h - 26
    );
    ctx.fillStyle = '#E2E8F0';
    ctx.fillText(`${tsLabel} · ${profile.displayName} (#${profile.tabletId})`, 14, h - 10);

    setSosPhotoDataUrl(canvas.toDataURL('image/jpeg', 0.62));
    setSosCapturedLabel(tsLabel);
    stopSosCamera();
  };

  const submitSosReport = async () => {
    if (!profile) return;
    const targetFarmer = data.farmers.find((f) => f.id === sosFarmerId);
    const combinedReason = (
      sosNote.trim() ? `${sosReason}: ${sosNote.trim()}` : sosReason
    ).slice(0, 280);
    if (combinedReason.length < 2) {
      setFeedback('Avariya sababini tanlang.');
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

      if (sosPhotoDataUrl && targetFarmer) {
        const proofId = `ph_${incId}`;
        await saveDocRecord(isLocalSession, 'photoProofs', proofId, {
          actionId: incId,
          farmerId: targetFarmer.id,
          farmerName: targetFarmer.name,
          operatorUid: profile.uid,
          operatorName: profile.displayName,
          tabletId: profile.tabletId,
          massif,
          actionType: 'pause',
          reason: `AVARIYA ${code}: ${combinedReason}`.slice(0, 300),
          lat: gps.lat,
          lng: gps.lng,
          gpsAccuracy: gps.accuracy,
          dataUrl: sosPhotoDataUrl,
          capturedAtLabel: sosCapturedLabel || formatUzTimestamp(new Date(now)),
          createdAt: nowIso,
        });
      }

      closeSosModal();
      setFeedback(`Avariya xabari (${code}) dispatcherga yuborildi.`);
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'Avariya xabarini yuborishda xatolik.'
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

  const selectedLive = selectedFarmer ? computeLiveMetrics(selectedFarmer) : null;

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      {/* Compact Tablet Telemetry Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#111827] border border-[#1E293B] rounded-xl px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-3 text-slate-300">
          <span className="font-semibold text-slate-100">{profile?.displayName}</span>
          <span className="text-slate-600">·</span>
          <span className="font-mono text-sky-400">#{profile?.tabletId}</span>
          <span className="text-slate-600">·</span>
          <span className="inline-flex items-center gap-1 text-emerald-400">
            <MapPin className="w-3.5 h-3.5" />
            {gpsReady ? `GPS ±${gps.accuracy}m` : 'GPS kutilmoqda'}
          </span>
          <span className="text-slate-600">·</span>
          <span className="font-mono tabular-nums text-slate-300">
            Batareya {batteryPercent === null ? '—' : `${batteryPercent}%`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openSosModal}
            className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/40 hover:bg-rose-500/25 text-rose-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            Avariya
          </button>
          <button
            type="button"
            onClick={() => setQueueOpen(true)}
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
              queue.length > 0
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                : 'bg-[#0B1120] border-[#1E293B] hover:border-sky-500/50 text-slate-200'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            Oflayn navbat{queue.length > 0 ? ` (${queue.length})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setQrInputOpen((v) => !v)}
            className="px-2.5 py-1.5 rounded-lg bg-[#0B1120] border border-[#1E293B] hover:border-sky-500/50 text-slate-200 inline-flex items-center gap-1.5 transition-colors"
          >
            <QrCode className="w-3.5 h-3.5 text-sky-400" />
            QR / Kontur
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
                  : 'bg-[#111827] border-slate-700/80 text-slate-200 hover:border-emerald-500/60'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center shrink-0 ${
                    activeSection === 'open_fields'
                      ? 'bg-slate-950/15 text-slate-950'
                      : 'bg-[#0B1120] text-emerald-400 border border-slate-700/80'
                  }`}
                >
                  <Droplets className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-semibold truncate leading-tight">
                    <span className="sm:hidden">Ochiq</span>
                    <span className="hidden sm:inline">Suv ochilganlar</span>
                  </div>
                  <div
                    className={`text-[11px] font-mono tabular-nums truncate mt-0.5 ${
                      activeSection === 'open_fields' ? 'text-slate-900 font-medium' : 'text-slate-400'
                    }`}
                  >
                    {openAreaHa.toFixed(0)} ga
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
                    : 'bg-[#0B1120] text-emerald-300 border border-slate-700/80'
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
                  : 'bg-[#111827] border-slate-700/80 text-slate-200 hover:border-sky-500/60'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center shrink-0 ${
                    activeSection === 'farmers'
                      ? 'bg-slate-950/15 text-slate-950'
                      : 'bg-[#0B1120] text-sky-400 border border-slate-700/80'
                  }`}
                >
                  <Users className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-semibold truncate leading-tight">
                    Fermerlar
                  </div>
                  <div
                    className={`text-[11px] font-mono tabular-nums truncate mt-0.5 ${
                      activeSection === 'farmers' ? 'text-slate-900 font-medium' : 'text-slate-400'
                    }`}
                  >
                    {totalAreaHa.toFixed(0)} ga
                  </div>
                </div>
              </div>
              <span
                className={`hidden sm:inline-flex min-w-[28px] h-7 px-2 rounded-lg font-mono tabular-nums text-xs font-semibold items-center justify-center shrink-0 ${
                  activeSection === 'farmers'
                    ? 'bg-slate-950 text-sky-300'
                    : 'bg-[#0B1120] text-sky-300 border border-slate-700/80'
                }`}
              >
                {data.farmers.length}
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
                  : 'bg-[#111827] border-slate-700/80 text-slate-200 hover:border-indigo-500/60'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center shrink-0 ${
                    activeSection === 'map'
                      ? 'bg-white/20 text-white'
                      : 'bg-[#0B1120] text-indigo-400 border border-slate-700/80'
                  }`}
                >
                  <MapPin className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-semibold truncate leading-tight">
                    <span className="sm:hidden">Xarita</span>
                    <span className="hidden sm:inline">Paxtachi xaritasi</span>
                  </div>
                  <div
                    className={`text-[11px] truncate mt-0.5 ${
                      activeSection === 'map' ? 'text-indigo-100' : 'text-slate-400'
                    }`}
                  >
                    {data.farmers.length} ta dala
                  </div>
                </div>
              </div>
            </button>
          </div>

          {qrInputOpen && (
            <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-3 space-y-3">
              <QrScanner onResult={handleQrMatch} />
              <div className="flex items-center gap-2">
              <input
                type="text"
                value={qrCodeText}
                onChange={(e) => setQrCodeText(e.target.value)}
                placeholder="Kontur raqami (masalan: 412)..."
                className="flex-1 h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100 focus:outline-none focus:border-sky-500"
              />
              <button
                type="button"
                onClick={() => handleQrMatch()}
                className="h-10 px-4 rounded-lg bg-sky-500 text-slate-950 text-xs font-semibold"
              >
                Ochish
              </button>
              </div>
            </div>
          )}
        </>
      )}

      {!isOnline && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 flex items-center gap-2">
          <WifiOff className="w-4 h-4 shrink-0" />
          Oflayn rejim faol. Amallar va rasmlar planshetda saqlanadi, aloqa tiklangach avtomatik yuboriladi.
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

          return (
            <div className="space-y-3.5">
              {/* Back button */}
              <button
                type="button"
                onClick={backToList}
                className="h-10 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-[#111827] border border-slate-700 hover:border-sky-400 text-sm font-medium text-slate-100 transition-colors"
              >
                <ArrowLeft className="w-4 h-4 text-sky-400" />
                Orqaga
              </button>

              <div className="bg-[#111827] border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
                {/* Header */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <h2 className="text-xl sm:text-2xl font-semibold text-white tracking-tight leading-snug">
                      {selectedFarmer.name}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-medium text-sky-300">
                      <span>{selectedFarmer.contourNumber} · {selectedFarmer.areaHa} ga</span>
                      <span className="text-slate-300 font-normal">
                        {formatCropSplitSummary(selectedFarmer)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          editingPlots ? closePlotEditor() : openPlotEditor(selectedFarmer)
                        }
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-all ${
                          editingPlots
                            ? 'bg-emerald-500 text-slate-950 border-emerald-200'
                            : 'bg-[#0B1120] border-sky-500/50 text-sky-200 hover:bg-sky-500/15'
                        }`}
                      >
                        <Pencil className="w-3 h-3" />
                        Ekin / ga
                      </button>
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
                      ? 'MUDDAT O‘TDI'
                      : isOpen && selectedLive.isSoon
                        ? 'TEZ ORADA'
                        : isOpen
                          ? '● SUV OCHIQ'
                          : isPaused
                            ? 'TO‘XTATILGAN'
                            : 'YOPILGAN'}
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
                        ? 'Muddati o‘tdi — YOPING!'
                        : `Qoldi: ${formatDuration(selectedLive.remainingSec ?? 0)}`}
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
                            ? 'bg-[#0B1120] border-emerald-900 text-emerald-400/50 opacity-50 hover:opacity-100'
                            : 'bg-[#0B1120] border-emerald-400/80 text-emerald-300 hover:bg-emerald-500 hover:text-slate-950'
                    }`}
                  >
                    {openDisabled ? (
                      <>
                        <CheckCircle2 className="w-5 h-5 shrink-0" />
                        <span>OCHILGAN</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-5 h-5 fill-current shrink-0" />
                        <span>{isPaused ? 'DAVOM' : 'OCHISH'}</span>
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
                          ? 'bg-[#0B1120] border-slate-800 text-slate-600 opacity-40 cursor-not-allowed'
                          : pauseSelected
                            ? 'bg-amber-400 text-slate-950 border-white ring-2 ring-white shadow-lg'
                            : pendingAction
                              ? 'bg-[#0B1120] border-amber-900 text-amber-400/50 opacity-50 hover:opacity-100'
                              : 'bg-[#0B1120] border-amber-400/80 text-amber-300 hover:bg-amber-400 hover:text-slate-950'
                    }`}
                  >
                    {isPaused ? (
                      <>
                        <CheckCircle2 className="w-5 h-5 shrink-0" />
                        <span>PAUZADA</span>
                      </>
                    ) : (
                      <>
                        <Pause className="w-5 h-5 fill-current shrink-0" />
                        <span>TO‘XTATISH</span>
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
                            ? 'bg-[#0B1120] border-rose-950 text-rose-400/50 opacity-50 hover:opacity-100'
                            : 'bg-[#0B1120] border-rose-500/80 text-rose-300 hover:bg-rose-500 hover:text-white'
                    }`}
                  >
                    {closeDisabled ? (
                      <>
                        <Lock className="w-5 h-5 shrink-0" />
                        <span>YOPILGAN</span>
                      </>
                    ) : (
                      <>
                        <Square className="w-5 h-5 fill-current shrink-0" />
                        <span>YOPISH</span>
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
                          ? 'Suv ochishni tasdiqlash'
                          : pendingAction === 'pause'
                            ? 'Suvni to‘xtatish (pauza)'
                            : 'Suvni yakuniy yopish'}
                      </span>
                      <div className="flex items-center gap-2">
                        {data.settings.blockGallery && (
                          <span className="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-600 text-[11px] font-medium text-slate-200 whitespace-nowrap">
                            Foto majburiy
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={cancelActionPanel}
                          aria-label="Yopish"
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
                            <span className="font-bold text-white">Muddat</span>
                            <span className="font-mono text-sky-300 font-semibold">
                              {Math.max(1, Math.round(Number(customDays) || durationDays))} kun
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
                                      : 'bg-[#0B1120] text-slate-100 border-slate-700 hover:border-sky-400'
                                  }`}
                                >
                                  {d} kun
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
                            placeholder="Boshqa kun soni..."
                            className="w-full h-12 px-4 rounded-xl bg-[#0B1120] border-2 border-slate-700 text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                          />
                        </div>

                        {/* Crop & Split-Plot Selection + Inline Worker Editor */}
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="text-base font-bold text-white">
                              {selectedFarmerPlots.length > 1
                                ? 'Qaysi bo‘lak?'
                                : 'Ekin turi'}
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                editingPlots ? closePlotEditor() : openPlotEditor(selectedFarmer)
                              }
                              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border-2 text-xs sm:text-sm font-semibold transition-all ${
                                editingPlots
                                  ? 'bg-slate-700 border-slate-400 text-white'
                                  : 'bg-[#0B1120] border-emerald-400/80 text-emerald-300 hover:bg-emerald-500/20'
                              }`}
                            >
                              {editingPlots ? (
                                <>
                                  <X className="w-3.5 h-3.5" />
                                  Muharrirni yopish
                                </>
                              ) : (
                                <>
                                  <Pencil className="w-3.5 h-3.5" />
                                  Ekin / ga kiritish
                                </>
                              )}
                            </button>
                          </div>

                          {editingPlots ? (
                            <div
                              ref={plotEditorRef}
                              className="p-3.5 sm:p-4 rounded-2xl bg-[#0B1120] border-2 border-emerald-500/60 space-y-3"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-sm sm:text-base font-semibold text-white">
                                  Maydon bo‘laklari
                                </span>
                                {(() => {
                                  const rem =
                                    Math.round((selectedFarmer.areaHa - draftPlotsTotalHa) * 10) /
                                    10;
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
                                      {draftPlotsTotalHa} / {selectedFarmer.areaHa} ga
                                      {over
                                        ? ` (+${Math.abs(rem)} oshdi)`
                                        : rem > 0.05
                                          ? ` (${rem} qoldi)`
                                          : ''}
                                    </span>
                                  );
                                })()}
                              </div>

                              <div className="space-y-2.5">
                                {draftPlots.map((row, idx) => {
                                  const dotColor = getCropColor(
                                    resolveDraftRowCrop(row) || 'Paxta',
                                    idx
                                  );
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
                                          className="flex-1 min-w-0 h-12 px-3 rounded-xl bg-[#0B1120] border-2 border-slate-700 text-base font-bold text-white focus:outline-none focus:border-emerald-400"
                                        >
                                          {CROP_CATEGORIES.map((cat) => (
                                            <optgroup key={cat.label} label={cat.label}>
                                              {cat.items.map((crop) => (
                                                <option key={crop} value={crop}>
                                                  {crop}
                                                </option>
                                              ))}
                                            </optgroup>
                                          ))}
                                          <option value={OTHER_CROP_VALUE}>
                                            Boshqa ekin (yozish)
                                          </option>
                                        </select>
                                        {draftPlots.length > 1 && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setDraftPlots((prev) =>
                                                prev.filter((r) => r.id !== row.id)
                                              );
                                              setPlotEditError(null);
                                            }}
                                            aria-label="O‘chirish"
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
                                          placeholder="Ekin nomini yozing..."
                                          className="w-full h-12 px-3 rounded-xl bg-[#0B1120] border-2 border-slate-700 text-base text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                                        />
                                      )}
                                      <div className="flex items-center gap-2">
                                        <span className="text-sm font-bold text-slate-300 shrink-0">
                                          Maydon:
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
                                          className="flex-1 h-12 px-3 rounded-xl bg-[#0B1120] border-2 border-slate-700 text-base font-mono font-semibold text-sky-300 focus:outline-none focus:border-emerald-400"
                                        />
                                        <span className="text-base font-semibold text-slate-200 w-8">
                                          ga
                                        </span>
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
                                  Ekin qo‘shish
                                </button>
                                <button
                                  type="button"
                                  onClick={splitDraftPlotsEqually}
                                  className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 border-2 border-slate-600 text-sky-300 text-sm font-semibold"
                                >
                                  Teng bo‘lish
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
                                  className="h-12 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-sm inline-flex items-center justify-center gap-1.5"
                                >
                                  <Check className="w-4 h-4" />
                                  {plotSaving ? 'Saqlanmoqda...' : 'Ekinni saqlash'}
                                </button>
                                <button
                                  type="button"
                                  onClick={closePlotEditor}
                                  className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 font-bold text-sm"
                                >
                                  Bekor
                                </button>
                              </div>
                            </div>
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
                                        : 'bg-[#0B1120] border-slate-700 text-slate-200 hover:border-slate-400 font-bold'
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
                                        {shortCropLabel(plot.cropType)}
                                      </span>
                                    </span>
                                    <span
                                      className={`font-mono tabular-nums text-sm shrink-0 ${
                                        active ? 'text-emerald-300' : 'text-sky-300'
                                      }`}
                                    >
                                      {plot.areaHa} ga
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
                                    : 'bg-[#0B1120] border-slate-700 text-slate-200 hover:border-slate-400 font-bold'
                                }`}
                              >
                                <span className="text-sm sm:text-base">Butun dala</span>
                                <span
                                  className={`font-mono tabular-nums text-sm ${
                                    selectedPlotId === '__all__' ? 'text-slate-950' : 'text-sky-300'
                                  }`}
                                >
                                  {selectedFarmer.areaHa} ga
                                </span>
                              </button>
                            </div>
                          ) : (
                            <div className="space-y-2.5">
                              <select
                                value={selectedCrop}
                                onChange={(e) => setSelectedCrop(e.target.value)}
                                className="w-full h-12 px-4 rounded-xl bg-[#0B1120] border-2 border-slate-700 text-base font-bold text-slate-100 focus:outline-none focus:border-emerald-400"
                              >
                                {CROP_CATEGORIES.map((cat) => (
                                  <optgroup key={cat.label} label={cat.label}>
                                    {cat.items.map((crop) => (
                                      <option key={crop} value={crop}>
                                        {crop}
                                      </option>
                                    ))}
                                  </optgroup>
                                ))}
                                <option value={OTHER_CROP_VALUE}>
                                  Boshqa ekin (qo‘lda kiritish)
                                </option>
                              </select>
                              {selectedCrop === OTHER_CROP_VALUE && (
                                <input
                                  type="text"
                                  value={customCrop}
                                  onChange={(e) => setCustomCrop(e.target.value)}
                                  maxLength={60}
                                  placeholder="Ekin nomini yozing..."
                                  className="w-full h-12 px-4 rounded-xl bg-[#0B1120] border-2 border-slate-700 text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                                />
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Live Camera Capture */}
                    <div className="space-y-2">
                      {photoDataUrl ? (
                        <div className="relative rounded-2xl overflow-hidden border-2 border-slate-700">
                          <img
                            src={photoDataUrl}
                            alt="Jonli kamera foto-isboti"
                            className="w-full max-h-96 object-contain bg-black"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setPhotoDataUrl('');
                              void startLiveCamera();
                            }}
                            className="absolute bottom-3 right-3 px-3.5 py-2 rounded-xl bg-slate-950/90 text-sm font-bold text-white border border-slate-500"
                          >
                            Qayta olish
                          </button>
                        </div>
                      ) : cameraActive ? (
                        <div className="space-y-2.5">
                          <video
                            ref={videoRef}
                            playsInline
                            muted
                            className="w-full h-56 object-cover rounded-2xl bg-black border-2 border-slate-700"
                          />
                          <button
                            type="button"
                            onClick={captureWatermarkedPhoto}
                            className="w-full h-13 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-base inline-flex items-center justify-center gap-2"
                          >
                            <Camera className="w-5 h-5" />
                            Rasmga olish
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void startLiveCamera()}
                          className="w-full h-24 rounded-2xl bg-[#0B1120] border-2 border-dashed border-sky-400/60 hover:border-sky-300 hover:bg-sky-500/10 text-sky-200 text-base font-bold flex flex-col items-center justify-center gap-1.5 transition-colors"
                        >
                          <Camera className="w-6 h-6 text-sky-400" />
                          Jonli kamerani ochish
                        </button>
                      )}
                      {cameraError && (
                        <p className="text-sm font-bold text-rose-400">{cameraError}</p>
                      )}
                      {gpsReady &&
                        distanceToField(gps.lat, gps.lng, selectedFarmer) > data.settings.geofenceMaxMeters && (
                          <p className="text-sm text-amber-300">
                            Siz daladan {formatM3(distanceToField(gps.lat, gps.lng, selectedFarmer))} m uzoqdasiz.
                            Rasm olingan joy xaritada belgilanadi va dispetcher tekshiradi.
                          </p>
                        )}
                    </div>

                    {/* Reason — Preset chips + single editable input (no duplicate select+input!) */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-base font-bold text-white">
                          Sabab
                        </label>
                        <button
                          type="button"
                          onClick={toggleVoiceReason}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-sm font-bold transition-colors ${
                            listening
                              ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                              : 'bg-[#0B1120] border-slate-700 text-sky-300 hover:border-sky-400'
                          }`}
                        >
                          {listening ? (
                            <MicOff className="w-4 h-4 text-rose-400" />
                          ) : (
                            <Mic className="w-4 h-4" />
                          )}
                          {listening ? 'Tinglanmoqda...' : 'Ovoz bilan'}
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
                                  : 'bg-[#0B1120] border-slate-700 text-slate-200 hover:border-sky-400'
                              }`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                      <input
                        type="text"
                        value={REASON_OPTIONS[pendingAction].includes(reason) ? '' : reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="Boshqa sabab yozing (ixtiyoriy)..."
                        className="w-full h-12 px-4 rounded-xl bg-[#0B1120] border-2 border-slate-700 text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                      />
                    </div>

                    {/* Action-matched Confirm / Cancel buttons */}
                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => void confirmAction()}
                        disabled={saving}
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
                          ? 'Saqlanmoqda...'
                          : pendingAction === 'open'
                            ? 'Ochishni tasdiqlash'
                            : pendingAction === 'pause'
                              ? 'To‘xtatish'
                              : 'Yopishni tasdiqlash'}
                      </button>
                      <button
                        type="button"
                        onClick={cancelActionPanel}
                        className="h-14 rounded-xl bg-[#0B1120] hover:bg-slate-800 border-2 border-slate-600 text-slate-100 font-bold text-base"
                      >
                        Bekor qilish
                      </button>
                    </div>
                  </div>
                )}

                {/* Standalone inline crop/hectare editor (when opened from header button) */}
                {!pendingAction && editingPlots && (
                  <div
                    ref={plotEditorRef}
                    className="p-4 sm:p-5 rounded-2xl bg-[#0B1120] border-2 border-emerald-500/70 space-y-3 shadow-xl scroll-mt-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-base font-semibold text-white">
                        Ekin va gektarlarni kiritish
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
                            {draftPlotsTotalHa} / {selectedFarmer.areaHa} ga
                            {over
                              ? ` (+${Math.abs(rem)} oshdi)`
                              : rem > 0.05
                                ? ` (${rem} qoldi)`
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
                                className="flex-1 min-w-0 h-12 px-3 rounded-xl bg-[#0B1120] border-2 border-slate-700 text-base font-bold text-white focus:outline-none focus:border-emerald-400"
                              >
                                {CROP_CATEGORIES.map((cat) => (
                                  <optgroup key={cat.label} label={cat.label}>
                                    {cat.items.map((crop) => (
                                      <option key={crop} value={crop}>
                                        {crop}
                                      </option>
                                    ))}
                                  </optgroup>
                                ))}
                                <option value={OTHER_CROP_VALUE}>Boshqa ekin (yozish)</option>
                              </select>
                              {draftPlots.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDraftPlots((prev) => prev.filter((r) => r.id !== row.id));
                                    setPlotEditError(null);
                                  }}
                                  aria-label="O‘chirish"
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
                                placeholder="Ekin nomini yozing..."
                                className="w-full h-12 px-3 rounded-xl bg-[#0B1120] border-2 border-slate-700 text-base text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                              />
                            )}
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-bold text-slate-300 shrink-0">
                                Maydon:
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
                                className="flex-1 h-12 px-3 rounded-xl bg-[#0B1120] border-2 border-slate-700 text-base font-mono font-semibold text-sky-300 focus:outline-none focus:border-emerald-400"
                              />
                              <span className="text-base font-semibold text-slate-200 w-8">ga</span>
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
                        Ekin qo‘shish
                      </button>
                      <button
                        type="button"
                        onClick={splitDraftPlotsEqually}
                        className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 border-2 border-slate-600 text-sky-300 text-sm font-semibold"
                      >
                        Teng bo‘lish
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
                        {plotSaving ? 'Saqlanmoqda...' : 'Saqlash'}
                      </button>
                      <button
                        type="button"
                        onClick={closePlotEditor}
                        className="h-13 rounded-xl bg-slate-800 hover:bg-slate-700 border-2 border-slate-600 text-slate-100 font-bold text-base"
                      >
                        Bekor qilish
                      </button>
                    </div>
                  </div>
                )}

                {/* Clean water meter box */}
                <div className="p-4 rounded-xl bg-[#0B1120] border border-slate-700/80 space-y-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-3xl sm:text-4xl font-semibold font-mono tabular-nums text-white tracking-tight">
                      {formatM3(selectedLive.liveUsedM3)}{' '}
                      <span className="text-lg text-sky-400 font-medium">m³</span>
                    </span>
                    <span className="text-xs sm:text-sm font-mono font-medium tabular-nums text-slate-300">
                      Limit: {formatM3(selectedFarmer.seasonalLimitM3)}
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
                      <div className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">Vaqt</div>
                      <div className="text-base font-mono font-semibold tabular-nums text-white mt-0.5">
                        {isClosed ? '—' : formatDuration(selectedLive.totalSec)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">Tezlik</div>
                      <div className="text-base font-mono font-semibold tabular-nums text-sky-300 mt-0.5">
                        {selectedLive.flowLps} l/sek
                      </div>
                    </div>
                  </div>
                </div>

                {/* Real satellite contour map + multi-crop splits (collapsed by default) */}
                <div className="rounded-xl bg-[#0B1120] border border-slate-700/80 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowMap((v) => !v)}
                    className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-sm font-medium hover:bg-[#141d2e] transition-colors"
                  >
                    <span className="text-slate-100 inline-flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-sky-400" />
                      Dala xaritasi
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-sky-300">
                      {showMap ? 'Yashirish' : 'Ochish'}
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
                        operatorGps={gpsReady ? gps : null}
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
                    Oxirgi harakatlar
                  </div>
                  {farmerHistory.length === 0 ? (
                    <p className="text-xs text-slate-400 py-2">
                      Harakatlar hali yo‘q. Yuqoridagi faol tugmalardan birini bosing.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#1E293B] rounded-xl bg-[#0B1120] border border-[#1E293B] px-3.5">
                      {farmerHistory.map((act) => (
                        <div
                          key={act.id}
                          className="py-3 flex items-start justify-between gap-3 text-xs sm:text-sm"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-100">
                              {act.actionType === 'open'
                                ? `Suv ochildi${act.plannedDurationDays ? ` (${act.plannedDurationDays} kun)` : ''}`
                                : act.actionType === 'pause'
                                  ? 'Suv to‘xtatildi'
                                  : 'Suv yopildi'}
                              {' · '}
                              <span className="text-slate-300 font-normal">{act.reason}</span>
                            </div>
                            <div className="text-slate-400 mt-0.5 text-[11px] font-mono tabular-nums">
                              {formatUzTimestamp(new Date(act.createdAt))} · {act.operatorName}
                            </div>
                          </div>
                          <span className="font-mono font-semibold tabular-nums text-sky-400 shrink-0 text-xs sm:text-sm">
                            {formatM3(act.volumeM3)} m³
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
        <div className="bg-[#111827] border border-slate-700/80 rounded-2xl p-3 sm:p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <MapPin className="w-4 h-4 text-indigo-400" />
              Paxtachi tumani dalalari xaritasi
            </div>
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              {filteredFarmers.length} ta dala
            </span>
          </div>
          <PaxtachiFieldsMap
            farmers={filteredFarmers}
            onSelectFarmer={openFarmerDetail}
            operatorGps={gpsReady ? gps : null}
            heightClass="h-[460px] sm:h-[540px]"
            isOnline={isOnline}
          />
        </div>
      ) : filteredFarmers.length === 0 ? (
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-10 text-center space-y-3">
          <div className="text-sm text-slate-400">
            {activeSection === 'open_fields'
              ? 'Hozircha suv ochilgan dala yo‘q.'
              : 'Biriktirilgan fermerlar topilmadi.'}
          </div>
          {activeSection === 'open_fields' && data.farmers.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveSection('farmers')}
              className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors"
            >
              Fermerlar ro‘yxatiga o‘tish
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
                  : 'border-[#1E293B] hover:border-sky-500/60';

            return (
              <button
                key={farmer.id}
                type="button"
                onClick={() => openFarmerDetail(farmer.id)}
                className={`w-full text-left bg-[#111827] border rounded-xl p-3.5 sm:p-4 space-y-2.5 transition-colors ${cardToneClass}`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-semibold text-white truncate">
                        {farmer.name}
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
                          ? 'O‘TDI'
                          : isOpen && live.isSoon
                            ? 'TEZDA'
                            : isOpen
                              ? 'OCHIQ'
                              : farmer.status === 'paused'
                                ? 'PAUZADA'
                                : meta.label}
                      </span>
                    </div>
                    <div className="text-xs sm:text-sm font-medium text-sky-300 truncate">
                      {farmer.contourNumber} · {farmer.areaHa} ga
                      <span className="text-slate-300 font-normal ml-2">
                        {formatCropSplitSummary(farmer)}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400">
                      {openCount > 0
                        ? `${openCount}-marta`
                        : hasIrrigatedBefore
                          ? 'Avval ichgan'
                          : 'Ichmagan'}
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
                            ? 'Muddati o‘tdi!'
                            : `Qoldi: ${formatDuration(live.remainingSec ?? 0)}`}
                        </span>
                      </div>
                    ) : null}

                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800">
                      <div>
                        <div className="text-[11px] font-medium text-slate-400">Vaqt</div>
                        <div className="text-xs sm:text-sm font-mono font-semibold tabular-nums text-white mt-0.5">
                          {formatDuration(live.totalSec)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-medium text-slate-400">Sarf</div>
                        <div className="text-xs sm:text-sm font-mono font-semibold tabular-nums text-white mt-0.5">
                          {formatM3(live.liveUsedM3)} m³
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[11px] font-medium text-slate-400">Tezlik</div>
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
          <div className="w-full max-w-lg bg-[#111827] border border-[#1E293B] rounded-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-5 py-4 border-b border-[#1E293B] flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">Oflayn navbat</h3>
                <div className="text-xs text-slate-400">
                  {queue.length > 0
                    ? `${queue.length} ta amal yuborilishini kutmoqda`
                    : 'Barcha amallar yuborilgan'}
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
                  Yuborilmagan ({queue.length})
                </div>
                {queue.length === 0 ? (
                  <div className="p-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-xs text-slate-400">
                    Internet yo‘qligida saqlangan amallar shu yerda chiqadi.
                  </div>
                ) : (
                  queue.map((item) => (
                    <div
                      key={item.localId}
                      className="flex items-center gap-3 p-3 rounded-xl bg-[#0B1120] border border-amber-500/30"
                    >
                      {item.photoDataUrl ? (
                        <img
                          src={item.photoDataUrl}
                          alt={item.reason}
                          className="w-14 h-14 rounded-lg object-cover shrink-0 border border-[#1E293B]"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-lg bg-[#111827] border border-[#1E293B] flex items-center justify-center text-[11px] text-slate-400 shrink-0">
                          Rasm yo‘q
                        </div>
                      )}
                      <div className="min-w-0 flex-1 text-xs space-y-0.5">
                        <div className="font-semibold text-slate-100 truncate">
                          {item.farmerName} ({item.contourNumber})
                        </div>
                        <div className="text-amber-300 font-medium">
                          {item.actionType === 'open'
                            ? `OCHISH${item.nextPlannedDurationDays ? ` · ${item.nextPlannedDurationDays} kun` : ''}`
                            : item.actionType === 'pause'
                              ? 'TO‘XTATISH'
                              : 'YOPISH'}
                        </div>
                        <div className="text-slate-400 truncate">{item.reason}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {item.capturedAtLabel}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const nextQ = removeOfflineAction(item.localId);
                          setQueue(nextQ);
                          onQueueCountChange(nextQ.length);
                        }}
                        className="p-2 rounded-lg text-slate-500 hover:text-rose-400"
                        title="O‘chirish"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              {/* Recently synced items */}
              {syncedHistory.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-emerald-400">
                    Oxirgi yuborilganlar
                  </div>
                  <div className="divide-y divide-[#1E293B] rounded-xl bg-[#0B1120] border border-[#1E293B] px-3">
                    {syncedHistory.slice(0, 6).map((rec) => (
                      <div
                        key={rec.localId}
                        className="py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="text-slate-200 truncate">
                            {rec.farmerName} ({rec.contourNumber})
                          </div>
                          <div className="text-slate-500 truncate">{rec.reason}</div>
                        </div>
                        <span className="text-emerald-400 font-medium shrink-0">
                          Yuborildi
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-[#1E293B] flex items-center justify-between gap-2">
              <span className={`text-xs ${isOnline ? 'text-emerald-400' : 'text-amber-400'}`}>
                {isOnline ? 'Internet bor' : 'Internet yo‘q'}
              </span>
              <button
                type="button"
                disabled={!isOnline || queue.length === 0 || syncing}
                onClick={() => void syncOfflineQueue()}
                className="h-9 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? 'Yuborilmoqda...' : 'Hozir yuborish'}
              </button>
            </div>
          </div>
        </div>
      )}
      {sosOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#111827] border border-rose-500/40 rounded-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-5 py-4 border-b border-[#1E293B] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-rose-500/15 border border-rose-500/40 flex items-center justify-center text-rose-400">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">
                    Suv kelmadi / Avariya xabari
                  </h3>
                  <div className="text-xs text-slate-400">
                    Markaziy dispatcherga darhol yuboriladi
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
                  Sababni tanlang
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
                            : 'bg-[#0B1120] border-[#1E293B] text-slate-300 hover:border-rose-500/40'
                        }`}
                      >
                        {r}
                      </button>
                    );
                  })}
                </div>
              </div>

              {data.farmers.length > 0 && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-300">
                    Dala / Fermer
                  </label>
                  <select
                    value={sosFarmerId}
                    onChange={(e) => setSosFarmerId(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100 focus:outline-none focus:border-rose-500"
                  >
                    {data.farmers.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} — {f.farmName} (Kontur {f.contourNumber})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">
                  Qo‘shimcha izoh (ixtiyoriy)
                </label>
                <input
                  type="text"
                  value={sosNote}
                  onChange={(e) => setSosNote(e.target.value)}
                  maxLength={180}
                  placeholder="Masalan: PK-24 yaqinida suv to‘xtab qoldi..."
                  className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-rose-500"
                />
              </div>

              {/* Optional live photo for emergency report */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-300">
                  Rasm (ixtiyoriy · jonli kamera)
                </div>
                {sosPhotoDataUrl ? (
                  <div className="relative rounded-lg overflow-hidden border border-[#1E293B]">
                    <img
                      src={sosPhotoDataUrl}
                      alt="Avariya foto"
                      className="w-full h-44 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setSosPhotoDataUrl('');
                        void startSosCamera();
                      }}
                      className="absolute top-2 right-2 px-2.5 py-1 rounded-md bg-slate-950/80 text-xs text-slate-100 border border-slate-700"
                    >
                      Qayta olish
                    </button>
                  </div>
                ) : sosCameraActive ? (
                  <div className="space-y-2">
                    <video
                      ref={sosVideoRef}
                      playsInline
                      muted
                      className="w-full h-44 object-cover rounded-lg bg-black border border-[#1E293B]"
                    />
                    <button
                      type="button"
                      onClick={captureSosPhoto}
                      className="w-full h-10 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs inline-flex items-center justify-center gap-2"
                    >
                      <Camera className="w-4 h-4" />
                      Rasmga olish
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void startSosCamera()}
                    className="w-full h-20 rounded-lg bg-[#0B1120] border border-dashed border-rose-500/40 hover:border-rose-400 text-rose-300 text-xs font-medium flex flex-col items-center justify-center gap-1 transition-colors"
                  >
                    <Camera className="w-4 h-4" />
                    Avariya rasmini olish (ixtiyoriy)
                  </button>
                )}
                {sosCameraError && (
                  <p className="text-xs text-rose-400">{sosCameraError}</p>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-[#1E293B] grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={sosSending}
                onClick={() => void submitSosReport()}
                className="h-11 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white font-semibold text-xs inline-flex items-center justify-center gap-1.5"
              >
                <AlertTriangle className="w-4 h-4" />
                {sosSending ? 'Yuborilmoqda...' : 'Dispatcherga yuborish'}
              </button>
              <button
                type="button"
                onClick={closeSosModal}
                className="h-11 rounded-lg bg-[#0B1120] hover:bg-[#172033] border border-[#1E293B] text-slate-200 font-semibold text-xs"
              >
                Bekor qilish
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
