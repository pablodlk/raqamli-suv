import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { t } from '../lib/i18n';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="h-9 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 whitespace-nowrap shadow-sm transition-colors"
        title="Ilovani planshet ekraniga o‘rnatish"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">{t('O‘rnatish')}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="h-9 px-3 rounded-lg bg-surface hover:bg-elevated border border-emerald-500/50 text-emerald-300 font-semibold text-xs inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          title="iPad / iPhone ekraniga qo‘shish"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">{t('O‘rnatish')}</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-surface border border-line p-5 space-y-4 shadow-2xl">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold text-white">
                  iPad / iPhone ga o‘rnatish
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white"
                  aria-label="Yopish"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="text-sm text-slate-300 space-y-2.5">
                <p className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-sky-500/20 text-sky-300 font-bold text-xs inline-flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span>
                    Safari pastki/yuqori panelidagi{' '}
                    <strong className="text-white inline-flex items-center gap-1">
                      Ulashish <Share className="w-3.5 h-3.5 inline" />
                    </strong>{' '}
                    tugmasini bosing.
                  </span>
                </p>
                <p className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-sky-500/20 text-sky-300 font-bold text-xs inline-flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span>
                    Ro‘yxatdan <strong className="text-white">«Bosh ekranga qo‘shish»</strong> bandini tanlang.
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full h-11 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm"
              >
                Tushundim
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
