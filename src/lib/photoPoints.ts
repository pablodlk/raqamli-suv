import { distanceToField } from './geo';
import type { Farmer, PhotoProof, SystemSettings } from '../types';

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

const ACTION: Record<PhotoProof['actionType'], string> = {
  open: 'ochildi',
  pause: 'pauza',
  close: 'yopildi',
};

export function toPhotoPoint(proof: PhotoProof, farmer: Farmer, settings: SystemSettings): PhotoPoint {
  return {
    id: proof.id,
    lat: proof.lat,
    lng: proof.lng,
    field: { lat: farmer.lat, lng: farmer.lng },
    known: distanceToField(proof.lat, proof.lng, farmer) <= (settings.geofenceMaxMeters || 500),
    title: `${farmer.contourNumber} ${ACTION[proof.actionType]}`,
  };
}

/** The newest photo of every given farmer. */
export function latestPhotoPoints(
  proofs: PhotoProof[],
  farmers: Farmer[],
  settings: SystemSettings
): PhotoPoint[] {
  const newest = new Map<string, PhotoProof>();
  for (const p of proofs) {
    const best = newest.get(p.farmerId);
    if (!best || p.createdAt > best.createdAt) newest.set(p.farmerId, p);
  }
  return farmers.flatMap((f) => {
    const proof = newest.get(f.id);
    return proof ? [toPhotoPoint(proof, f, settings)] : [];
  });
}
