import type { Farmer } from '../types';
import { normalizeFarmerPlots } from './crops';

export interface WeatherDay {
  date: string;
  et0: number;
  rain: number;
  tMax: number;
}

// Crop coefficients by month (FAO-56 style averages). A missing month means no crop in the field.
const KC: { match: RegExp; months: Record<number, number> }[] = [
  { match: /paxta/i, months: { 4: 0.35, 5: 0.5, 6: 0.8, 7: 1.15, 8: 1.15, 9: 0.8 } },
  {
    match: /alla|doy|arpa/i,
    months: { 10: 0.4, 11: 0.5, 12: 0.4, 1: 0.4, 2: 0.6, 3: 0.9, 4: 1.15, 5: 1.1, 6: 0.4 },
  },
  { match: /makka/i, months: { 5: 0.4, 6: 0.6, 7: 1, 8: 1.15, 9: 0.8, 10: 0.4 } },
  { match: /beda/i, months: { 3: 0.7, 4: 0.95, 5: 1, 6: 1, 7: 1, 8: 1, 9: 0.95, 10: 0.7 } },
];
const DEFAULT_KC: Record<number, number> = { 4: 0.6, 5: 0.8, 6: 1, 7: 1.05, 8: 1, 9: 0.8, 10: 0.5 };
const FIELD_EFFICIENCY = 0.65; // furrow irrigation
const EFFECTIVE_RAIN = 0.8;

/** Water to deliver to the field on that day, m³. 1 mm over 1 ha is 10 m³. */
export function dailyNeedM3(farmer: Farmer, day: WeatherDay): number {
  const month = Number(day.date.slice(5, 7));
  return normalizeFarmerPlots(farmer).reduce((sum, plot) => {
    const months = KC.find((k) => k.match.test(plot.cropType))?.months ?? DEFAULT_KC;
    const mm = Math.max(0, day.et0 * (months[month] ?? 0) - day.rain * EFFECTIVE_RAIN);
    return sum + (mm * 10 * plot.areaHa) / FIELD_EFFICIENCY;
  }, 0);
}
