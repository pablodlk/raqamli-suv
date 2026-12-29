import type { KeyboardEvent } from 'react';
import { canalState, mainState, type CanalState } from '../lib/canals';
import { balanceTotals, type PlaceBalance } from '../lib/balance';
import { formatLps } from '../lib/geo';
import { t, tData, type TextKey } from '../lib/i18n';
import type { Tone } from './ui';

export const CANAL_LOOK: Record<CanalState, { label: TextKey; tone: Tone }> = {
  open: { label: 'Suv ochiq', tone: 'sky' },
  paused: { label: 'To‘xtatilgan', tone: 'amber' },
  idle: { label: 'Suv yo‘q', tone: 'slate' },
};

const STEP = 35;
const LEFT = 40;
const TRUNK = 38;
const PIPE = 96;
const HALF = 292;
const AMBER = '#F59E0B';
const FILL: Record<CanalState, string> = { open: 'var(--series-1)', paused: AMBER, idle: 'transparent' };

interface CanalSchemeProps {
  main: PlaceBalance;
  canals: PlaceBalance[];
  /** Canals of other heads are shown faintly while one head is chosen. */
  chiefUid?: string;
  onSelect: (postId: string) => void;
}

/** The main canal as one long line; odd canals leave it upwards, even ones downwards. */
export function CanalScheme({ main, canals, chiefUid = '', onSelect }: CanalSchemeProps) {
  const width = LEFT + Math.ceil(canals.length / 2) * STEP + 40;
  const state = mainState(main.arrived, main.missing);
  const trunk = { idle: 'transparent', ok: 'var(--series-1)', low: AMBER, over: '#F43F5E' }[state];
  const { lost } = balanceTotals(canals);
  const press = (e: KeyboardEvent, id: string) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    onSelect(id);
  };
  const text = [
    t('Bosh kanal'),
    `${t('keldi')} ${formatLps(main.arrived)} ${t('l/s')}`,
    `${t('qoldi')} ${formatLps(main.missing)} ${t('l/s')}`,
  ].join('  ·  ');

  return (
    <div className="overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${HALF * 2}`}
        className="w-full"
        style={{ minWidth: 1000 }}
        role="group"
        aria-label={`${text}. ${t('Topilmadi')}: ${formatLps(lost)} ${t('l/s')}`}
      >
        {canals.map(({ post, state: balance }, i) => {
          const up = i % 2 === 0;
          const x = LEFT + Math.floor(i / 2) * STEP + STEP / 2;
          const look = canalState(post);
          const from = HALF + (up ? -1 : 1) * (TRUNK / 2);
          const to = from + (up ? -PIPE : PIPE);
          const top = Math.min(from, to);
          const label = `${tData(post.name)}${look === 'open' ? ` · ${formatLps(post.flowRateLps)} ${t('l/s')}` : ''}`;
          const textY = to + (up ? -14 : 14);
          return (
            <g
              key={post.id}
              role="button"
              tabIndex={0}
              aria-label={`${label}, ${t(CANAL_LOOK[look].label)}`}
              onClick={() => onSelect(post.id)}
              onKeyDown={(e) => press(e, post.id)}
              className="canal-branch cursor-pointer"
              opacity={chiefUid && post.responsibleUid !== chiefUid ? 0.18 : 1}
            >
              <title>{`${label}, ${t(CANAL_LOOK[look].label)}`}</title>
              <rect x={x - STEP / 2} y={up ? 0 : from} width={STEP} height={HALF - TRUNK / 2} fill="transparent" className="canal-hit" />
              <rect x={x - 7} y={top} width={14} height={PIPE} rx={3} fill={FILL[look]} stroke="#8294AB" strokeOpacity={look === 'idle' ? 0.55 : 0} />
              {look === 'open' && (
                <path d={`M${x} ${from} V${to}`} className="canal-flow" stroke="#fff" strokeOpacity={0.8} strokeWidth={2} />
              )}
              {/* Gate */}
              <rect x={x - 11} y={from + (up ? -20 : 14)} width={22} height={6} rx={2} fill="#8294AB" />
              {(balance === 'missing' || balance === 'over') && (
                <circle cx={x + 10} cy={to + (up ? 4 : -4)} r={5} fill="#F43F5E" stroke="var(--color-surface)" strokeWidth={2} />
              )}
              <text
                transform={`translate(${x + 6} ${textY}) rotate(-90)`}
                textAnchor={up ? 'start' : 'end'}
                fontSize={17}
                fontWeight={look === 'idle' ? 500 : 700}
                fill={look === 'idle' ? '#8294AB' : 'var(--color-ink)'}
              >
                {label}
              </text>
            </g>
          );
        })}
        <g
          role="button"
          tabIndex={0}
          aria-label={text}
          onClick={() => onSelect(main.post.id)}
          onKeyDown={(e) => press(e, main.post.id)}
          className="cursor-pointer"
        >
          <path
            d={`M8 ${HALF - TRUNK / 2} H${width - 30} L${width - 6} ${HALF} L${width - 30} ${HALF + TRUNK / 2} H8 Z`}
            fill={trunk === 'transparent' ? 'var(--color-canvas)' : trunk}
            stroke="#8294AB"
            strokeOpacity={state === 'idle' ? 0.6 : 0}
          />
          {state !== 'idle' && (
            <g className="canal-flow" stroke="#fff" strokeOpacity={0.6} strokeWidth={2}>
              <path d={`M8 ${HALF - 14} H${width - 34}`} />
              <path d={`M8 ${HALF + 14} H${width - 34}`} />
            </g>
          )}
          {[0.26, 0.74].map((at) => (
            <text key={at} x={width * at} y={HALF + 7} textAnchor="middle" fontSize={19} fontWeight={700} fill={state === 'idle' ? 'var(--color-ink)' : '#0B1120'}>
              {text}
            </text>
          ))}
        </g>
      </svg>
    </div>
  );
}
