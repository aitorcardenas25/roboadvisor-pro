// lib/sheetXml.ts — part pura (sense Node) del lector de fulls de càlcul:
// interpreta l'XML d'un .xlsx i el SpreadsheetML 2003. La fan servir
// lib/xlsxLite.ts (servidor, amb zlib) i lib/bankFileReader.ts (navegador).

export interface Sheet { name: string; rows: string[][] }

export const decodeXml = (s: string) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/g, '&');

const colIndex = (ref: string) => {
  const letters = (ref.match(/^[A-Z]+/) ?? ['A'])[0];
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

/** Fitxers interns d'un .xlsx que cal llegir. */
export const XLSX_PARTS = (n: string) => /^xl\/(sharedStrings\.xml|workbook\.xml|worksheets\/sheet\d+\.xml|_rels\/workbook\.xml\.rels)$/.test(n);

/** Totes les fulles d'un .xlsx, a partir dels seus fitxers XML ja descomprimits. */
export function parseXlsxFiles(files: Map<string, string>): Sheet[] {
  const shared: string[] = [];
  const ss = files.get('xl/sharedStrings.xml') ?? '';
  for (const m of ss.matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)) {
    shared.push(decodeXml([...m[1].matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map(t => t[1]).join('')));
  }
  // Noms de les fulles, en ordre (workbook.xml → rels → fitxer)
  const wb   = files.get('xl/workbook.xml') ?? '';
  const rels = files.get('xl/_rels/workbook.xml.rels') ?? '';
  const target = new Map<string, string>();
  for (const m of rels.matchAll(/<(?:\w+:)?Relationship\b([^>]*)\/?>/g)) {
    const id = m[1].match(/\bId="([^"]+)"/)?.[1]; const t = m[1].match(/\bTarget="([^"]+)"/)?.[1];
    if (id && t) target.set(id, 'xl/' + t.replace(/^\/?xl\//, '').replace(/^\//, ''));
  }
  const order: { name: string; file: string }[] = [];
  for (const m of wb.matchAll(/<(?:\w+:)?sheet\b([^>]*)\/?>/g)) {
    const name = decodeXml(m[1].match(/\bname="([^"]*)"/)?.[1] ?? '');
    const rid  = m[1].match(/\br:id="([^"]+)"/)?.[1] ?? m[1].match(/:id="([^"]+)"/)?.[1] ?? '';
    const file = target.get(rid);
    if (file) order.push({ name, file });
  }
  if (!order.length) {
    for (const f of [...files.keys()].filter(n => /worksheets\/sheet\d+\.xml$/.test(n)).sort()) order.push({ name: f, file: f });
  }
  return order.map(({ name, file }) => {
    const xml = files.get(file) ?? '';
    const rows: string[][] = [];
    for (const r of xml.matchAll(/<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
      const row: string[] = [];
      let next = 0;
      for (const c of r[1].matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const attrs = c[1]; const inner = c[2] ?? '';
        const ref = attrs.match(/\br="([A-Z]+)\d+"/)?.[1];
        const idx = ref ? colIndex(ref) : next;
        const type = attrs.match(/\bt="([^"]+)"/)?.[1];
        const v = inner.match(/<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/)?.[1];
        let val = '';
        if (type === 's' && v !== undefined) val = shared[Number(v)] ?? '';
        else if (type === 'inlineStr') val = decodeXml([...inner.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map(t => t[1]).join(''));
        else if (v !== undefined) val = decodeXml(v);
        row[idx] = val.trim();
        next = idx + 1;
      }
      rows.push(Array.from(row, x => x ?? ''));
    }
    return { name, rows };
  });
}

/** Fulles d'un SpreadsheetML 2003 (el "Excel" en XML que donen iShares, azValor o Magallanes). */
export function readSpreadsheetMl(xml: string): Sheet[] {
  const sheets: Sheet[] = [];
  for (const ws of xml.matchAll(/<(?:\w+:)?Worksheet\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?Worksheet>/g)) {
    const name = decodeXml(ws[1].match(/Name="([^"]*)"/)?.[1] ?? '');
    const rows: string[][] = [];
    for (const r of ws[2].matchAll(/<(?:\w+:)?Row\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?Row>)/g)) {
      const row: string[] = [];
      let next = 0;
      for (const c of (r[1] ?? '').matchAll(/<(?:\w+:)?Cell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?Cell>)/g)) {
        const index = c[1].match(/Index="(\d+)"/)?.[1];
        const idx = index ? Number(index) - 1 : next;
        const data = (c[2] ?? '').match(/<(?:\w+:)?Data\b[^>]*>([\s\S]*?)<\/(?:\w+:)?Data>/)?.[1] ?? '';
        row[idx] = decodeXml(data.replace(/<[^>]+>/g, '')).trim();
        next = idx + 1;
      }
      rows.push(Array.from(row, x => x ?? ''));
    }
    sheets.push({ name, rows });
  }
  return sheets;
}

