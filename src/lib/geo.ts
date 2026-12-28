import type { AntiFraudFlag, Farmer, SystemSettings } from '../types';

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

/** Metres to the field centre or to its accepted gate, whichever is nearer. */
export function distanceToField(
  lat: number,
  lng: number,
  farmer: Pick<Farmer, 'lat' | 'lng' | 'gateLat' | 'gateLng'>
): number {
  const toCentre = haversineDistanceMeters(lat, lng, farmer.lat, farmer.lng);
  if (farmer.gateLat === undefined || farmer.gateLng === undefined) return toCentre;
  return Math.min(toCentre, haversineDistanceMeters(lat, lng, farmer.gateLat, farmer.gateLng));
}

export function evaluateAntiFraud(
  photoLat: number,
  photoLng: number,
  farmer: Farmer,
  gpsAccuracy: number,
  settings: SystemSettings | null
): { flag: AntiFraudFlag; distanceMeters: number } {
  const distanceMeters = distanceToField(photoLat, photoLng, farmer);
  const maxMeters = settings?.geofenceMaxMeters ?? 500;

  if (gpsAccuracy > 150) {
    return { flag: 'low_accuracy', distanceMeters };
  }
  if (distanceMeters > maxMeters) {
    return { flag: 'out_of_range', distanceMeters };
  }

  if (settings?.workHoursEnabled && settings.workHoursStart && settings.workHoursEnd) {
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    if (hhmm < settings.workHoursStart || hhmm > settings.workHoursEnd) {
      return { flag: 'time_restricted', distanceMeters };
    }
  }

  return { flag: 'verified', distanceMeters };
}

export function formatM3(value: number): string {
  return Math.round(value).toLocaleString('ru-RU').replace(/\s/g, ' ');
}

export function formatDuration(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  if (days > 0) return `${days} kun ${hours} soat`;
  if (hours > 0) return `${hours} soat ${minutes} daq`;
  return `${minutes} daq ${sec % 60} son`;
}

/** Calendar date (YYYY-MM-DD) in the device's time zone; toISOString() would give the UTC date. */
export function localDateIso(date: Date = new Date()): string {
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${mm}-${dd}`;
}

export function formatUzTimestamp(date: Date = new Date()): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}.${mm}.${yyyy}, ${hh}:${min}`;
}
