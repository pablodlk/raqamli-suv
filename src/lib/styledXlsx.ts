import JSZip from 'jszip';
import { localDateIso } from './geo';

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const contentTypes = (parts: string) =>
  `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${parts}</Types>`;
export const rootRel = (target: string) =>
  `${XML}<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="${target}"/></Relationships>`;

/** How a column looks: centred, left, login-like, whole number, number with one decimal. */
const KINDS = ['center', 'text', 'code', 'int', 'dec'] as const;

export interface StyledColumn {
  head: string;
  width: number;
  kind: (typeof KINDS)[number];
}

export interface StyledSheet {
  name: string;
  title: string;
  note: string;
  columns: StyledColumn[];
  rows: (string | number)[][];
  /** Last row in bold. */
  total?: (string | number)[];
}

const letter = (col: number) => String.fromCharCode(65 + col);

function sheetXml(s: StyledSheet): string {
  const cell = (ref: string, style: number, value: string | number) =>
    typeof value === 'number'
      ? `<c r="${ref}" s="${style}"><v>${value}</v></c>`
      : `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(value)}</t></is></c>`;
  const line = (n: number, height: number, cells: (string | number)[], style: (col: number) => number) =>
    `<row r="${n}" ht="${height}" customHeight="1">${cells.map((c, k) => cell(letter(k) + n, style(k), c)).join('')}</row>`;
  const kind = (k: number) => KINDS.indexOf(s.columns[k].kind);
  const body = s.rows.map((r, i) => line(i + 4, 22, r, (k) => 4 + (i % 2) * KINDS.length + kind(k)));
  if (s.total) body.push(line(s.rows.length + 4, 26, s.total, (k) => 4 + 2 * KINDS.length + kind(k)));
  const last = letter(s.columns.length - 1);
  return `${XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${s.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"/>`).join('')}</cols><sheetData>${line(1, 28, [s.title], () => 1)}${line(2, 18, [s.note], () => 2)}${line(3, 34, s.columns.map((c) => c.head), () => 3)}${body.join('')}</sheetData><mergeCells count="2"><mergeCell ref="A1:${last}1"/><mergeCell ref="A2:${last}2"/></mergeCells><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${s.columns.length > 6 ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/></worksheet>`;
}

/** SheetJS writes no colours or borders, so workbooks for people to read are put together here. */
export function styledWorkbook(sheets: StyledSheet[]): JSZip {
  const zip = new JSZip();
  // Excel allows 31 characters and not these signs
  const names = sheets.map((s) => s.name.replace(/[\\/?*[\]:']/g, ' ').slice(0, 31));
  zip.file('[Content_Types].xml', contentTypes(`<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`));
  zip.file('_rels/.rels', rootRel('xl/workbook.xml'));
  zip.file('xl/workbook.xml', `${XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${OFFICE}"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><definedNames>${names.map((n, i) => `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${esc(n)}'!$3:$3</definedName>`).join('')}</definedNames></workbook>`);
  zip.file('xl/_rels/workbook.xml.rels', `${XML}<Relationships xmlns="${RELS}">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${OFFICE}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${OFFICE}/styles" Target="styles.xml"/></Relationships>`);
  const font = (size: number, color: string, bold: boolean, name = 'Calibri') => `<font>${bold ? '<b/>' : ''}<sz val="${size}"/><color rgb="FF${color}"/><name val="${name}"/></font>`;
  const fill = (c: string) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/></patternFill></fill>`;
  const side = (s: string) => `<${s} style="thin"><color rgb="FFCBD5E1"/></${s}>`;
  const xf = (f: number, bg: number, border: number, h: string, format = 49, wrap = false) =>
    `<xf numFmtId="${format}" fontId="${f}" fillId="${bg}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${h}" vertical="center"${wrap ? ' wrapText="1"' : ''}/></xf>`;
  // Rows: plain, light band, total; within each the column kinds in the order of KINDS
  const band = (bg: number, f: number) => xf(f, bg, 1, 'center') + xf(f, bg, 1, 'left') + xf(5, bg, 1, 'center') + xf(f, bg, 1, 'right', 3) + xf(f, bg, 1, 'right', 164);
  zip.file('xl/styles.xml', `${XML}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.0"/></numFmts><fonts count="7">${font(11, '0F172A', false)}${font(16, '0F172A', true)}${font(10, '64748B', false)}${font(12, 'FFFFFF', true)}${font(12, '0F172A', false)}${font(12, '0F172A', true, 'Consolas')}${font(12, '0F172A', true)}</fonts><fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill('0369A1')}${fill('FFFFFF')}${fill('F0F7FC')}${fill('D6EAF5')}</fills><borders count="2"><border/><border>${side('left')}${side('right')}${side('top')}${side('bottom')}</border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="19"><xf/>${xf(1, 0, 0, 'left')}${xf(2, 0, 0, 'left')}${xf(3, 2, 1, 'center', 49, true)}${band(3, 4)}${band(4, 4)}${band(5, 6)}</cellXfs></styleSheet>`);
  sheets.forEach((s, i) => zip.file(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)));
  return zip;
}

export async function downloadOffice(zip: JSZip, name: string, kind: 'xlsx' | 'docx'): Promise<void> {
  const ooxml = 'application/vnd.openxmlformats-officedocument.';
  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    mimeType: ooxml + (kind === 'xlsx' ? 'spreadsheetml.sheet' : 'wordprocessingml.document'),
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}-${localDateIso()}.${kind}`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
