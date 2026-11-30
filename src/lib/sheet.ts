import { unzipSync, strFromU8 } from 'fflate';

/** A parsed sheet: first row is the header. Everything is a string; numbers keep their raw form. */
export type Grid = string[][];

const MAX_BYTES = 8 * 1024 * 1024;

/** RFC 4180 CSV with delimiter sniffing (comma, semicolon or tab), BOM and CRLF handling. */
export function parseCsv(text: string): Grid {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.slice(0, src.indexOf('\n') === -1 ? undefined : src.indexOf('\n'));
  const delim = [',', ';', '\t'].map((d) => [d, firstLine.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: Grid = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return trim(rows);
}

function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** First worksheet of an .xlsx workbook, read with the browser's XML parser (no macros, formulas use cached values). */
export function parseXlsx(buf: ArrayBuffer): Grid {
  const files = unzipSync(new Uint8Array(buf), { filter: (f) => f.name.startsWith('xl/') && f.name.endsWith('.xml') || f.name.endsWith('.rels') });
  const xml = (name: string) => (files[name] ? new DOMParser().parseFromString(strFromU8(files[name]), 'application/xml') : null);
  const wb = xml('xl/workbook.xml');
  if (!wb) throw new Error('This does not look like an Excel (.xlsx) workbook');
  const firstSheet = wb.getElementsByTagName('sheet')[0];
  const rid = firstSheet?.getAttribute('r:id');
  let target = 'worksheets/sheet1.xml';
  const rels = xml('xl/_rels/workbook.xml.rels');
  if (rels && rid) {
    for (const r of Array.from(rels.getElementsByTagName('Relationship'))) if (r.getAttribute('Id') === rid) target = r.getAttribute('Target') ?? target;
  }
  const sheet = xml(`xl/${target.replace(/^\/?xl\//, '').replace(/^\//, '')}`);
  if (!sheet) throw new Error('The workbook has no readable first sheet');
  const shared: string[] = [];
  const ss = xml('xl/sharedStrings.xml');
  if (ss) for (const si of Array.from(ss.getElementsByTagName('si'))) shared.push(Array.from(si.getElementsByTagName('t')).map((t) => t.textContent ?? '').join(''));

  const rows: Grid = [];
  for (const r of Array.from(sheet.getElementsByTagName('row'))) {
    const out: string[] = [];
    for (const c of Array.from(r.getElementsByTagName('c'))) {
      const idx = colIndex(c.getAttribute('r') ?? '');
      const type = c.getAttribute('t');
      const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
      let val = v;
      if (type === 's') val = shared[Number(v)] ?? '';
      else if (type === 'inlineStr') val = Array.from(c.getElementsByTagName('t')).map((t) => t.textContent ?? '').join('');
      else if (type === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
      if (idx >= 0) out[idx] = val;
    }
    const rowNo = Number(r.getAttribute('r'));
    if (rowNo > 0) rows[rowNo - 1] = Array.from(out, (x) => x ?? '');
  }
  return trim(Array.from(rows, (x) => x ?? []));
}

function trim(rows: Grid): Grid {
  const kept = rows.filter((r) => r.some((c) => c.trim() !== ''));
  const width = Math.max(0, ...kept.map((r) => r.length));
  return kept.map((r) => Array.from({ length: width }, (_, i) => (r[i] ?? '').trim()));
}

export async function readSheetFile(file: File): Promise<Grid> {
  if (file.size > MAX_BYTES) throw new Error('File is larger than 8 MB: split it into smaller files');
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx')) return parseXlsx(await file.arrayBuffer());
  if (name.endsWith('.xls')) throw new Error('Old .xls files are not supported: save the file as .xlsx or .csv');
  return parseCsv(await file.text());
}

/** CSV text for a header + rows, quoted where needed. */
export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return '﻿' + rows.map((r) => r.map((v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',')).join('\r\n');
}
