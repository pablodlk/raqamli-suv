export interface GpsFix {
  lat: number;
  lng: number;
  /** Metres. */
  accuracy: number;
  /** When this device received the position. */
  at: number;
}

/** Stored where a position is required but none was found; its accuracy marks it as unusable. */
export const NO_FIX: GpsFix = { lat: 40.053658, lng: 65.637634, accuracy: 999, at: 0 };

const FRESH_MS = 10_000;
const GOOD_ACCURACY_M = 50;
const WAIT_MS = 30_000;

export function toGpsFix(pos: GeolocationPosition): GpsFix {
  return {
    lat: Number(pos.coords.latitude.toFixed(6)),
    lng: Number(pos.coords.longitude.toFixed(6)),
    accuracy: Math.max(1, Math.round(pos.coords.accuracy * 10) / 10),
    at: Date.now(),
  };
}

/**
 * Where the tablet is right now; works from satellites, without internet. An old position
 * is never returned: evidence must not carry the place of the previous field. Waits for a
 * precise fix and settles for the best one received, or null when there was none.
 */
export function getFreshFix(last: GpsFix | null): Promise<GpsFix | null> {
  if (last && Date.now() - last.at < FRESH_MS && last.accuracy <= GOOD_ACCURACY_M) {
    return Promise.resolve(last);
  }
  if (!navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    let best: GpsFix | null = null;
    const finish = () => {
      window.clearTimeout(timer);
      navigator.geolocation.clearWatch(watchId);
      resolve(best);
    };
    const timer = window.setTimeout(finish, WAIT_MS);
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const fix = toGpsFix(pos);
        if (!best || fix.accuracy <= best.accuracy) best = fix;
        if (best.accuracy <= GOOD_ACCURACY_M) finish();
      },
      (err) => {
        // No signal yet is worth waiting for, a refused permission is not
        if (err.code === err.PERMISSION_DENIED) finish();
      },
      { enableHighAccuracy: true, maximumAge: 0 }
    );
  });
}
