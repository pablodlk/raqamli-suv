import { useState } from 'react';
import { formatM3 } from '../lib/geo';
import { t } from '../lib/i18n';

/** The surface of a canal moves faster than the water below it; the usual correction. */
const SURFACE_FACTOR = 0.85;
const FLOAT_DISTANCE_M = 10;
export const MAX_FLOW_LPS = 5000;

export function parseFlow(value: string): number | null {
  const flow = Number(value.replace(',', '.'));
  return flow > 0 && flow <= MAX_FLOW_LPS ? Math.round(flow * 10) / 10 : null;
}

interface FlowInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Flow of the previous opening, offered but never assumed. */
  previous: number | null;
  presets?: number[];
  id?: string;
  label?: string;
}

/** Measured water flow, with a float-method calculator for canals without a meter. */
export function FlowInput({
  value,
  onChange,
  previous,
  presets = [20, 30, 40],
  id = 'flow-lps',
  label = t('Suv oqimi (l/s)'),
}: FlowInputProps) {
  const [calcOpen, setCalcOpen] = useState(false);
  const [canal, setCanal] = useState({ width: '', depth: '', seconds: '' });
  const flow = parseFlow(value);
  const num = (v: string) => Number(v.replace(',', '.')) || 0;
  const seconds = num(canal.seconds);
  const estimated =
    seconds > 0
      ? Math.round(num(canal.width) * num(canal.depth) * (FLOAT_DISTANCE_M / seconds) * SURFACE_FACTOR * 1000)
      : 0;
  const field =
    'w-full h-12 px-4 rounded-xl bg-canvas border-2 border-slate-700 text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400';

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 text-base">
        <label htmlFor={id} className="font-bold text-white">
          {label}
        </label>
        {flow !== null && (
          <span className="font-mono text-sky-300 font-semibold text-sm">{t('soatiga {n} m³', { n: formatM3(flow * 3.6) })}</span>
        )}
      </div>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t('O‘lchangan oqimni kiriting')}
        className={field}
      />
      <div className="flex flex-wrap gap-2">
        {presets.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={flow === p}
            onClick={() => onChange(String(p))}
            className={`min-h-10 px-4 rounded-xl border-2 text-sm font-semibold ${
              flow === p ? 'bg-sky-400 text-slate-950 border-white' : 'bg-canvas border-slate-700 text-slate-100'
            }`}
          >
            {p} {t('l/s')}
          </button>
        ))}
        {previous !== null && (
          <button
            type="button"
            onClick={() => onChange(String(previous))}
            className="min-h-10 px-3 rounded-xl bg-canvas border-2 border-slate-700 text-sm font-semibold text-slate-100"
          >
            {t('Oldingi oqim')}: {previous} {t('l/s')}
          </button>
        )}
        <button
          type="button"
          aria-expanded={calcOpen}
          onClick={() => setCalcOpen((v) => !v)}
          className="min-h-10 px-3 rounded-xl bg-canvas border-2 border-slate-700 text-sm font-semibold text-sky-300"
        >
          {t('O‘lchagich yo‘qmi? Hisoblash')}
        </button>
      </div>
      {calcOpen && (
        <div className="p-3.5 rounded-xl bg-canvas border-2 border-slate-700 space-y-3">
          <p className="text-sm text-slate-300">
            {t('Ariqning tekis joyida {n} metr belgilang. Suvga cho‘p tashlab, necha soniyada oqib o‘tishini o‘lchang.', { n: FLOAT_DISTANCE_M })}
          </p>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['width', 'Eni (m)'],
                ['depth', 'Chuqurligi (m)'],
                ['seconds', 'Vaqt (soniya)'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="space-y-1 text-xs text-slate-300">
                <span>{t(label)}</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={canal[key]}
                  onChange={(e) => setCanal({ ...canal, [key]: e.target.value })}
                  className={field}
                />
              </label>
            ))}
          </div>
          <button
            type="button"
            disabled={estimated < 1 || estimated > MAX_FLOW_LPS}
            onClick={() => {
              onChange(String(estimated));
              setCalcOpen(false);
            }}
            className="w-full h-11 rounded-xl bg-sky-400 disabled:opacity-40 text-slate-950 font-semibold text-sm"
          >
            {estimated > 0 ? t('{n} l/s ni qo‘yish', { n: estimated }) : t('Uchala qiymatni kiriting')}
          </button>
        </div>
      )}
    </div>
  );
}
