import { useEffect, useState } from 'react';

/** Loads a value now and then repeatedly; keeps the last good value when a request fails. */
export function usePolledJson<T>(load: () => Promise<T | null>, everyMs: number, enabled = true): T | null {
  const [value, setValue] = useState<T | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const run = async () => {
      const next = await load();
      if (active && next !== null) setValue(next);
    };
    void run();
    const timer = window.setInterval(() => void run(), everyMs);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [load, everyMs, enabled]);
  return value;
}
