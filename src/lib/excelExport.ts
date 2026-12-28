import { localDateIso } from './geo';
import * as XLSX from 'xlsx';
import type {
  BillingInvoice,
  Farmer,
  IrrigationSchedule,
  WaterAction,
} from '../types';
import { formatCropSplitSummary } from './crops';

function todayTag(): string {
  return localDateIso();
}

export function exportFullReportXlsx(params: {
  farmers: Farmer[];
  invoices: BillingInvoice[];
  waterActions: WaterAction[];
  schedules: IrrigationSchedule[];
  filenamePrefix?: string;
}): void {
  const wb = XLSX.utils.book_new();

  const farmersRows = params.farmers.map((f) => ({
    'Fermer F.I.Sh.': f.name,
    'Xo‘jalik nomi': f.farmName,
    Kontur: f.contourNumber,
    Massiv: f.massif,
    'Maydon (ga)': f.areaHa,
    Ekinlar: formatCropSplitSummary(f),
    'Sarflangan (m³)': Math.round(f.usedM3),
    'Mavsumiy limit (m³)': Math.round(f.seasonalLimitM3),
    'Qoldiq (m³)': Math.max(0, Math.round(f.seasonalLimitM3 - f.usedM3)),
    Holat:
      f.status === 'open'
        ? 'Ochiq'
        : f.status === 'paused'
          ? 'Pauzada'
          : f.status === 'over_limit'
            ? 'Limitdan oshdi'
            : 'Yopilgan',
    'Mas’ul xodim': f.assignedOperatorName,
    Planshet: f.assignedTabletId,
  }));
  const wsFarmers = XLSX.utils.json_to_sheet(farmersRows);
  XLSX.utils.book_append_sheet(wb, wsFarmers, 'Fermerlar');

  const billingRows = params.invoices.map((i) => ({
    'Hujjat №': i.id,
    Fermer: i.farmerName,
    'Xo‘jalik': i.farmName,
    Kontur: i.contourNumber,
    Massiv: i.massif,
    Davr: i.periodLabel,
    'Hajm (m³)': Math.round(i.volumeM3),
    'Limit (m³)': Math.round(i.limitM3),
    'Ortiqcha (m³)': Math.round(i.overLimitM3),
    'Jami summa (so‘m)': Math.round(i.totalAmount),
    'To‘langan (so‘m)': Math.round(i.paidAmount),
    'Qarz (so‘m)': Math.round(i.debtAmount),
    Holat:
      i.status === 'paid'
        ? 'To‘langan'
        : i.status === 'partial'
          ? 'Qisman'
          : 'Qarzdor',
  }));
  const wsBilling = XLSX.utils.json_to_sheet(billingRows);
  XLSX.utils.book_append_sheet(wb, wsBilling, 'Hisob-kitob');

  if (params.waterActions.length > 0) {
    const actionRows = params.waterActions.map((a) => ({
      Sana: a.createdAt ? a.createdAt.slice(0, 19).replace('T', ' ') : '',
      Fermer: a.farmerName,
      Kontur: a.contourNumber,
      Massiv: a.massif,
      Amal:
        a.actionType === 'open'
          ? 'Ochildi'
          : a.actionType === 'pause'
            ? 'To‘xtatildi'
            : 'Yopildi',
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

export function exportBillingXlsx(invoices: BillingInvoice[]): void {
  const wb = XLSX.utils.book_new();
  const rows = invoices.map((i) => ({
    'Hujjat №': i.id,
    Fermer: i.farmerName,
    'Xo‘jalik': i.farmName,
    Kontur: i.contourNumber,
    Massiv: i.massif,
    Davr: i.periodLabel,
    'Hajm (m³)': Math.round(i.volumeM3),
    'Ortiqcha (m³)': Math.round(i.overLimitM3),
    'Jami summa (so‘m)': Math.round(i.totalAmount),
    'To‘langan (so‘m)': Math.round(i.paidAmount),
    'Qarz (so‘m)': Math.round(i.debtAmount),
    Holat:
      i.status === 'paid'
        ? 'To‘langan'
        : i.status === 'partial'
          ? 'Qisman'
          : 'Qarzdor',
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Hisob-kitob');
  XLSX.writeFile(wb, `paxtachi-billing-${todayTag()}.xlsx`);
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
  usedM3: number;
  m3PerHa: number;
  limitM3: number;
  limitPct: number;
  sharePct: number;
  categoryLabel: string;
  lastDateLabel: string;
}

export function exportFieldsReportXlsx(rows: FieldExportRow[]): void {
  const wb = XLSX.utils.book_new();
  const dataRows = rows.map((r) => ({
    Kontur: r.contourNumber,
    Fermer: r.farmerName,
    'Xo‘jalik': r.farmName,
    Massiv: r.massif,
    'Maydon (ga)': r.areaHa,
    Ekinlar: r.crops,
    'Necha marta sug‘orildi': r.waterCount,
    'Sarflangan (m³)': Math.round(r.usedM3),
    'm³/ga': Math.round(r.m3PerHa),
    'Mavsumiy limit (m³)': Math.round(r.limitM3),
    'Limit (%)': r.limitPct,
    'Tuman ulushi (%)': r.sharePct,
    Holat: r.categoryLabel,
    'Oxirgi sug‘orish': r.lastDateLabel,
  }));
  const ws = XLSX.utils.json_to_sheet(dataRows);
  XLSX.utils.book_append_sheet(wb, ws, 'Dalalar hisoboti');
  XLSX.writeFile(wb, `paxtachi-dalalar-${todayTag()}.xlsx`);
}
