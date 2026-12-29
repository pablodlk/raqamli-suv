import { distanceToField, formatUzTimestamp, hasPlace } from './geo';
import { NO_FIX } from './gps';
import { t, type TextKey } from './i18n';
import type { ActionType, Farmer, PhotoProof, SystemSettings } from '../types';

export interface PhotoPoint {
  id: string;
  lat: number;
  lng: number;
  /** Centre of the field the photo belongs to. */
  field: { lat: number; lng: number };
  /** Taken near the field or its accepted gate. */
  known: boolean;
  title: string;
}

export const ACTION_LOOK: Record<ActionType, { label: TextKey; cls: string }> = {
  open: { label: 'Ochildi', cls: 'bg-emerald-500/15 text-emerald-400' },
  pause: { label: 'To‘xtatildi', cls: 'bg-amber-500/15 text-amber-400' },
  close: { label: 'Yopildi', cls: 'bg-rose-500/15 text-rose-400' },
  measure: { label: 'Qayta o‘lchandi', cls: 'bg-sky-500/15 text-sky-400' },
};

/** False when the photo was saved without a position; its coordinates mean nothing then. */
export function hasPosition(p: { gpsAccuracy: number }): boolean {
  return p.gpsAccuracy !== NO_FIX.accuracy;
}

export function toPhotoPoint(proof: PhotoProof, farmer: Farmer, settings: SystemSettings): PhotoPoint {
  return {
    id: proof.id,
    lat: proof.lat,
    lng: proof.lng,
    field: { lat: farmer.lat, lng: farmer.lng },
    known: hasPlace(farmer) && distanceToField(proof.lat, proof.lng, farmer) <= (settings.geofenceMaxMeters || 500),
    title: `${t(ACTION_LOOK[proof.actionType].label)} · ${formatUzTimestamp(new Date(proof.createdAt)).replace(/\.\d{4},/, '')}`,
  };
}
