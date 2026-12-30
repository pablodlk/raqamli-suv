import JSZip from 'jszip';
import { formatUzTimestamp } from './geo';
import { t, tName } from './i18n';
import { contentTypes, downloadOffice, esc, rootRel, styledWorkbook, XML } from './styledXlsx';
import type { AccountCredential } from './serverSync';

const title = () => `${t('Paxtachi tumani')}: ${t('xodimlarning login va parollari')}`;
const note = () => `${formatUzTimestamp()} · ${t('Maxfiy hujjat: begonalarga bermang')}`;
const heads = () => ['№', t('Xodim'), t('Telefon'), t('Xodim logini'), t('Xodim paroli'), t('Planshet raqami')];
const table = (rows: AccountCredential[]) =>
  rows.map((r, i) => [String(i + 1), tName(r.displayName), r.phone, r.login, r.password ?? t('yangilash kerak'), r.tabletId]);

/** Heads of canals on their own, then everybody else. */
const groups = (rows: AccountCredential[], chiefs: Set<string>) =>
  [
    { name: t('Kanal boshliqlari'), rows: rows.filter((r) => chiefs.has(r.id)) },
    { name: t('Xodimlar'), rows: rows.filter((r) => !chiefs.has(r.id)) },
  ].filter((g) => g.rows.length > 0);
type Group = ReturnType<typeof groups>[number];

const excel = (list: Group[]): JSZip =>
  styledWorkbook(
    list.map(({ name, rows }) => ({
      name,
      title: `${title()} · ${name}`,
      note: note(),
      columns: heads().map((head, i) => ({ head, width: [6, 30, 16, 24, 18, 18][i], kind: (['center', 'text', 'center', 'code', 'code', 'center'] as const)[i] })),
      rows: table(rows),
    }))
  );

function word(list: Group[]): JSZip {
  const zip = new JSZip();
  const widths = [600, 3000, 1650, 2100, 1500, 1600];
  const run = (text: string, size: number, color: string, bold = false, font = 'Calibri') =>
    `<w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>${bold ? '<w:b/>' : ''}<w:color w:val="${color}"/><w:sz w:val="${size}"/></w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
  const cell = (k: number, fill: string, content: string) =>
    `<w:tc><w:tcPr><w:tcW w:w="${widths[k]}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/><w:vAlign w:val="center"/></w:tcPr><w:p><w:pPr><w:spacing w:before="50" w:after="50"/><w:jc w:val="${k === 1 ? 'left' : 'center'}"/></w:pPr>${content}</w:p></w:tc>`;
  const row = (props: string, cells: string) => `<w:tr><w:trPr><w:cantSplit/>${props}</w:trPr>${cells}</w:tr>`;
  const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>`).join('');
  zip.file('[Content_Types].xml', contentTypes('<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'));
  zip.file('_rels/.rels', rootRel('word/document.xml'));
  zip.file('word/document.xml', `${XML}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:spacing w:after="40"/></w:pPr>${run(title(), 32, '0F172A', true)}</w:p><w:p><w:pPr><w:spacing w:after="160"/></w:pPr>${run(note(), 19, '64748B')}</w:p>${list.map(({ name, rows }) => `<w:p><w:pPr><w:keepNext/><w:spacing w:before="160" w:after="80"/></w:pPr>${run(name, 26, '0369A1', true)}</w:p><w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, b) => a + b)}" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${row('<w:tblHeader/>', heads().map((h, k) => cell(k, '0369A1', run(h, 21, 'FFFFFF', true))).join(''))}${table(rows)
    .map((r, i) => row('', r.map((c, k) => cell(k, i % 2 ? 'F0F7FC' : 'FFFFFF', k === 3 || k === 4 ? run(c, 22, '0F172A', true, 'Consolas') : run(c, 22, '0F172A'))).join('')))
    .join('')}</w:tbl>`).join('')}<w:p/><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720" w:header="400" w:footer="400" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  return zip;
}

export const downloadCredentials = (kind: 'excel' | 'word', rows: AccountCredential[], chiefs: Set<string>): Promise<void> =>
  downloadOffice(kind === 'excel' ? excel(groups(rows, chiefs)) : word(groups(rows, chiefs)), 'xodimlar-login-parol', kind === 'excel' ? 'xlsx' : 'docx');
