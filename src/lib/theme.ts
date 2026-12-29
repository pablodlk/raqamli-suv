import { useSyncExternalStore } from 'react';

/** What the user chose; "auto" follows the device. */
export type ThemeMode = 'dark' | 'light' | 'auto';
export type AppTheme = 'dark' | 'light';

const STORAGE_KEY = 'oqava_theme_mode';
const EVENT_NAME = 'oqava_theme_changed';
const NEXT_MODE: Record<ThemeMode, ThemeMode> = { dark: 'light', light: 'auto', auto: 'dark' };
const deviceIsLight = window.matchMedia('(prefers-color-scheme: light)');

export function readThemeMode(): ThemeMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw === 'light' || raw === 'auto' ? raw : 'dark';
  } catch {
    return 'dark';
  }
}

function applyTheme(): void {
  const mode = readThemeMode();
  const theme: AppTheme = mode === 'auto' ? (deviceIsLight.matches ? 'light' : 'dark') : mode;
  const root = document.documentElement;
  root.classList.toggle('light-theme', theme === 'light');
  root.classList.toggle('dark', theme === 'dark');
  root.style.colorScheme = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'light' ? '#FFFFFF' : '#152134');
}

/** Call once before the first render, so the page never flashes in the wrong colours. */
export function initTheme(): void {
  applyTheme();
  deviceIsLight.addEventListener('change', applyTheme);
  window.addEventListener('storage', applyTheme);
}

function subscribe(listener: () => void): () => void {
  window.addEventListener(EVENT_NAME, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(EVENT_NAME, listener);
    window.removeEventListener('storage', listener);
  };
}

export function useThemeMode(): { mode: ThemeMode; cycleMode: () => void } {
  const mode = useSyncExternalStore(subscribe, readThemeMode);
  const cycleMode = () => {
    try {
      localStorage.setItem(STORAGE_KEY, NEXT_MODE[readThemeMode()]);
    } catch {
      // Without storage the choice cannot be kept
    }
    applyTheme();
    window.dispatchEvent(new Event(EVENT_NAME));
  };
  return { mode, cycleMode };
}
