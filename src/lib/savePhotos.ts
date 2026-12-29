import type { PhotoProof } from '../types';
import { saveDocRecord } from './dataOps';
import { NO_FIX, type GpsFix } from './gps';

/**
 * Stores all pictures of one action. The first one keeps `id` and stays the main picture;
 * the others carry their number, so that messages about new pictures are sent once.
 */
export async function savePhotos(
  isLocal: boolean,
  id: string,
  shots: { dataUrl: string; fix: GpsFix | null; label: string }[],
  common: Omit<PhotoProof, 'id' | 'lat' | 'lng' | 'gpsAccuracy' | 'dataUrl' | 'capturedAtLabel' | 'part'>
): Promise<void> {
  for (const [i, shot] of shots.entries()) {
    const place = shot.fix ?? NO_FIX;
    await saveDocRecord(isLocal, 'photoProofs', i === 0 ? id : `${id}_${i + 1}`, {
      ...common,
      ...(i > 0 ? { part: i + 1 } : {}),
      lat: place.lat,
      lng: place.lng,
      gpsAccuracy: place.accuracy,
      dataUrl: shot.dataUrl,
      capturedAtLabel: shot.label,
    });
  }
}
