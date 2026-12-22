// lib/xlsxLite.ts — lector mínim de fulls de càlcul per a les descàrregues de
// preus de les gestores. Llegeix .xlsx (ZIP + XML, amb o sense prefixos
// d'espai de noms) i SpreadsheetML 2003 (XML), i en treu les files com a text.
// No calcula fórmules ni formats: les dates queden com a número de sèrie
// d'Excel o com a text, i les interpreta lib/navFeeds.ts.
// L'XML s'interpreta a lib/sheetXml.ts (també el fa servir el navegador).

import { inflateRawSync } from 'zlib';
import { parseXlsxFiles, readSpreadsheetMl, XLSX_PARTS, type Sheet } from './sheetXml';

export type { Sheet };
export { readSpreadsheetMl };

/** Fitxers d'un ZIP (només els que demana `want`), llegint el directori central. */
export function unzip(buf: Buffer, want: (name: string) => boolean): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66_000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('El fitxer no és un ZIP vàlid');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const csize  = buf.readUInt32LE(p + 20);
    const nlen   = buf.readUInt16LE(p + 28);
    const elen   = buf.readUInt16LE(p + 30);
    const clen   = buf.readUInt16LE(p + 32);
    const local  = buf.readUInt32LE(p + 42);
    const name   = buf.toString('utf8', p + 46, p + 46 + nlen);
    p += 46 + nlen + elen + clen;
    if (!want(name)) continue;
    const lnlen = buf.readUInt16LE(local + 26);
    const lelen = buf.readUInt16LE(local + 28);
    const start = local + 30 + lnlen + lelen;
    const data  = buf.subarray(start, start + csize);
    out.set(name, method === 0 ? Buffer.from(data) : inflateRawSync(data));
  }
  return out;
}

/** Totes les fulles d'un .xlsx com a files de text. */
export function readXlsx(buf: Buffer): Sheet[] {
  const raw = unzip(buf, XLSX_PARTS);
  return parseXlsxFiles(new Map([...raw].map(([k, v]) => [k, v.toString('utf8')])));
}

/** Llegeix qualsevol dels dos formats segons el contingut. */
export function readSheets(buf: Buffer): Sheet[] {
  if (buf[0] === 0x50 && buf[1] === 0x4b) return readXlsx(buf);
  const text = buf.toString('utf8');
  if (/<(?:\w+:)?Workbook\b/.test(text)) return readSpreadsheetMl(text);
  throw new Error('Format de full de càlcul desconegut');
}
