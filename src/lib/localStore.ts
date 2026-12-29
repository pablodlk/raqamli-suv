import type {
  AuditLog,
  Farmer,
  FlowCorrection,
  Hydropost,
  Incident,
  IrrigationSchedule,
  NotificationMessage,
  PhotoProof,
  SystemSettings,
  UserProfile,
  WaterAction,
} from '../types';
import { ensureCanals } from './canals';
import { localDateIso } from './geo';
import { VERIFIED_FARMER_CONTOURS } from './paxtachiContours';
import { DEFAULT_SETTINGS } from './seedService';

const STORAGE_KEY = 'oqava_local_workspace_v1';
const EVENT_NAME = 'oqava_local_workspace_updated';
const CURRENT_DATA_VERSION = 2;

export interface LocalWorkspaceSnapshot {
  dataVersion?: number;
  farmers: Farmer[];
  operators: UserProfile[];
  hydroposts: Hydropost[];
  incidents: Incident[];
  waterActions: WaterAction[];
  photoProofs: PhotoProof[];
  notifications: NotificationMessage[];
  auditLogs: AuditLog[];
  schedules: IrrigationSchedule[];
  corrections: FlowCorrection[];
  settings: SystemSettings;
}

/** Past irrigations for the sample farmers, matching their season readings and current state. */
function buildSampleActions(farmers: Farmer[]): WaterAction[] {
  const HOUR = 3_600_000;
  const now = Date.now();
  // Days since each finished irrigation
  const finished: Record<string, number[]> = {
    farm_bahrom_412: [58, 37, 16],
    farm_jumanazar_208: [44, 21],
    farm_azamat_115: [33, 13],
    farm_shavkat_341: [61, 43, 25, 9],
    farm_shoira_089: [40, 12],
  };
  const out: WaterAction[] = [];
  for (const f of farmers) {
    const add = (actionType: WaterAction['actionType'], at: number, volumeM3: number, seconds: number, reason: string) =>
      out.push({
        id: `act_sample_${f.id}_${at}`,
        farmerId: f.id,
        farmerName: f.name,
        farmName: f.farmName,
        contourNumber: f.contourNumber,
        massif: f.massif,
        operatorUid: f.assignedOperatorUid,
        operatorName: f.assignedOperatorName,
        tabletId: f.assignedTabletId,
        actionType,
        reason,
        volumeM3: Math.round(volumeM3),
        flowRateLps: actionType === 'open' ? 42 : 0,
        durationSeconds: seconds,
        hasPhoto: false,
        lat: f.lat,
        lng: f.lng,
        gpsAccuracy: 4,
        antiFraudFlag: 'verified',
        syncedFromOffline: false,
        createdAt: new Date(at).toISOString(),
      });
    const days = finished[f.id] ?? [];
    const pausedSec = f.status === 'paused' ? (f.accumulatedSeconds ?? 0) : 0;
    const before = f.usedM3 - (pausedSec ? f.todayUsedM3 : 0);
    days.forEach((day, i) => {
      const start = (before * i) / days.length;
      const end = (before * (i + 1)) / days.length;
      const seconds = Math.round(((end - start) * 1000) / 42);
      const closeAt = now - day * 24 * HOUR;
      add('open', closeAt - seconds * 1000, start, 0, 'Rejali sug‘orish');
      add('close', closeAt, end, seconds, 'Sug‘orish tugadi');
    });
    if (f.status === 'open' && f.sessionStartMs) add('open', f.sessionStartMs, before, 0, f.lastReason ?? '');
    if (pausedSec) {
      add('open', now - HOUR - pausedSec * 1000, before, 0, 'Rejali sug‘orish');
      add('pause', now - HOUR, f.usedM3, pausedSec, f.lastReason ?? '');
    }
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const SAMPLE_FARMER_IDS = new Set(Object.keys(VERIFIED_FARMER_CONTOURS));

/** Invented farmers; server/backup.ts clears the same ones. */
export const isSampleFarmer = (id: string): boolean => SAMPLE_FARMER_IDS.has(id) || id.startsWith('demo_');

/** What a new installation starts with: no farmers and no invented readings. */
function buildInitialSnapshot(): LocalWorkspaceSnapshot {
  const sample = buildSampleSnapshot();
  return {
    ...sample,
    farmers: [],
    operators: sample.operators.filter((o) => o.id === 'tablet_local_01'),
    hydroposts: sample.hydroposts.map((h) => ({
      ...h,
      flowRateLps: 0,
      waterLevelCm: 0,
      pressureBar: 0,
      gateOpenPercent: 0,
      status: 'normal',
    })),
    incidents: [],
    waterActions: [],
    schedules: [],
  };
}

/** Invented farmers and irrigations for trying the program out. */
export function buildSampleSnapshot(): LocalWorkspaceSnapshot {
  const now = new Date().toISOString();
  const cBahrom = VERIFIED_FARMER_CONTOURS.farm_bahrom_412;
  const cJuma = VERIFIED_FARMER_CONTOURS.farm_jumanazar_208;
  const cAzamat = VERIFIED_FARMER_CONTOURS.farm_azamat_115;
  const cShavkat = VERIFIED_FARMER_CONTOURS.farm_shavkat_341;
  const cShoira = VERIFIED_FARMER_CONTOURS.farm_shoira_089;

  const operators: UserProfile[] = [
    {
      id: 'tablet_local_01',
      uid: 'tablet_local_01',
      displayName: 'Alisher Karimov',
      role: 'operator',
      tabletId: 'Planshet-01',
      assignedMassif: 'Ziyovuddin massivi',
      batteryPercent: 88,
      isOnline: true,
      networkType: '4G LTE',
      lastLat: cBahrom.lat,
      lastLng: cBahrom.lng,
      gpsAccuracy: 2.3,
      todayActionsCount: 14,
      assignedFarmersCount: 5,
      lastSyncAt: now,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'op_jasur_18',
      uid: 'op_jasur_18',
      displayName: 'Jasur Normatov',
      role: 'operator',
      tabletId: 'Planshet-18',
      assignedMassif: 'Burqut massivi',
      batteryPercent: 12,
      isOnline: true,
      networkType: '3G/4G',
      lastLat: cShoira.lat,
      lastLng: cShoira.lng,
      gpsAccuracy: 2.9,
      todayActionsCount: 8,
      assignedFarmersCount: 9,
      lastSyncAt: now,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'op_farhod_07',
      uid: 'op_farhod_07',
      displayName: 'Farhod To‘rayev',
      role: 'operator',
      tabletId: 'Planshet-07',
      assignedMassif: 'Sultonobod massivi',
      batteryPercent: 76,
      isOnline: true,
      networkType: '4G LTE',
      lastLat: cShavkat.lat,
      lastLng: cShavkat.lng,
      gpsAccuracy: 2.1,
      todayActionsCount: 19,
      assignedFarmersCount: 14,
      lastSyncAt: now,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const hydroposts: Hydropost[] = [
    {
      id: 'hp_boston_pk0',
      name: 'Narpay kanali PK-0 (Ziyovuddin)',
      code: 'PK-0',
      parentPostId: '',
      kind: 'auto_ultrasonic',
      massif: 'Ziyovuddin massivi',
      flowRateLps: 1840,
      maxFlowRateLps: 2400,
      waterLevelCm: 142,
      pressureBar: 4.4,
      gateOpenPercent: 85,
      status: 'normal',
      updatedAt: now,
    },
    {
      id: 'hp_boston_pk24',
      name: 'Ziyovuddin PK-24',
      code: 'PK-24',
      parentPostId: 'hp_boston_pk0',
      kind: 'auto_ultrasonic',
      massif: 'Ziyovuddin massivi',
      flowRateLps: 820,
      maxFlowRateLps: 1200,
      waterLevelCm: 115,
      pressureBar: 4.1,
      gateOpenPercent: 65,
      status: 'normal',
      updatedAt: now,
    },
    {
      id: 'hp_boston_pk42',
      name: 'Ziyovuddin PK-42',
      code: 'PK-42',
      parentPostId: 'hp_boston_pk24',
      kind: 'auto_radar',
      massif: 'Ziyovuddin massivi',
      flowRateLps: 610,
      maxFlowRateLps: 700,
      waterLevelCm: 92,
      pressureBar: 3.8,
      gateOpenPercent: 55,
      status: 'warning',
      updatedAt: now,
    },
    {
      id: 'hp_oqoltin_pk12',
      name: 'Sultonobod PK-12',
      code: 'PK-12',
      parentPostId: 'hp_boston_pk0',
      kind: 'auto_ultrasonic',
      massif: 'Sultonobod massivi',
      flowRateLps: 980,
      maxFlowRateLps: 1300,
      waterLevelCm: 110,
      pressureBar: 4.3,
      gateOpenPercent: 70,
      status: 'normal',
      updatedAt: now,
    },
    {
      id: 'hp_yangiyer_pk08',
      name: 'G‘allaquduq PK-08',
      code: 'PK-08',
      parentPostId: 'hp_oqoltin_pk12',
      kind: 'mechanical',
      massif: 'G‘allaquduq massivi',
      flowRateLps: 600,
      maxFlowRateLps: 1000,
      waterLevelCm: 78,
      pressureBar: 3.9,
      gateOpenPercent: 45,
      status: 'normal',
      updatedAt: now,
    },
  ];

  const farmers: Farmer[] = [
    {
      id: 'farm_bahrom_412',
      name: 'Ergashev Bahrom',
      farmName: 'BAHROM-AGRO FX',
      contourNumber: cBahrom.contourNumber,
      massif: cBahrom.massif,
      areaHa: cBahrom.areaHa,
      cropType: 'Paxta',
      cropPlots: [
        { id: 'p_bahrom_1', cropType: 'Paxta', areaHa: 6.2, color: '#10B981' },
        { id: 'p_bahrom_2', cropType: 'G‘alla (Bug‘doy)', areaHa: 5.7, color: '#F59E0B' },
      ],
      polygonPoints: cBahrom.polygonPoints,
      hydropostId: 'hp_boston_pk24',
      assignedOperatorUid: 'tablet_local_01',
      assignedOperatorName: 'Alisher Karimov',
      assignedTabletId: 'Planshet-01',
      seasonalLimitM3: 25000,
      usedM3: 18450,
      todayUsedM3: 1240,
      flowRateLps: 42,
      status: 'open',
      sessionStartMs: Date.now() - 3 * 3600 * 1000,
      accumulatedSeconds: 0,
      plannedDurationDays: 3,
      plannedEndMs: Date.now() + (3 * 24 - 3) * 3600 * 1000,
      lastReason: 'Rejali sug‘orish',
      lat: cBahrom.lat,
      lng: cBahrom.lng,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'farm_jumanazar_208',
      name: 'Qodirov Jumanazar',
      farmName: 'BULOQ-NUR FX',
      contourNumber: cJuma.contourNumber,
      massif: cJuma.massif,
      areaHa: cJuma.areaHa,
      cropType: 'G‘alla (Bug‘doy)',
      cropPlots: [
        { id: 'p_juma_1', cropType: 'G‘alla (Bug‘doy)', areaHa: 6.0, color: '#F59E0B' },
        { id: 'p_juma_2', cropType: 'Makkajo‘xori', areaHa: 4.7, color: '#0EA5E9' },
      ],
      polygonPoints: cJuma.polygonPoints,
      hydropostId: 'hp_boston_pk42',
      assignedOperatorUid: 'tablet_local_01',
      assignedOperatorName: 'Alisher Karimov',
      assignedTabletId: 'Planshet-01',
      seasonalLimitM3: 30000,
      usedM3: 14200,
      todayUsedM3: 680,
      flowRateLps: 0,
      status: 'paused',
      sessionStartMs: 0,
      accumulatedSeconds: 5400,
      lastReason: 'Asosiy kanalda suv uzildi',
      lat: cJuma.lat,
      lng: cJuma.lng,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'farm_azamat_115',
      name: 'Sultonov Azamat',
      farmName: 'AZAMAT-PAXTA FX',
      contourNumber: cAzamat.contourNumber,
      massif: cAzamat.massif,
      areaHa: cAzamat.areaHa,
      cropType: 'Paxta',
      cropPlots: [
        { id: 'p_azamat_1', cropType: 'Paxta', areaHa: 8.7, color: '#10B981' },
      ],
      polygonPoints: cAzamat.polygonPoints,
      hydropostId: 'hp_yangiyer_pk08',
      assignedOperatorUid: 'tablet_local_01',
      assignedOperatorName: 'Alisher Karimov',
      assignedTabletId: 'Planshet-01',
      seasonalLimitM3: 12000,
      usedM3: 6820,
      todayUsedM3: 540,
      flowRateLps: 28,
      status: 'open',
      sessionStartMs: Date.now() - 80 * 60 * 1000,
      accumulatedSeconds: 0,
      plannedDurationDays: 2,
      plannedEndMs: Date.now() + (2 * 24 * 60 - 80) * 60 * 1000,
      lastReason: 'Grafik bo‘yicha navbat',
      lat: cAzamat.lat,
      lng: cAzamat.lng,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'farm_shavkat_341',
      name: 'Nazarov Shavkat',
      farmName: 'YANGI-YER FX',
      contourNumber: cShavkat.contourNumber,
      massif: cShavkat.massif,
      areaHa: cShavkat.areaHa,
      cropType: 'Paxta',
      cropPlots: [
        { id: 'p_shavkat_1', cropType: 'Paxta', areaHa: 10.3, color: '#10B981' },
        { id: 'p_shavkat_2', cropType: 'Beda', areaHa: 5.0, color: '#84CC16' },
      ],
      polygonPoints: cShavkat.polygonPoints,
      hydropostId: 'hp_oqoltin_pk12',
      assignedOperatorUid: 'tablet_local_01',
      assignedOperatorName: 'Alisher Karimov',
      assignedTabletId: 'Planshet-01',
      seasonalLimitM3: 20000,
      usedM3: 24800,
      todayUsedM3: 0,
      flowRateLps: 0,
      status: 'over_limit',
      sessionStartMs: 0,
      accumulatedSeconds: 0,
      lastReason: 'Limitdan oshgan',
      lat: cShavkat.lat,
      lng: cShavkat.lng,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'farm_shoira_089',
      name: 'Karimova Shoira',
      farmName: 'BARAKA-AGRO FX',
      contourNumber: cShoira.contourNumber,
      massif: cShoira.massif,
      areaHa: cShoira.areaHa,
      cropType: 'G‘alla (Bug‘doy)',
      cropPlots: [
        { id: 'p_shoira_1', cropType: 'G‘alla (Bug‘doy)', areaHa: 9.7, color: '#F59E0B' },
        { id: 'p_shoira_2', cropType: 'Mosh', areaHa: 6.0, color: '#14B8A6' },
      ],
      polygonPoints: cShoira.polygonPoints,
      hydropostId: 'hp_boston_pk24',
      assignedOperatorUid: 'tablet_local_01',
      assignedOperatorName: 'Alisher Karimov',
      assignedTabletId: 'Planshet-01',
      seasonalLimitM3: 15000,
      usedM3: 9100,
      todayUsedM3: 410,
      flowRateLps: 0,
      status: 'closed',
      sessionStartMs: 0,
      accumulatedSeconds: 0,
      lastReason: 'Sug‘orish tugadi',
      lat: cShoira.lat,
      lng: cShoira.lng,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const incidents: Incident[] = [
    {
      id: 'inc_2408',
      code: '#AV-2408',
      locationLabel: 'Ziyovuddin kanali, PK-42',
      massif: 'Ziyovuddin massivi',
      kind: 'outage',
      reason: 'Elektr o‘chdi / Dvigatel nosozligi',
      responsibleUid: 'tablet_local_01',
      responsibleName: 'Alisher Karimov',
      tabletId: 'Planshet-01',
      status: 'in_progress',
      savedVolumeM3: 4200,
      startedLabel: '24.12.2026, 18:05',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'inc_2407',
      code: '#AV-2407',
      locationLabel: 'Sultonobod shoxobchasi, PK-12',
      massif: 'Sultonobod massivi',
      kind: 'outage',
      reason: 'Nasos ta’miri',
      responsibleUid: 'op_farhod_07',
      responsibleName: 'Farhod To‘rayev',
      tabletId: 'Planshet-07',
      status: 'monitored',
      savedVolumeM3: 3800,
      startedLabel: '24.12.2026, 17:22',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'inc_2405',
      code: '#AV-2405',
      locationLabel: 'G‘allaquduq kanali, PK-08',
      massif: 'G‘allaquduq massivi',
      kind: 'planned',
      reason: 'To‘siqni tozalash',
      responsibleUid: 'op_jasur_18',
      responsibleName: 'Jasur Normatov',
      tabletId: 'Planshet-18',
      status: 'resolved',
      savedVolumeM3: 4400,
      startedLabel: '24.12.2026, 15:10',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const todayIso = localDateIso();
  const tomorrowDate = localDateIso(new Date(Date.now() + 86400000));

  const schedules: IrrigationSchedule[] = [
    {
      id: 'sch_bahrom_1',
      farmerId: 'farm_bahrom_412',
      farmerName: 'Ergashev Bahrom',
      farmName: 'BAHROM-AGRO FX',
      contourNumber: cBahrom.contourNumber,
      massif: cBahrom.massif,
      hydropostId: 'hp_boston_pk24',
      hydropostName: 'Ziyovuddin PK-24',
      date: todayIso,
      startTime: '06:00',
      endTime: '14:00',
      plannedM3: 1800,
      operatorUid: 'tablet_local_01',
      operatorName: 'Alisher Karimov',
      status: 'active',
      notes: 'Paxta bo‘lagi navbati',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'sch_shoira_1',
      farmerId: 'farm_shoira_089',
      farmerName: 'Karimova Shoira',
      farmName: 'BARAKA-AGRO FX',
      contourNumber: cShoira.contourNumber,
      massif: cShoira.massif,
      hydropostId: 'hp_boston_pk24',
      hydropostName: 'Ziyovuddin PK-24',
      date: todayIso,
      startTime: '15:00',
      endTime: '21:00',
      plannedM3: 1200,
      operatorUid: 'tablet_local_01',
      operatorName: 'Alisher Karimov',
      status: 'planned',
      notes: 'G‘alla va mosh sug‘orishi',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'sch_juma_1',
      farmerId: 'farm_jumanazar_208',
      farmerName: 'Qodirov Jumanazar',
      farmName: 'BULOQ-NUR FX',
      contourNumber: cJuma.contourNumber,
      massif: cJuma.massif,
      hydropostId: 'hp_boston_pk42',
      hydropostName: 'Ziyovuddin PK-42',
      date: tomorrowDate,
      startTime: '07:00',
      endTime: '16:00',
      plannedM3: 2100,
      operatorUid: 'tablet_local_01',
      operatorName: 'Alisher Karimov',
      status: 'planned',
      notes: 'Makkajo‘xori qismini sug‘orish',
      createdAt: now,
      updatedAt: now,
    },
  ];

  return {
    dataVersion: CURRENT_DATA_VERSION,
    farmers,
    operators,
    hydroposts: ensureCanals(hydroposts),
    incidents,
    waterActions: buildSampleActions(farmers),
    photoProofs: [],
    notifications: [],
    corrections: [],
    auditLogs: [],
    schedules,
    settings: { ...DEFAULT_SETTINGS, updatedAt: now },
  };
}

const MASSIF_MIGRATION_MAP: Record<string, string> = {
  'Bo‘ston massivi': 'Ziyovuddin massivi',
  'Oqoltin massivi': 'Sultonobod massivi',
  'Yangiyer massivi': 'G‘allaquduq massivi',
  'G‘allaorol massivi': 'Burqut massivi',
};

const OLD_TOWN_COORDS: Record<string, { lat: number; lng: number }> = {
  farm_bahrom_412: { lat: 40.0418, lng: 65.6612 },
  farm_jumanazar_208: { lat: 40.0472, lng: 65.6695 },
  farm_azamat_115: { lat: 40.0265, lng: 65.6428 },
  farm_shavkat_341: { lat: 40.0518, lng: 65.6442 },
  farm_shoira_089: { lat: 40.1025, lng: 65.5145 },
};

const DEFAULT_PLOTS_V2: Record<string, Farmer['cropPlots']> = {
  farm_bahrom_412: [
    { id: 'p_bahrom_1', cropType: 'Paxta', areaHa: 6.2, color: '#10B981' },
    { id: 'p_bahrom_2', cropType: 'G‘alla (Bug‘doy)', areaHa: 5.7, color: '#F59E0B' },
  ],
  farm_jumanazar_208: [
    { id: 'p_juma_1', cropType: 'G‘alla (Bug‘doy)', areaHa: 6.0, color: '#F59E0B' },
    { id: 'p_juma_2', cropType: 'Makkajo‘xori', areaHa: 4.7, color: '#0EA5E9' },
  ],
  farm_azamat_115: [
    { id: 'p_azamat_1', cropType: 'Paxta', areaHa: 8.7, color: '#10B981' },
  ],
  farm_shavkat_341: [
    { id: 'p_shavkat_1', cropType: 'Paxta', areaHa: 10.3, color: '#10B981' },
    { id: 'p_shavkat_2', cropType: 'Beda', areaHa: 5.0, color: '#84CC16' },
  ],
  farm_shoira_089: [
    { id: 'p_shoira_1', cropType: 'G‘alla (Bug‘doy)', areaHa: 9.7, color: '#F59E0B' },
    { id: 'p_shoira_2', cropType: 'Mosh', areaHa: 6.0, color: '#14B8A6' },
  ],
};

function isOldBadTownCoord(id: string, lat: number, lng: number): boolean {
  if (lat > 41.0 && lng > 68.0) return true;
  const bad = OLD_TOWN_COORDS[id];
  if (!bad) return false;
  return Math.abs(lat - bad.lat) < 0.0008 && Math.abs(lng - bad.lng) < 0.0008;
}

function migrateMassif(name: string): string {
  return MASSIF_MIGRATION_MAP[name] ?? name;
}

export function loadLocalWorkspace(): LocalWorkspaceSnapshot {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalWorkspaceSnapshot;
      let changed = (parsed.dataVersion ?? 1) < CURRENT_DATA_VERSION;

      const upgradedFarmers = Array.isArray(parsed.farmers)
        ? parsed.farmers.map((f) => {
            let next = f;
            const verified = VERIFIED_FARMER_CONTOURS[f.id];
            const needsRelocation =
              verified &&
              ((parsed.dataVersion ?? 1) < CURRENT_DATA_VERSION ||
                isOldBadTownCoord(f.id, f.lat, f.lng) ||
                !f.polygonPoints ||
                f.polygonPoints.length < 3);

            if (needsRelocation && verified) {
              next = {
                ...next,
                lat: verified.lat,
                lng: verified.lng,
                areaHa: verified.areaHa,
                massif: verified.massif,
                contourNumber: verified.contourNumber,
                polygonPoints: verified.polygonPoints,
                cropPlots: DEFAULT_PLOTS_V2[f.id] ?? next.cropPlots,
              };
              changed = true;
            } else if (MASSIF_MIGRATION_MAP[f.massif]) {
              next = { ...next, massif: migrateMassif(f.massif) };
              changed = true;
            }
            return next;
          })
        : [];

      const upgradedOperators = Array.isArray(parsed.operators)
        ? parsed.operators.map((op) => {
            const oldOp =
              (op.lastLat ?? 0) > 41.0 && (op.lastLng ?? 0) > 68.0 ||
              (Math.abs((op.lastLat ?? 0) - 40.0418) < 0.0008 && Math.abs((op.lastLng ?? 0) - 65.6612) < 0.0008) ||
              (Math.abs((op.lastLat ?? 0) - 40.1025) < 0.0008 && Math.abs((op.lastLng ?? 0) - 65.5145) < 0.0008) ||
              (Math.abs((op.lastLat ?? 0) - 40.0265) < 0.0008 && Math.abs((op.lastLng ?? 0) - 65.6428) < 0.0008);
            if (oldOp || (parsed.dataVersion ?? 1) < CURRENT_DATA_VERSION) {
              changed = true;
              const target =
                op.id === 'op_jasur_18'
                  ? VERIFIED_FARMER_CONTOURS.farm_shoira_089
                  : op.id === 'op_farhod_07'
                    ? VERIFIED_FARMER_CONTOURS.farm_shavkat_341
                    : VERIFIED_FARMER_CONTOURS.farm_bahrom_412;
              return {
                ...op,
                lastLat: target.lat,
                lastLng: target.lng,
                assignedMassif: migrateMassif(op.assignedMassif),
              };
            }
            return op;
          })
        : [];

      const upgradedHydroposts = Array.isArray(parsed.hydroposts)
        ? parsed.hydroposts.map((hp) => {
            if (MASSIF_MIGRATION_MAP[hp.massif]) {
              changed = true;
              return {
                ...hp,
                massif: migrateMassif(hp.massif),
                name: hp.name
                  .replace('Bo‘ston PK-0 (Bosh darvoza)', 'Narpay kanali PK-0 (Ziyovuddin)')
                  .replace('Bo‘ston', 'Ziyovuddin')
                  .replace('Oqoltin', 'Sultonobod')
                  .replace('Yangiyer', 'G‘allaquduq'),
              };
            }
            return hp;
          })
        : [];

      const upgradedIncidents = Array.isArray(parsed.incidents)
        ? parsed.incidents.map((inc) => {
            if (MASSIF_MIGRATION_MAP[inc.massif]) {
              changed = true;
              return {
                ...inc,
                massif: migrateMassif(inc.massif),
                locationLabel: inc.locationLabel
                  .replace('Bo‘ston', 'Ziyovuddin')
                  .replace('Oqoltin', 'Sultonobod')
                  .replace('Yangiyer', 'G‘allaquduq'),
              };
            }
            return inc;
          })
        : [];

      const hasSchedules = Array.isArray(parsed.schedules);
      if (!hasSchedules) changed = true;

      if (changed) {
        const upgraded: LocalWorkspaceSnapshot = {
          ...parsed,
          dataVersion: CURRENT_DATA_VERSION,
          farmers: upgradedFarmers,
          operators: upgradedOperators,
          hydroposts: upgradedHydroposts,
          incidents: upgradedIncidents,
          schedules: hasSchedules ? parsed.schedules : [],
          corrections: parsed.corrections ?? [],
        };
        saveLocalWorkspace(upgraded);
        return upgraded;
      }
      return { ...parsed, schedules: parsed.schedules ?? [], corrections: parsed.corrections ?? [] };
    }
  } catch {
    // Reset on corruption
  }
  const initial = buildInitialSnapshot();
  saveLocalWorkspace(initial);
  return initial;
}

export function saveLocalWorkspace(next: LocalWorkspaceSnapshot): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Trim photos if storage fills up
    for (const keep of [12, 3, 0]) {
      try {
        const trimmed = { ...next, photoProofs: next.photoProofs.slice(0, keep) };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
        break;
      } catch {
        // Still full: keep fewer photos
      }
    }
  }
  window.dispatchEvent(new Event(EVENT_NAME));
}

export function updateLocalWorkspace(
  updater: (prev: LocalWorkspaceSnapshot) => LocalWorkspaceSnapshot
): void {
  const next = updater(loadLocalWorkspace());
  saveLocalWorkspace(next);
}

export function subscribeLocalWorkspace(listener: () => void): () => void {
  window.addEventListener(EVENT_NAME, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(EVENT_NAME, listener);
    window.removeEventListener('storage', listener);
  };
}
