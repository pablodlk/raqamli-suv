import type { AntiFraudFlag, SystemSettings } from '../types';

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

export function evaluateAntiFraud(
  photoLat: number,
  photoLng: number,
  contourLat: number,
  contourLng: number,
  gpsAccuracy: number,
  settings: SystemSettings | null
): { flag: AntiFraudFlag; distanceMeters: number } {
  const distanceMeters = haversineDistanceMeters(photoLat, photoLng, contourLat, contourLng);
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

export function formatCurrency(value: number): string {
  return `${Math.round(value).toLocaleString('ru-RU').replace(/\s/g, ' ')} so‘m`;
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

export function calculateTieredBilling(
  volumeM3: number,
  limitM3: number,
  baseTariff = 450,
  overTariff = 675
): {
  withinLimitM3: number;
  overLimitM3: number;
  baseAmount: number;
  overAmount: number;
  totalAmount: number;
} {
  const withinLimitM3 = Math.min(volumeM3, limitM3);
  const overLimitM3 = Math.max(0, volumeM3 - limitM3);
  const baseAmount = Math.round(withinLimitM3 * baseTariff);
  const overAmount = Math.round(overLimitM3 * overTariff);
  return {
    withinLimitM3,
    overLimitM3,
    baseAmount,
    overAmount,
    totalAmount: baseAmount + overAmount,
  };
}
