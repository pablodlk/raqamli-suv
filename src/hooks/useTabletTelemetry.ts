import { useEffect, useRef, useState } from 'react';
import { sendHeartbeat } from '../lib/serverSync';

interface BatteryManager extends EventTarget {
  level: number;
  charging: boolean;
}

interface GpsFix {
  lat: number;
  lng: number;
  accuracy: number;
}

/** Reads the real battery level and reports this tablet's status to the server every minute. */
export function useTabletTelemetry(enabled: boolean, gps: GpsFix | null): number | null {
  const [battery, setBattery] = useState<{ percent: number; charging: boolean } | null>(null);
  const latest = useRef({ battery, gps });
  latest.current = { battery, gps };

  useEffect(() => {
    // Chrome/Android only; elsewhere the level stays unknown instead of invented
    const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManager> };
    let manager: BatteryManager | null = null;
    let active = true;
    const read = () => {
      if (manager && active) {
        setBattery({ percent: Math.round(manager.level * 100), charging: manager.charging });
      }
    };
    nav.getBattery?.().then(
      (m) => {
        if (!active) return;
        manager = m;
        read();
        m.addEventListener('levelchange', read);
        m.addEventListener('chargingchange', read);
      },
      () => undefined
    );
    return () => {
      active = false;
      manager?.removeEventListener('levelchange', read);
      manager?.removeEventListener('chargingchange', read);
    };
  }, []);

  const hasGps = gps !== null;
  const hasBattery = battery !== null;
  useEffect(() => {
    if (!enabled) return;
    const send = () => {
      if (!navigator.onLine) return;
      const { battery: b, gps: g } = latest.current;
      const conn = (navigator as Navigator & { connection?: { type?: string; effectiveType?: string } }).connection;
      void sendHeartbeat({
        batteryPercent: b?.percent,
        charging: b?.charging,
        networkType: conn?.type === 'wifi' ? 'Wi-Fi' : (conn?.effectiveType ?? '').toUpperCase(),
        lat: g?.lat,
        lng: g?.lng,
        gpsAccuracy: g?.accuracy,
      });
    };
    send();
    const timer = window.setInterval(send, 60_000);
    window.addEventListener('online', send);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', send);
    };
  }, [enabled, hasGps, hasBattery]);

  return battery?.percent ?? null;
}
