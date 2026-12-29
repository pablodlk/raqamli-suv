import { useSyncExternalStore } from 'react';
import { RU } from './ru';

/** Uzbek in Latin and Cyrillic script, and Russian. */
export type Lang = 'uz' | 'uz-Cyrl' | 'ru';

/**
 * The Latin Uzbek text is itself the key. Cyrillic is derived from it letter by letter;
 * Russian comes from ru.ts, so a text without a Russian version does not compile.
 */
export type TextKey = keyof typeof RU;

export const LANGUAGES: { id: Lang; label: string; short: string }[] = [
  { id: 'uz', label: 'O‘zbekcha', short: 'O‘z' },
  { id: 'uz-Cyrl', label: 'Ўзбекча', short: 'Ўз' },
  { id: 'ru', label: 'Русский', short: 'Ru' },
];

const STORAGE_KEY = 'oqava_lang';
const listeners = new Set<() => void>();

function readStored(): Lang {
  try {
    return LANGUAGES.find((l) => l.id === localStorage.getItem(STORAGE_KEY))?.id ?? 'uz';
  } catch {
    return 'uz';
  }
}

let current: Lang = readStored();
document.documentElement.lang = current;

export function setLang(lang: Lang): void {
  current = lang;
  document.documentElement.lang = lang;
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Without storage the choice lasts until the page is closed
  }
  for (const listener of listeners) listener();
}

/** Re-renders the component when the language changes. Put it in the deps of a useMemo that calls t(). */
export function useLang(): Lang {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current
  );
}

const LETTERS: Record<string, string> = {
  a: 'а', b: 'б', d: 'д', e: 'е', f: 'ф', g: 'г', h: 'ҳ', i: 'и', j: 'ж', k: 'к', l: 'л', m: 'м',
  n: 'н', o: 'о', p: 'п', q: 'қ', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', x: 'х', y: 'й', z: 'з', c: 'с',
  sh: 'ш', ch: 'ч', ya: 'я', yo: 'ё', yu: 'ю', ye: 'е', 'o‘': 'ў', 'g‘': 'ғ', '’': 'ъ',
};
// Placeholders and names that are written in Latin in every language
const KEEP = /(\{\w+\}|TELEGRAM_BOT_TOKEN|Group\/Chat ID|\b(?:GPS|PDF|ZIP|CSV|Excel|Google|Telegram|QR|ID|OSM|live)\b)/;

export function toCyrillic(text: string): string {
  return text
    .split(KEEP)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part
            .replace(/([og])['`ʻʼ]/gi, '$1‘')
            .replace(/'/g, '’')
            .replace(/(?<![\p{L}‘’])e/gu, 'э')
            .replace(/(?<![\p{L}‘’])E/gu, 'Э')
            // "yo‘" is й + ў, not ё
            .replace(/y(?=o‘)/gi, (y) => (y === 'y' ? 'й' : 'Й'))
            .replace(/o‘|g‘|sh|ch|y[aoue]|[a-z]|’/gi, (m) => {
              const out = LETTERS[m.toLowerCase()] ?? m;
              return m[0] === m[0].toLowerCase() ? out : out.toUpperCase();
            })
    )
    .join('');
}

const cyrillicCache = new Map<string, string>();

function inCurrentLang(text: string): string {
  if (current === 'uz') return text;
  if (current === 'ru') return (RU as Record<string, string>)[text] ?? text;
  let out = cyrillicCache.get(text);
  if (out === undefined) {
    out = toCyrillic(text);
    if (cyrillicCache.size > 5000) cyrillicCache.clear();
    cyrillicCache.set(text, out);
  }
  return out;
}

/** Interface text; `{name}` parts are filled in from `values`. */
export function t(key: TextKey, values?: Record<string, string | number>): string {
  const text = inCurrentLang(key);
  return values ? text.replace(/\{(\w+)\}/g, (all, name: string) => String(values[name] ?? all)) : text;
}

/** Names of people and farms: Russian text needs them in Cyrillic too, without the Uzbek letters. */
export function tName(name: string): string {
  if (current === 'uz') return name;
  if (current !== 'ru') return inCurrentLang(name);
  const known = (RU as Record<string, string>)[name];
  const plain: Record<string, string> = { ў: 'у', қ: 'к', ғ: 'г', ҳ: 'х', Ў: 'У', Қ: 'К', Ғ: 'Г', Ҳ: 'Х' };
  return known ?? toCyrillic(name).replace(/[ўқғҳ]/gi, (c) => plain[c]);
}

/** Text that came from the data (crop, district, reason): translated as far as it is known. */
export function tData(text: string): string {
  return text
    .split(' · ')
    .map((part) => {
      const [, before, after] = /^Qayta o‘lchandi: ([\d.]+) → ([\d.]+) l\/s$/.exec(part) ?? [];
      if (after) return `${t('Qayta o‘lchandi')}: ${before} → ${after} ${t('l/s')}`;
      const opened = /^Kanalga ([\d.\s]+) l\/s suv ochildi$/.exec(part)?.[1];
      if (opened) return t('Kanalga {lps} l/s suv ochildi', { lps: opened });
      const canal = /^(\d+)-kanal$/.exec(part)?.[1];
      if (canal) return t('{n}-kanal', { n: canal });
      // The tablet writes the crop into the reason: "Ekin: Paxta", "Paxta (5 ga)"
      const [, prefix = '', name, area] = /^(Ekin: )?(.+?)(?: \(([\d.]+) ga\))?$/s.exec(part) ?? [, '', part];
      const label = prefix ? `${t('Ekin')}: ` : '';
      return `${label}${inCurrentLang(name)}${area ? ` (${area} ${t('ga')})` : ''}`;
    })
    .join(' · ');
}
