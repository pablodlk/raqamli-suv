import { localDateIso } from './geo';
import * as XLSX from 'xlsx';
import type {
  Farmer,
  IrrigationSchedule,
  WaterAction,
} from '../types';
import { formatCropSplitSummary } from './crops';
import { liveSeasonM3, roundState, type FarmerIrrigation } from './irrigation';

const ACTION_NAME: Record<WaterAction['actionType'], string> = {
  open: 'Ochildi',
  pause: 'To‘xtatildi',
  close: 'Yopildi',
  measure: 'Qayta o‘lchandi',
};

function todayTag(): string {
  return localDateIso();
}

export function exportFullReportXlsx(params: {
  farmers: Farmer[];
  waterActions: WaterAction[];
  schedules: IrrigationSchedule[];
  /** Season summaries by farmer; adds the water of every irrigation to the farmers' sheet. */
  irrigation?: Map<string, FarmerIrrigation>;
  filenamePrefix?: string;
}): void {
  const wb = XLSX.utils.book_new();
  const now = Date.now();
  const most = Math.max(0, ...params.farmers.map((f) => params.irrigation?.get(f.id)?.count ?? 0));
  const rounds = (f: Farmer) => {
    const row = params.irrigation?.get(f.id);
    return Object.fromEntries(
      Array.from({ length: most }, (_, i) => {
        const volume = row ? roundState(row, i + 1).irrigation?.volumeM3 : undefined;
        return [`${i + 1}-suv (m³)`, volume == null ? '' : Math.round(volume)];
      })
    );
  };

  const farmersRows = params.farmers.map((f) => ({
    'Fermer F.I.Sh.': f.name,
    'Xo‘jalik nomi': f.farmName,
    Kontur: f.contourNumber,
    Massiv: f.massif,
    'Maydon (ga)': f.areaHa || '',
    Ekinlar: formatCropSplitSummary(f),
    ...rounds(f),
    'Sarflangan (m³)': Math.round(liveSeasonM3(f, now)),
    'Mavsumiy limit (m³)': Math.round(f.seasonalLimitM3) || '',
    'Qoldiq (m³)': f.seasonalLimitM3 > 0 && Math.max(0, Math.round(f.seasonalLimitM3 - liveSeasonM3(f, now))) || '',
    Holat:
      f.status === 'open'
        ? 'Ochiq'
        : f.status === 'paused'
          ? 'Pauzada'
          : f.status === 'over_limit'
            ? 'Limitdan oshdi'
            : 'Yopilgan',
    'Mas’ul xodim': [f.assignedOperatorName, f.secondOperatorName].filter(Boolean).join(', '),
    Planshet: f.assignedTabletId,
  }));
  const wsFarmers = XLSX.utils.json_to_sheet(farmersRows);
  XLSX.utils.book_append_sheet(wb, wsFarmers, 'Fermerlar');

  if (params.waterActions.length > 0) {
    const actionRows = params.waterActions.map((a) => ({
      Sana: a.createdAt ? a.createdAt.slice(0, 19).replace('T', ' ') : '',
      Fermer: a.farmerName,
      Kontur: a.contourNumber,
      Massiv: a.massif,
      Amal: ACTION_NAME[a.actionType],
      'Oqim (l/s)': a.flowRateLps || '',
      'Hajm (m³)': Number(a.volumeM3.toFixed(1)),
      Sabab: a.reason,
      Xodim: a.operatorName,
      Planshet: a.tabletId,
      GPS: `${a.lat.toFixed(5)}, ${a.lng.toFixed(5)}`,
      'Anti-fraud': a.antiFraudFlag,
    }));
    const wsActions = XLSX.utils.json_to_sheet(actionRows);
    XLSX.utils.book_append_sheet(wb, wsActions, 'Suv harakatlari');
  }

  if (params.schedules.length > 0) {
    const schRows = params.schedules.map((s) => ({
      Sana: s.date,
      Vaqt: `${s.startTime}-${s.endTime}`,
      Fermer: s.farmerName,
      Kontur: s.contourNumber,
      Massiv: s.massif,
      Gidropost: s.hydropostName,
      'Reja (m³)': Math.round(s.plannedM3),
      'Mas’ul': s.operatorName,
      Holat: s.status,
      Izoh: s.notes ?? '',
    }));
    const wsSch = XLSX.utils.json_to_sheet(schRows);
    XLSX.utils.book_append_sheet(wb, wsSch, 'Sug‘orish jadvali');
  }

  const name = `${params.filenamePrefix ?? 'paxtachi-suv-hisobot'}-${todayTag()}.xlsx`;
  XLSX.writeFile(wb, name);
}

