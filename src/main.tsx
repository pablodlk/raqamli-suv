import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { initTheme } from './lib/theme';
import './index.css';

initTheme();

// Register PWA service worker for offline shell & auto-updates
registerSW({
  immediate: true,
  // A page left open never asks for a newer version by itself
  onRegisteredSW(_url, registration) {
    if (registration) setInterval(() => void registration.update().catch(() => undefined), 10 * 60_000);
  },
});

// Detect Maps JavaScript API auth/billing failures and tile quota errors
(window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
};

const origConsoleError = console.error;
console.error = (...args: unknown[]) => {
  origConsoleError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
};

createRoot(document.getElementById('root')!).render(<App />);
