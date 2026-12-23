// lib/bankFileReader.ts — llegeix al NAVEGADOR l'extracte que el client
// descarrega del banc. El fitxer no surt mai de l'ordinador: només se n'envien
// els moviments ja classificats (lib/bankStatement.ts).
// Formats: CSV, .xlsx, SpreadsheetML 2003 i l'«Excel» que molts bancs donen
// i que en realitat és una taula HTML. L'.xls binari antic no: cal desar-lo
// com a CSV o .xlsx (ho diu el missatge d'error).
import { parseXlsxFiles, readSpreadsheetMl, XLSX_PARTS, decodeXml, type Sheet } from './sheetXml';
import { parseCsv } from './bankStatement';

const MAX_BYTES = 5 * 1024 * 1024;

/** Descomprimeix les entrades d'un ZIP que calen (DecompressionStream del navegador). */
async function unzipBrowser(buf: Uint8Array, want: (n: string) => boolean): Promise<Map<string, string>> {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66_000); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('El fitxer no és un Excel vàlid');
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const out = new Map<string, string>();
  const td = new TextDecoder('utf-8');
  for (let k = 0; k < count; k++) {
    if (view.getUint32(p, true) !== 0x02014b50) break;
    const method = view.getUint16(p + 10, true);
    const csize  = view.getUint32(p + 20, true);
    const nlen   = view.getUint16(p + 28, true);
    const elen   = view.getUint16(p + 30, true);
    const clen   = view.getUint16(p + 32, true);
    const local  = view.getUint32(p + 42, true);
    const name   = td.decode(buf.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + elen + clen;
    if (!want(name)) continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = buf.slice(start, start + csize);
    if (method === 0) { out.set(name, td.decode(data)); continue; }
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    out.set(name, td.decode(await new Response(stream).arrayBuffer()));
  }
  return out;
}

/** Taules d'un HTML (el «.xls» que exporten alguns bancs). */
export function readHtmlTables(html: string): Sheet[] {
  const sheets: Sheet[] = [];
  for (const t of html.matchAll(/<table\b[\s\S]*?<\/table>/gi)) {
    const rows: string[][] = [];
    for (const tr of t[0].matchAll(/<tr\b[\s\S]*?<\/tr>/gi)) {
      const cells = [...tr[0].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)]
        .map(c => decodeXml(c[1].replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')).replace(/&nbsp;/g, ' ').trim());
      if (cells.some(Boolean)) rows.push(cells);
    }
    if (rows.length) sheets.push({ name: `Taula ${sheets.length + 1}`, rows });
  }
  return sheets;
}

/** Text d'un fitxer: UTF-8 si és vàlid; si no, Windows-1252 (molts CSV de bancs espanyols). */
function decodeText(buf: Uint8Array): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch { return new TextDecoder('windows-1252').decode(buf); }
}

/** Files de text de la fulla de l'extracte (la que té més files). */
export async function readBankFile(file: File): Promise<string[][]> {
  if (file.size > MAX_BYTES) throw new Error('El fitxer és massa gran (màxim 5 MB).');
  const buf = new Uint8Array(await file.arrayBuffer());
  let sheets: Sheet[];
  if (buf[0] === 0x50 && buf[1] === 0x4b) {
    sheets = parseXlsxFiles(await unzipBrowser(buf, XLSX_PARTS));
  } else if (buf[0] === 0xd0 && buf[1] === 0xcf) {
    throw new Error('Aquest Excel és del format antic (.xls). Obre\'l i desa\'l com a CSV o com a .xlsx, o descarrega l\'extracte en CSV des del banc.');
  } else if (buf[0] === 0x25 && buf[1] === 0x50) {
    throw new Error('Això és un PDF. Des del web del banc, descarrega els moviments en Excel o CSV.');
  } else {
    const text = decodeText(buf);
    if (/<(?:\w+:)?Workbook\b/.test(text)) sheets = readSpreadsheetMl(text);
    else if (/<table\b/i.test(text)) sheets = readHtmlTables(text);
    else sheets = [{ name: file.name, rows: parseCsv(text) }];
  }
  const best = sheets.sort((a, b) => b.rows.length - a.rows.length)[0];
  if (!best?.rows.length) throw new Error('El fitxer és buit.');
  return best.rows;
}
