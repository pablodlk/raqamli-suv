import type { Farmer, UserProfile } from '../types';
import { saveDocRecord, patchDocRecord } from './dataOps';
import { NO_FIX } from './gps';
import { liveSeasonM3 } from './irrigation';

interface Remeasure {
  isLocal: boolean;
  profile: UserProfile;
  farmer: Farmer;
  flowLps: number;
  /** Where the tablet was; unknown when a dispatcher enters the figure. */
  place?: { lat: number; lng: number; accuracy: number } | null;
}

/**
 * A new flow for a field whose water is already open. What has flowed so far is settled at
 * the old rate, and counting goes on at the new one; the irrigation itself continues.
 */
export async function remeasureFlow({ isLocal, profile, farmer, flowLps, place }: Remeasure): Promise<void> {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const start = farmer.sessionStartMs || now;
  const ranSec = Math.max(0, (now - start) / 1000);
  const todaySec = Math.min(ranSec, Math.max(0, (now - new Date(now).setHours(0, 0, 0, 0)) / 1000));
  const usedM3 = Number(liveSeasonM3(farmer, now).toFixed(1));
  const totalSec = Math.round((farmer.accumulatedSeconds ?? 0) + ranSec);
  const at = place ?? NO_FIX;

  await saveDocRecord(isLocal, 'waterActions', `act_${now}_${Math.random().toString(36).slice(2, 6)}`, {
    farmerId: farmer.id,
    farmerName: farmer.name,
    farmName: farmer.farmName,
    contourNumber: farmer.contourNumber,
    massif: farmer.massif,
    operatorUid: profile.uid,
    operatorName: profile.displayName,
    tabletId: profile.tabletId,
    actionType: 'measure',
    reason: `Qayta o‘lchandi: ${farmer.flowRateLps} → ${flowLps} l/s`,
    volumeM3: usedM3,
    flowRateLps: flowLps,
    durationSeconds: totalSec,
    plannedDurationDays: farmer.plannedDurationDays ?? 0,
    hasPhoto: false,
    photoProofId: '',
    lat: at.lat,
    lng: at.lng,
    gpsAccuracy: at.accuracy,
    antiFraudFlag: 'verified',
    syncedFromOffline: !navigator.onLine,
    createdAt: nowIso,
  });
  await patchDocRecord(isLocal, 'farmers', farmer.id, {
    status: 'open',
    sessionStartMs: now,
    accumulatedSeconds: totalSec,
    usedM3,
    todayUsedM3: Number((farmer.todayUsedM3 + (todaySec * farmer.flowRateLps) / 1000).toFixed(1)),
    flowRateLps: flowLps,
    updatedAt: nowIso,
  });
}
