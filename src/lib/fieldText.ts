import { formatM3 } from './geo';
import { t, tName } from './i18n';
import type { Farmer, UserProfile } from '../types';

/** Hectares, or a dash while the area is not known. */
export const haText = (ha: number, unit: string = t('ga')): string => `${ha > 0 ? ha : '—'} ${unit}`;

export const limitText = (m3: number, unit: string = t('m³')): string => (m3 > 0 ? `${formatM3(m3)} ${unit}` : '—');

/** Area and limit are both needed to count the water of a field properly. */
export const isIncomplete = (f: Farmer): boolean => !(f.areaHa > 0) || !(f.seasonalLimitM3 > 0);

/** The farm's own name, when it says more than the farmer's. */
export const farmNameOf = (f: { name?: string; farmerName?: string; farmName: string }): string =>
  f.farmName === (f.name ?? f.farmerName) ? '' : `${tName(f.farmName)} · `;

/** The worker of a field; some fields have two. */
export const staffOf = (f: Farmer): string =>
  [f.assignedOperatorName, f.secondOperatorName].filter(Boolean).map((n) => tName(n!)).join(', ') || '—';

export const worksOn = (f: Farmer, op: Pick<UserProfile, 'uid' | 'tabletId'>): boolean =>
  f.assignedOperatorUid === op.uid ||
  f.secondOperatorUid === op.uid ||
  // Workers without a tablet all have an empty number
  (!f.assignedOperatorUid && Boolean(op.tabletId) && f.assignedTabletId === op.tabletId);

export const tabletTag = (tabletId: string): string => (tabletId ? ` (#${tabletId})` : '');
