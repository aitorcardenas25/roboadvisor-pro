// Diagnòstic temporal: nova adreça del fitxer d'iShares (BlackRock).
import { readSheets } from '../../lib/xlsxLite';
import { writeFileSync } from 'fs';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
async function get(url: string) {
  const t = Date.now();
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 30_000);
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, accept: '*/*' }, signal: ac.signal, redirect: 'follow' });
    const b = Buffer.from(await r.arrayBuffer());
    console.log(`${r.status} ${r.headers.get('content-type')} ${b.length}B ${Date.now() - t}ms final=${r.url}`);
    return b;
  } catch (e) { console.log(`ERR ${(e as Error).message} ${Date.now() - t}ms`); return null; } finally { clearTimeout(timer); }
}
async function main() {
  for (const id of ['251882', '287649', '251740']) {
    console.log('== old', id);
    const old = await get(`https://www.ishares.com/ch/individual/en/products/${id}/x/1535604580403.ajax?fileType=xls&fileName=fund&dataType=fund`);
    if (old) console.log(JSON.stringify(old.subarray(0, 300).toString('utf8')));
    console.log('== new', id);
    const b = await get(`https://www.blackrock.com/varnish-api/uk-retail01-product-data/product-data/api/v1/get-fund-document?appType=PRODUCT_PAGE&appSubType=ISHARES&targetSite=ishares-ch&locale=en_CH&portfolioId=${id}&component=fundDownloadV2&userType=individual`);
    if (!b) continue;
    console.log(JSON.stringify(b.subarray(0, 400).toString('utf8')));
    writeFileSync(`/tmp/ish-${id}.bin`, b);
    try {
      const sheets = readSheets(Buffer.from(b.toString('utf8').replace(/&(?!(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/gi, '&amp;')));
      for (const s of sheets) console.log(`sheet ${s.name} rows=${s.rows.length} :: ${JSON.stringify(s.rows.slice(0, 4))}`);
    } catch (e) { console.log('readSheets(text) ERR', (e as Error).message); }
    try {
      const sheets = readSheets(b);
      for (const s of sheets) console.log(`raw sheet ${s.name} rows=${s.rows.length} :: ${JSON.stringify(s.rows.slice(0, 4))}`);
    } catch (e) { console.log('readSheets(raw) ERR', (e as Error).message); }
  }
}
main().then(() => process.exit(0));
