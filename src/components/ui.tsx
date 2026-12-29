import type { ReactNode } from 'react';
import { X, type LucideIcon } from 'lucide-react';
import { t, tName } from '../lib/i18n';

export const BTN_PRIMARY =
  'h-9 px-3.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap';
export const BTN =
  'h-9 px-3 rounded-lg bg-canvas border border-line hover:border-sky-500/50 disabled:opacity-60 text-slate-200 font-medium text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap';
export const SELECT =
  'h-9 px-2.5 rounded-lg bg-canvas border border-line text-xs text-slate-200 focus:outline-none focus:border-sky-500';
export const FIELD =
  'w-full h-10 px-3 rounded-lg bg-canvas border border-line text-sm text-slate-100 focus:outline-none focus:border-sky-500';
export const CARD = 'bg-surface border border-line rounded-xl';
export const TH = 'py-2.5 px-4 font-medium whitespace-nowrap';

export type Tone = 'sky' | 'emerald' | 'amber' | 'rose' | 'slate';

const TONES: Record<Tone, { badge: string; icon: string }> = {
  sky: { badge: 'bg-sky-500/10 border-sky-500/40 text-sky-400', icon: 'bg-sky-500/15 text-sky-400' },
  emerald: {
    badge: 'bg-emerald-500/10 border-emerald-500/40 text-emerald-400',
    icon: 'bg-emerald-500/15 text-emerald-400',
  },
  amber: { badge: 'bg-amber-500/10 border-amber-500/40 text-amber-400', icon: 'bg-amber-500/15 text-amber-400' },
  rose: { badge: 'bg-rose-500/10 border-rose-500/40 text-rose-400', icon: 'bg-rose-500/15 text-rose-400' },
  slate: { badge: 'bg-canvas border-line text-slate-400', icon: 'bg-canvas text-slate-400' },
};

export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-xs font-semibold whitespace-nowrap ${TONES[tone].badge}`}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current shrink-0" />
      {children}
    </span>
  );
}

export function SectionHead({ title, note, children }: { title: string; note: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-xl font-bold text-slate-50">{title}</h2>
        <p className="text-sm text-slate-400">{note}</p>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export interface StatCardProps {
  title: string;
  value: string;
  unit?: string;
  note: string;
  icon: LucideIcon;
  tone: Tone;
  onClick?: () => void;
  children?: ReactNode;
}

export function StatCard({ title, value, unit, note, icon: Icon, tone, onClick, children }: StatCardProps) {
  const cls = 'min-w-0 text-left bg-surface border border-line rounded-xl p-4 flex flex-col';
  const body = (
    <>
      <span className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-slate-400">{title}</span>
        <span className={`w-9 h-9 rounded-lg inline-flex items-center justify-center shrink-0 ${TONES[tone].icon}`}>
          <Icon className="w-5 h-5" />
        </span>
      </span>
      <span className="text-2xl sm:text-3xl font-bold tabular-nums text-slate-50 whitespace-nowrap">
        {value} {unit && <span className="text-base font-semibold text-slate-300">{unit}</span>}
      </span>
      <span className="mt-1 text-xs text-slate-400">{note}</span>
      {children && (
        <div className="w-full mt-auto pt-3">
          <div className="pt-3 border-t border-line">{children}</div>
        </div>
      )}
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className={`${cls} hover:border-sky-500/50 transition-colors`}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** Rows of a filter: one is always chosen. */
export function Segments<T extends string>({
  items,
  value,
  onChange,
}: {
  items: { id: T; label: string; count?: number }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="inline-flex flex-wrap rounded-lg border border-line bg-canvas p-0.5">
      {items.map((x) => (
        <button
          key={x.id}
          type="button"
          aria-pressed={value === x.id}
          onClick={() => onChange(x.id)}
          className={`h-8 px-3 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
            value === x.id ? 'bg-sky-500 text-slate-950 font-semibold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          {x.label}
          {x.count !== undefined && <span className="tabular-nums"> ({x.count})</span>}
        </button>
      ))}
    </div>
  );
}

export function Meter({ pct, tone }: { pct: number; tone: Tone }) {
  const fill = { sky: 'bg-sky-500', emerald: 'bg-emerald-500', amber: 'bg-amber-500', rose: 'bg-rose-500', slate: 'bg-slate-500' };
  return (
    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
      <div className={`h-full rounded-full ${fill[tone]}`} style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
    </div>
  );
}

export function Avatar({ name }: { name: string }) {
  return (
    <span className="w-10 h-10 rounded-full bg-sky-500/15 border border-sky-500/30 text-sky-300 text-sm font-bold inline-flex items-center justify-center shrink-0">
      {tName(name)
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase())
        .join('')}
    </span>
  );
}

export function Notice({ text, onClose, ok = true }: { text: string; onClose: () => void; ok?: boolean }) {
  return (
    <div
      role="status"
      className={`px-3.5 py-2.5 rounded-lg border text-sm flex items-center justify-between gap-2 ${
        ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400' : 'bg-amber-500/10 border-amber-500/30 text-amber-400'
      }`}
    >
      <span>{text}</span>
      <button type="button" onClick={onClose} aria-label={t('Yopish')}>
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

export function Modal({
  title,
  note,
  onClose,
  wide,
  children,
}: {
  title: string;
  note?: string;
  onClose: () => void;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`w-full ${wide ? 'max-w-2xl' : 'max-w-md'} max-h-full overflow-y-auto bg-surface border border-line rounded-xl p-5 space-y-4`}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-100">{title}</h3>
            {note && <p className="text-xs text-slate-400">{note}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label={t('Yopish')} className="p-1 text-slate-400 hover:text-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Page buttons under a long table; nothing while everything fits on one page. */
export function Pager({ page, size, total, onPage }: { page: number; size: number; total: number; onPage: (page: number) => void }) {
  const pages = Math.ceil(total / size);
  if (pages <= 1) return null;
  const near = Array.from({ length: pages }, (_, i) => i).filter((i) => i === 0 || i === pages - 1 || Math.abs(i - page) <= 2);
  return (
    <div className="px-4 py-3 border-t border-line flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
      <span className="tabular-nums">
        {t('{from}–{to}, jami {n} ta', { from: page * size + 1, to: Math.min(total, (page + 1) * size), n: total })}
      </span>
      <span className="flex items-center gap-1">
        {near.map((i, k) => (
          <span key={i} className="flex items-center gap-1">
            {k > 0 && i - near[k - 1] > 1 && <span>…</span>}
            <button
              type="button"
              aria-current={i === page ? 'page' : undefined}
              onClick={() => onPage(i)}
              className={`h-8 min-w-8 px-2 rounded-md tabular-nums ${i === page ? 'bg-sky-500 text-slate-950 font-semibold' : 'border border-line text-slate-300'}`}
            >
              {i + 1}
            </button>
          </span>
        ))}
      </span>
    </div>
  );
}
