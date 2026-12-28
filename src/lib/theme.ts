import { useCallback, useEffect, useState } from 'react';

export type AppTheme = 'dark' | 'light';

const STORAGE_KEY = 'oqava_theme_mode';
const EVENT_NAME = 'oqava_theme_changed';

export function readStoredTheme(): AppTheme {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function applyThemeToDom(theme: AppTheme): void {
  const root = document.documentElement;
  if (theme === 'light') {
    root.classList.add('light-theme');
    root.classList.remove('dark');
    root.style.colorScheme = 'light';
  } else {
    root.classList.remove('light-theme');
    root.classList.add('dark');
    root.style.colorScheme = 'dark';
  }
}

export function useTheme(): {
  theme: AppTheme;
  toggleTheme: () => void;
  setTheme: (next: AppTheme) => void;
} {
  const [theme, setThemeState] = useState<AppTheme>(() => readStoredTheme());

  useEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  useEffect(() => {
    const onSync = () => setThemeState(readStoredTheme());
    window.addEventListener(EVENT_NAME, onSync);
    window.addEventListener('storage', onSync);
    return () => {
      window.removeEventListener(EVENT_NAME, onSync);
      window.removeEventListener('storage', onSync);
    };
  }, []);

  const setTheme = useCallback((next: AppTheme) => {
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage quota errors
    }
    applyThemeToDom(next);
    setThemeState(next);
    window.dispatchEvent(new Event(EVENT_NAME));
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(readStoredTheme() === 'light' ? 'dark' : 'light');
  }, [setTheme]);

  return { theme, toggleTheme, setTheme };
}