export function exportFarmersCsvUtf8(farmers: Farmer[]): void {
  const header = 'Fermer,Xo‘jalik,Kontur,Massiv,Maydon (ga),Ekinlar,Sarf (m3),Limit (m3),Holat\n';
  const body = farmers
    .map((f) => {
      const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      return [
        esc(f.name),
        esc(f.farmName),
        esc(f.contourNumber),
        esc(f.massif),
        f.areaHa,
        esc(formatCropSplitSummary(f)),
        Math.round(f.usedM3),
        Math.round(f.seasonalLimitM3),
        esc(f.status),
      ].join(',');
    })
    .join('\n');
  // UTF-8 BOM guarantees Excel opens Uzbek apostrophes & characters cleanly
  const blob = new Blob(['\uFEFF' + header + body], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `paxtachi-suv-hisobot-${todayTag()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export interface FieldExportRow {
  contourNumber: string;
  farmerName: string;
  farmName: string;
  massif: string;
  areaHa: number;
  crops: string;
  waterCount: number;
  volumeM3: number;
  usedM3: number;
  m3PerHa: number;
  limitM3: number;
  limitPct: number;
  sharePct: number;
  categoryLabel: string;
  lastDateLabel: string;
}

export interface IrrigationExportRow {
  farmerName: string;
  contourNumber: string;
  startLabel: string;
  endLabel: string;
  volumeM3: number | null;
  operatorName: string;
  reason: string;
}

export function exportFieldsReportXlsx(
  rows: FieldExportRow[],
  irrigations: IrrigationExportRow[],
  periodLabel: string
): void {
  const wb = XLSX.utils.book_new();
  const dataRows = rows.map((r) => ({
    Kontur: r.contourNumber,
    Fermer: r.farmerName,
    'Xo‘jalik': r.farmName,
    Massiv: r.massif,
    'Maydon (ga)': r.areaHa,
    Ekinlar: r.crops,
    Davr: periodLabel,
    'Necha marta sug‘orildi': r.waterCount,
    'Davrda olgan suvi (m³)': Math.round(r.volumeM3),
    'Mavsumiy sarf (m³)': Math.round(r.usedM3),
    'm³/ga': Math.round(r.m3PerHa),
    'Mavsumiy limit (m³)': Math.round(r.limitM3),
    'Limit (%)': r.limitPct,
    'Tuman ulushi (%)': r.sharePct,
    Holat: r.categoryLabel,
    'Oxirgi sug‘orish': r.lastDateLabel,
  }));
  const ws = XLSX.utils.json_to_sheet(dataRows);
  XLSX.utils.book_append_sheet(wb, ws, 'Fermerlar');
  if (irrigations.length > 0) {
    const list = XLSX.utils.json_to_sheet(
      irrigations.map((i) => ({
        Fermer: i.farmerName,
        Kontur: i.contourNumber,
        Boshlandi: i.startLabel,
        Tugadi: i.endLabel,
        'Suv (m³)': i.volumeM3 === null ? '' : Math.round(i.volumeM3),
        Xodim: i.operatorName,
        Sabab: i.reason,
      }))
    );
    XLSX.utils.book_append_sheet(wb, list, 'Sug‘orishlar');
  }
  XLSX.writeFile(wb, `paxtachi-sugorish-${todayTag()}.xlsx`);
}

/** One plain sheet from ready rows; the keys become the column titles. */
export function exportRowsXlsx(fileName: string, sheetName: string, rows: Record<string, string | number>[]): void {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), sheetName);
  XLSX.writeFile(wb, `${fileName}-${todayTag()}.xlsx`);
}
