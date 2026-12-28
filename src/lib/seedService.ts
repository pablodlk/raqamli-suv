import { doc, getDoc, setDoc, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  BillingInvoice,
  Farmer,
  Hydropost,
  Incident,
  SystemSettings,
  UserProfile,
} from '../types';
import { calculateTieredBilling } from './geo';
import { VERIFIED_FARMER_CONTOURS } from './paxtachiContours';

export const DEFAULT_SETTINGS: SystemSettings = {
  baseTariff: 450,
  overLimitMultiplier: 1.5,
  overLimitTariff: 675,
  defaultSeasonalLimitM3: 120000,
  warningPercentThreshold: 90,
  blockGallery: true,
  requireGpsStamp: true,
  offlineSyncEnabled: true,
  workHoursEnabled: true,
  workHoursStart: '06:00',
  workHoursEnd: '21:00',
  deviceBindingEnabled: true,
  geofenceMaxMeters: 500,
  telegramEnabled: false,
  telegramGroupId: '',
  notifyOutage: true,
  notifyLowBattery: true,
  notifyLimit90: true,
  notifyNewPhoto: false,
  updatedBy: 'Tizim',
  updatedAt: new Date().toISOString(),
};

export async function ensureDefaultSettings(): Promise<SystemSettings> {
  const ref = doc(db, 'settings', 'config');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as SystemSettings;
    }
    return DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function seedInitialWorkspaceData(adminUser: UserProfile): Promise<void> {
  const now = new Date().toISOString();
  const batch = writeBatch(db);

  // 1. Default system settings
  batch.set(doc(db, 'settings', 'config'), {
    ...DEFAULT_SETTINGS,
    updatedBy: adminUser.displayName,
    updatedAt: now,
  });

  const cBahrom = VERIFIED_FARMER_CONTOURS.farm_bahrom_412;
  const cJuma = VERIFIED_FARMER_CONTOURS.farm_jumanazar_208;
  const cAzamat = VERIFIED_FARMER_CONTOURS.farm_azamat_115;
  const cShavkat = VERIFIED_FARMER_CONTOURS.farm_shavkat_341;
  const cShoira = VERIFIED_FARMER_CONTOURS.farm_shoira_089;

  // 2. Seed initial sample operators (tablet fleet)
  const sampleOperators: Omit<UserProfile, 'id'>[] = [
    {
      uid: 'op_alisher_04',
      displayName: 'Alisher Karimov',
      role: 'operator',
      tabletId: 'Planshet-04',
      assignedMassif: 'Ziyovuddin massivi',
      batteryPercent: 84,
      isOnline: true,
      networkType: '4G LTE',
      lastLat: cBahrom.lat,
      lastLng: cBahrom.lng,
      gpsAccuracy: 2.4,
      todayActionsCount: 14,
      assignedFarmersCount: 12,
      lastSyncAt: now,
      createdAt: now,
      updatedAt: now,
    },
    {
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
  for (const op of sampleOperators) {
    batch.set(doc(db, 'users', op.uid), op);
  }

  // 3. Seed hydroposts (canal schematic)
  const hydroposts: (Omit<Hydropost, 'id'> & { id: string })[] = [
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
  for (const hp of hydroposts) {
    const { id, ...data } = hp;
    batch.set(doc(db, 'hydroposts', id), data);
  }

  // 4. Seed farmers (verified real OSM farmland contours in Paxtachi district)
  const farmers: (Omit<Farmer, 'id'> & { id: string })[] = [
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
      assignedOperatorUid: adminUser.uid,
      assignedOperatorName: adminUser.displayName,
      assignedTabletId: adminUser.tabletId,
      seasonalLimitM3: 25000,
      usedM3: 18450,
      todayUsedM3: 1240,
      flowRateLps: 42,
      status: 'open',
      sessionStartMs: Date.now() - 3 * 3600 * 1000,
      accumulatedSeconds: 0,
      lastReason: 'Rejali sug‘orish (bosqich-2)',
      lat: cBahrom.lat,
      lng: cBahrom.lng,
      paidAmountSum: 8302500,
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
      assignedOperatorUid: adminUser.uid,
      assignedOperatorName: adminUser.displayName,
      assignedTabletId: adminUser.tabletId,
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
      paidAmountSum: 4500000,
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
      assignedOperatorUid: adminUser.uid,
      assignedOperatorName: adminUser.displayName,
      assignedTabletId: adminUser.tabletId,
      seasonalLimitM3: 12000,
      usedM3: 6820,
      todayUsedM3: 540,
      flowRateLps: 28,
      status: 'open',
      sessionStartMs: Date.now() - 80 * 60 * 1000,
      accumulatedSeconds: 0,
      lastReason: 'Grafik bo‘yicha navbat',
      lat: cAzamat.lat,
      lng: cAzamat.lng,
      paidAmountSum: 3069000,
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
      assignedOperatorUid: adminUser.uid,
      assignedOperatorName: adminUser.displayName,
      assignedTabletId: adminUser.tabletId,
      seasonalLimitM3: 20000,
      usedM3: 24800,
      todayUsedM3: 0,
      flowRateLps: 0,
      status: 'over_limit',
      sessionStartMs: 0,
      accumulatedSeconds: 0,
      lastReason: 'Limitdan oshgan (nazoratda)',
      lat: cShavkat.lat,
      lng: cShavkat.lng,
      paidAmountSum: 4500000,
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
      assignedOperatorUid: adminUser.uid,
      assignedOperatorName: adminUser.displayName,
      assignedTabletId: adminUser.tabletId,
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
      paidAmountSum: 4095000,
      createdAt: now,
      updatedAt: now,
    },
  ];
  for (const f of farmers) {
    const { id, ...data } = f;
    batch.set(doc(db, 'farmers', id), data);
  }

  // 5. Seed billing invoices computed from 450 / 675 UZS tiered formula
  for (const f of farmers) {
    const calc = calculateTieredBilling(f.usedM3, f.seasonalLimitM3, 450, 675);
    const paid = Math.min(f.paidAmountSum ?? 0, calc.totalAmount);
    const debt = Math.max(0, calc.totalAmount - paid);
    const inv: Omit<BillingInvoice, 'id'> = {
      farmerId: f.id,
      farmerName: f.name,
      farmName: f.farmName,
      massif: f.massif,
      contourNumber: f.contourNumber,
      periodLabel: 'Dekabr 2026',
      volumeM3: f.usedM3,
      limitM3: f.seasonalLimitM3,
      overLimitM3: calc.overLimitM3,
      baseTariff: 450,
      overTariff: 675,
      totalAmount: calc.totalAmount,
      paidAmount: paid,
      debtAmount: debt,
      paymentMethod: f.id.includes('azamat') ? 'electronic' : f.id.includes('shoira') ? 'cash' : 'bank',
      status: debt === 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
      createdAt: now,
      updatedAt: now,
    };
    batch.set(doc(db, 'billingInvoices', `inv_${f.id}`), inv);
  }

  // 6. Seed incidents
  const incidents: (Omit<Incident, 'id'> & { id: string })[] = [
    {
      id: 'inc_2408',
      code: '#AV-2408',
      locationLabel: 'Ziyovuddin kanali, PK-42',
      massif: 'Ziyovuddin massivi',
      kind: 'outage',
      reason: 'Elektr o‘chdi / Dvigatel nosozligi',
      responsibleUid: adminUser.uid,
      responsibleName: 'Alisher Karimov',
      tabletId: 'Planshet-04',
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
      reason: 'Nasos ta’miri / Podshipnik almashtirish',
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
      reason: 'To‘siqni tozalash va shlyuz profilaktikasi',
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
  for (const inc of incidents) {
    const { id, ...data } = inc;
    batch.set(doc(db, 'incidents', id), data);
  }

  // 7. Audit log entry
  batch.set(doc(db, 'auditLogs', `seed_${Date.now()}`), {
    actorUid: adminUser.uid,
    actorName: adminUser.displayName,
    action: 'INIT_SEED',
    target: 'system',
    summary: 'Boshlang‘ich hudud, fermer, gidropost, billing va avariya ma’lumotlari yuklandi.',
    createdAt: now,
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'batch_seed');
  }
}

export async function logAuditEvent(
  actor: UserProfile,
  action: string,
  target: string,
  summary: string
): Promise<void> {
  try {
    const id = `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    await setDoc(doc(db, 'auditLogs', id), {
      actorUid: actor.uid,
      actorName: actor.displayName,
      action,
      target,
      summary,
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    // Non-blocking audit log error logging
    console.warn('Audit log write skipped:', err);
  }
}
