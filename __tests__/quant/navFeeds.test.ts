// Actualització diària dels preus: lectura de les fonts oficials i desat a fund_navs.
import { describe, it, expect, beforeEach } from 'vitest';
import ExcelJS from 'exceljs';
import { parseFeedDate, parseFeedNumber, seriesFromSheet, fetchFeed, usdToEur, weekdaysBetween, NAV_SOURCES, MANUAL_ONLY, STOCK_SOURCES, type FeedContext } from '@/lib/navFeeds';
import { readSheets, readSpreadsheetMl } from '@/lib/xlsxLite';
import { distributionFactors, runNavAutoUpdate, workdaysAfter, madridToday, applyDistributionAdjustment, easterSunday, isMarketHoliday, staleLimit, STALE_WORKDAYS } from '@/lib/navAutoUpdate';
import { upsertNavs, getNavs, __resetNavsForTests } from '@/lib/fundNavs';

const ctx = (over: Partial<FeedContext> = {}): FeedContext => ({ since: '2026-11-10', today: '2026-11-25', ...over });
const res = (body: string | Buffer, status = 200) => new Response(typeof body === 'string' ? body : new Uint8Array(body), { status });

describe('parseFeedDate / parseFeedNumber', () => {
  it('entén els formats de les gestores', () => {
    expect(parseFeedDate('24/Nov/2026')).toBe('2026-11-24');          // iShares
    expect(parseFeedDate('23-11-2026')).toBe('2026-11-23');           // Cobas
    expect(parseFeedDate('20.11.2026')).toBe('2026-11-20');           // Polar
    expect(parseFeedDate('46350.0')).toBe('2026-11-24');              // Excel (Fidelity)
    expect(parseFeedDate('20261124')).toBe('2026-11-24');             // Horos
    expect(parseFeedDate('2026-11-24T00:00:00Z')).toBe('2026-11-24');
    expect(parseFeedDate('31/02/2026')).toBeNull();
    expect(parseFeedDate('Fecha')).toBeNull();
  });
  it('entén els números amb coma, punt i símbol de moneda', () => {
    expect(parseFeedNumber('14,080836')).toBeCloseTo(14.080836);
    expect(parseFeedNumber('289,598 €')).toBeCloseTo(289.598);
    expect(parseFeedNumber('1.234,56')).toBeCloseTo(1234.56);
    expect(parseFeedNumber('137.339579')).toBeCloseTo(137.339579);
    expect(parseFeedNumber('--')).toBeNull();
  });
});

describe('lectors de fulls de càlcul', () => {
  it('llegeix un .xlsx i en treu la sèrie per la capçalera', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Historico');
    ws.addRow(['BESTINVER RENTA - CLASE B']);
    ws.addRow(['Fecha', 'Valor liquidativo (€)']);
    ws.addRow(['23/11/2026', '14,080836']);
    ws.addRow(['22/11/2026', '14,062380']);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const sheets = readSheets(buf);
    expect(sheets[0].name).toBe('Historico');
    expect(seriesFromSheet(sheets[0], /^valor liquidativo/i, 'EUR')).toEqual([
      { date: '2026-11-23', nav: 14.080836, currency: 'EUR' },
      { date: '2026-11-22', nav: 14.06238, currency: 'EUR' },
    ]);
  });

  it('llegeix SpreadsheetML (iShares) amb la moneda de cada fila', () => {
    const xml = `<?xml version="1.0"?><ss:Workbook xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
      <ss:Worksheet ss:Name="Historical"><ss:Table>
      <ss:Row><ss:Cell><ss:Data ss:Type="String">As Of</ss:Data></ss:Cell><ss:Cell><ss:Data ss:Type="String">Currency</ss:Data></ss:Cell><ss:Cell><ss:Data ss:Type="String">NAV per Share</ss:Data></ss:Cell></ss:Row>
      <ss:Row><ss:Cell><ss:Data ss:Type="String">24/Nov/2026</ss:Data></ss:Cell><ss:Cell><ss:Data ss:Type="String">USD</ss:Data></ss:Cell><ss:Cell><ss:Data ss:Type="Number">137.339579</ss:Data></ss:Cell></ss:Row>
      </ss:Table></ss:Worksheet></ss:Workbook>`;
    const [sh] = readSpreadsheetMl(xml);
    expect(seriesFromSheet(sh, /^nav per share$/i, 'EUR')).toEqual([{ date: '2026-11-24', nav: 137.339579, currency: 'USD' }]);
  });
});

describe('fonts', () => {
  it('Vanguard: llegeix la resposta GraphQL', async () => {
    const fetchFn = (async () => res(JSON.stringify({ data: { funds: [{ pricingDetails: { navPrices: { items: [
      { price: 62.3694, asOfDate: '2026-11-24', currencyCode: 'EUR' }, { price: 62.9005, asOfDate: '2026-11-23', currencyCode: 'EUR' },
      { price: 60, asOfDate: '2026-10-01', currencyCode: 'EUR' },
    ] } } }] } }))) as typeof fetch;
    const r = await fetchFeed({ isin: 'IE00B03HD191', provider: 'vanguard', key: '9837' }, ctx({ fetchFn }));
    expect(r.points.map(p => p.date)).toEqual(['2026-11-23', '2026-11-24']);   // ordenats i dins el període
  });

  it('Cobas: treu la classe demanada del JSON de la pàgina', async () => {
    const html = '<script>var d = "[{\\"name\\":\\"Cobas Internacional FI Clase A\\",\\"product_profit_info\\":{\\"liquidative_value\\":\\"184,556421 €\\",\\"liquidative_date\\":\\"23-11-2026\\"}},{\\"name\\":\\"Cobas Internacional FI Clase C\\",\\"product_profit_info\\":{\\"liquidative_value\\":\\"190,207249 €\\",\\"liquidative_date\\":\\"23-11-2026\\"}}]"</script>';
    const fetchFn = (async () => res(html)) as typeof fetch;
    const r = await fetchFeed({ isin: 'ES0119199000', provider: 'cobas', key: 'Cobas Internacional', shareClass: 'C' }, ctx({ fetchFn }));
    expect(r.points).toEqual([{ date: '2026-11-23', nav: 190.207249, currency: 'EUR' }]);
  });

  it('Cobas: llegeix el fitxer oficial diari (tots els dies feiners, sense caps de setmana)', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('COBAS_INTERNACIONAL_C');
    ws.addRows([['Fecha', 'Liquidativo'], ['2026/11/20', '190.000000'], ['2026/11/21', '189.990000'], ['2026/11/22', '189.980000'], ['2026/11/23', '190.207249'], ['2026/11/24', '191.5']]);
    const xlsx = Buffer.from(await wb.xlsx.writeBuffer());
    const urls: string[] = [];
    const fetchFn = (async (u: string | URL | Request) => { urls.push(String(u)); return res(xlsx); }) as typeof fetch;
    const r = await fetchFeed({ isin: 'ES0119199000', provider: 'cobas', key: 'Cobas Internacional', shareClass: 'C' }, ctx({ fetchFn }));
    expect(urls[0]).toMatch(/cobas-static-content\.s3.*Cobas\+Internacional\/Clase\+C\/internacional-diario\.xlsx$/);
    expect(r.points).toEqual([
      { date: '2026-11-20', nav: 190, currency: 'EUR' },
      { date: '2026-11-23', nav: 190.207249, currency: 'EUR' },
      { date: '2026-11-24', nav: 191.5, currency: 'EUR' },
    ]);
  });

  it('una moneda forçada substitueix la de la font', async () => {
    const xml = `<?xml version="1.0"?><ss:Workbook xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><ss:Worksheet ss:Name="Historical"><ss:Table>
      <ss:Row><ss:Cell><ss:Data ss:Type="String">As Of</ss:Data></ss:Cell><ss:Cell><ss:Data ss:Type="String">Currency</ss:Data></ss:Cell><ss:Cell><ss:Data ss:Type="String">NAV per Share</ss:Data></ss:Cell></ss:Row>
      <ss:Row><ss:Cell><ss:Data ss:Type="String">13/Nov/2026</ss:Data></ss:Cell><ss:Cell><ss:Data ss:Type="String">USD</ss:Data></ss:Cell><ss:Cell><ss:Data ss:Type="Number">29.4254</ss:Data></ss:Cell></ss:Row>
      </ss:Table></ss:Worksheet></ss:Workbook>`;
    const fetchFn = (async () => res(xml)) as typeof fetch;
    const r = await fetchFeed({ isin: 'IE00BD0NCM55', provider: 'ishares', key: '287649', currency: 'EUR' }, ctx({ fetchFn }));
    expect(r.points).toEqual([{ date: '2026-11-13', nav: 29.4254, currency: 'EUR' }]);
  });

  it('cada ISIN té una sola font i cap fons manual no en té', () => {
    const isins = NAV_SOURCES.map(s => s.isin);
    expect(new Set(isins).size).toBe(isins.length);
    for (const m of Object.keys(MANUAL_ONLY)) expect(isins).not.toContain(m);
  });
});

describe('utilitats', () => {
  it('USD → EUR amb el canvi del BCE del mateix dia o de l\'anterior', () => {
    const rates = new Map([['2026-11-20', 1.1]]);
    expect(usdToEur({ date: '2026-11-23', nav: 110, currency: 'USD' }, rates)).toEqual({ date: '2026-11-23', nav: 100, currency: 'EUR' });
    expect(usdToEur({ date: '2026-12-10', nav: 110, currency: 'USD' }, rates)).toBeNull();
  });
  it('dies laborables', () => {
    expect(weekdaysBetween('2026-11-20', '2026-11-24')).toEqual(['2026-11-20', '2026-11-23', '2026-11-24']);
    expect(workdaysAfter('2026-11-20', '2026-11-24')).toBe(2);
  });
  it('festius TARGET2: Nadal, Sant Esteve, Cap d\'Any, 1 de maig i Pasqua no compten', () => {
    expect(easterSunday(2026)).toBe('2026-04-05');
    expect(easterSunday(2027)).toBe('2027-03-28');
    for (const d of ['2026-12-25', '2026-12-26', '2027-01-01', '2027-03-26', '2027-03-29', '2027-05-01']) expect(isMarketHoliday(d)).toBe(true);
    for (const d of ['2026-12-24', '2026-12-31', '2027-03-25', '2027-03-30']) expect(isMarketHoliday(d)).toBe(false);
    // Regressió 29/12/2026: un preu del 23/12 només va 3 dies de mercat endarrerit (24, 28 i 29), no 5
    expect(workdaysAfter('2026-12-23', '2026-12-29')).toBe(3);
    expect(workdaysAfter('2026-12-23', '2026-12-29')).toBeLessThanOrEqual(STALE_WORKDAYS);
  });
  it('els fons de CaixaBank via Yahoo toleren més retard abans d\'avisar', () => {
    const src = NAV_SOURCES.find(x => x.isin === 'ES0164853006')!;
    expect(staleLimit(src)).toBe(5);
    expect(staleLimit(NAV_SOURCES.find(x => x.isin === 'IE00BD0NCM55'))).toBe(STALE_WORKDAYS);
    expect(workdaysAfter('2026-12-22', '2026-12-29')).toBeLessThanOrEqual(staleLimit(src));
  });
  it('factor de dividend P_ex / (P_ex + D)', () => {
    const f = distributionFactors([{ exDate: '2026-12-11', amount: 0.12, currency: 'USD' }, { exDate: '2026-06-18', amount: 0.123, currency: 'USD' }],
      [{ date: '2026-12-11', nav: 9.88, currency: 'USD' }], '2026-12-01');
    expect(f).toHaveLength(1);
    expect(f[0].factor).toBeCloseTo(9.88 / 10);
  });
  it('dia de Madrid', () => {
    expect(madridToday(new Date('2026-11-24T23:30:00Z'))).toBe('2026-11-25');
  });
});

describe('runNavAutoUpdate (sense base de dades)', () => {
  beforeEach(() => __resetNavsForTests());

  const vanguardFetch = (items: { price: number; asOfDate: string }[]) => (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.includes('vanguard.co.uk')) return res(JSON.stringify({ data: { funds: [{ pricingDetails: { navPrices: { items: items.map(i => ({ ...i, currencyCode: 'EUR' })) } } }] } }));
    return res('no', 404);
  }) as typeof fetch;

  it('desa els dies nous quan la font coincideix amb l\'últim preu desat', async () => {
    await upsertNavs([{ isin: 'IE00B03HD191', date: '2026-11-16', nav: 64.2997, currency: 'EUR' }]);
    const s = await runNavAutoUpdate('admin', { now: new Date('2026-11-25T12:00:00Z'), fetchFn: vanguardFetch([
      { price: 64.2997, asOfDate: '2026-11-16' }, { price: 63.5497, asOfDate: '2026-11-17' }, { price: 62.3694, asOfDate: '2026-11-24' },
    ]) });
    const f = s.funds.find(x => x.isin === 'IE00B03HD191')!;
    expect(f.status).toBe('updated');
    expect(f.added).toBe(2);
    expect((await getNavs('IE00B03HD191')).at(-1)).toMatchObject({ date: '2026-11-24', nav: 62.3694 });
  });

  it('omple els dies que falten dins la finestra (font endarrerida) sense tocar els desats', async () => {
    await upsertNavs([
      { isin: 'IE00B03HD191', date: '2026-11-17', nav: 63.5, currency: 'EUR' },
      { isin: 'IE00B03HD191', date: '2026-11-20', nav: 63.9, currency: 'EUR' },
    ]);
    const s = await runNavAutoUpdate('admin', { now: new Date('2026-11-25T12:00:00Z'), fetchFn: vanguardFetch([
      { price: 63.4, asOfDate: '2026-11-17' }, { price: 63.6, asOfDate: '2026-11-18' }, { price: 63.7, asOfDate: '2026-11-19' },
      { price: 63.9, asOfDate: '2026-11-20' }, { price: 64.1, asOfDate: '2026-11-24' },
    ]) });
    const f = s.funds.find(x => x.isin === 'IE00B03HD191')!;
    expect(f.status).toBe('updated');
    expect(f.added).toBe(3);   // 18 i 19 (forats) + 24 (nou)
    expect((await getNavs('IE00B03HD191')).map(n => [n.date, n.nav])).toEqual([
      ['2026-11-17', 63.5], ['2026-11-18', 63.6], ['2026-11-19', 63.7], ['2026-11-20', 63.9], ['2026-11-24', 64.1],
    ]);
  });

  it('no omple un forat amb un preu que salta massa respecte dels dies del costat', async () => {
    await upsertNavs([
      { isin: 'IE00B03HD191', date: '2026-11-17', nav: 100, currency: 'EUR' },
      { isin: 'IE00B03HD191', date: '2026-11-20', nav: 100, currency: 'EUR' },
    ]);
    await runNavAutoUpdate('admin', { now: new Date('2026-11-25T12:00:00Z'), fetchFn: vanguardFetch([
      { price: 75, asOfDate: '2026-11-18' }, { price: 100.5, asOfDate: '2026-11-19' }, { price: 100, asOfDate: '2026-11-20' },
    ]) });
    expect((await getNavs('IE00B03HD191')).map(n => n.date)).toEqual(['2026-11-17', '2026-11-19', '2026-11-20']);
  });

  it('no desa res si la font no coincideix amb l\'històric (una altra classe)', async () => {
    await upsertNavs([{ isin: 'IE00B03HD191', date: '2026-11-16', nav: 64.2997, currency: 'EUR' }]);
    const s = await runNavAutoUpdate('admin', { now: new Date('2026-11-25T12:00:00Z'), fetchFn: vanguardFetch([
      { price: 70, asOfDate: '2026-11-16' }, { price: 71, asOfDate: '2026-11-24' },
    ]) });
    const f = s.funds.find(x => x.isin === 'IE00B03HD191')!;
    expect(f.status).toBe('failed');
    expect(f.message).toMatch(/no coincideix/);
    expect((await getNavs('IE00B03HD191')).at(-1)!.date).toBe('2026-11-16');
  });

  it('marca com a fallat un salt impossible i com a manual els fons sense font', async () => {
    await upsertNavs([
      { isin: 'IE00B03HD191', date: '2026-11-16', nav: 64.2997, currency: 'EUR' },
      { isin: 'LU9999999990', date: '2026-11-16', nav: 125.07, currency: 'EUR' },   // fons sense font
    ]);
    const s = await runNavAutoUpdate('cron', { now: new Date('2026-11-25T12:00:00Z'), fetchFn: vanguardFetch([{ price: 30, asOfDate: '2026-11-24' }]) });
    expect(s.funds.find(x => x.isin === 'IE00B03HD191')!.status).toBe('failed');
    expect(s.funds.find(x => x.isin === 'LU9999999990')!.status).toBe('manual');
    // Només es miren els fons que ja tenen preus desats (les accions dels clients
    // i els fons amb `historyFrom` sempre es miren: carreguen soles l'històric)
    const auto = new Set(NAV_SOURCES.filter(x => x.historyFrom).map(x => x.isin));
    expect(s.funds.filter(f => !auto.has(f.isin))).toHaveLength(2);
  });
});

describe('fons amb preu de Yahoo', () => {
  beforeEach(() => __resetNavsForTests());
  const chart = (pts: [string, number][]) => JSON.stringify({ chart: { result: [{
    meta: { currency: 'EUR', exchangeTimezoneName: 'Europe/Berlin' },
    timestamp: pts.map(([d]) => Date.parse(`${d}T07:00:00Z`) / 1000),
    indicators: { quote: [{ close: pts.map(([, v]) => v) }] },
  }] } });

  it('desa els dies nous d\'un fons de CaixaBank i rebutja un salt de més del 15 % (no és una acció)', async () => {
    await upsertNavs([{ isin: 'ES0164853006', date: '2026-12-01', nav: 19.979401, currency: 'EUR' }]);
    const fetchOk = (async (url: string | URL) => {
      const u = String(url);
      return new Response(u.includes('0P0000XRHI.F') ? chart([['2026-12-01', 19.979401], ['2026-12-02', 20.116899]]) : 'no', { status: u.includes('0P0000XRHI.F') ? 200 : 404 });
    }) as typeof fetch;
    const s = await runNavAutoUpdate('admin', { now: new Date('2026-12-03T12:00:00Z'), fetchFn: fetchOk });
    expect(s.funds.find(x => x.isin === 'ES0164853006')).toMatchObject({ status: 'updated', added: 1 });

    const fetchJump = (async (url: string | URL) => {
      const u = String(url);
      return new Response(u.includes('0P0000XRHI.F') ? chart([['2026-12-02', 20.116899], ['2026-12-03', 30]]) : 'no', { status: u.includes('0P0000XRHI.F') ? 200 : 404 });
    }) as typeof fetch;
    const j = await runNavAutoUpdate('admin', { now: new Date('2026-12-04T12:00:00Z'), fetchFn: fetchJump });
    expect(j.funds.find(x => x.isin === 'ES0164853006')!.status).toBe('failed');
  });
});

describe('ajust per dividend', () => {
  beforeEach(() => __resetNavsForTests());
  it('s\'aplica una sola vegada encara que dues execucions coincideixin', async () => {
    await upsertNavs([
      { isin: 'IE00B4WXJJ64', date: '2026-12-09', nav: 100, currency: 'EUR' },
      { isin: 'IE00B4WXJJ64', date: '2026-12-10', nav: 101, currency: 'EUR' },
    ]);
    const raw = new Map([['2026-12-10', 101]]);
    expect(await applyDistributionAdjustment('IE00B4WXJJ64', '2026-12-11', 0.99, raw)).toBe('applied');
    expect(await applyDistributionAdjustment('IE00B4WXJJ64', '2026-12-11', 0.99, raw)).toBe('already');
    const navs = await getNavs('IE00B4WXJJ64');
    expect(navs[0].nav).toBeCloseTo(99);
    expect(navs[1].nav).toBeCloseTo(99.99);
  });
});

// Regressió 12/2026: iShares va moure el fitxer a blackrock.com i l'adreça antiga
// retornava la pàgina web; la tasca diària es penjava i només s'actualitzava Vanguard.
describe('iShares: fitxer nou de blackrock.com', () => {
  const cell = (v: string) => `<ss:Cell><ss:Data ss:Type="String">${v}</ss:Data></ss:Cell>`;
  const row = (...v: string[]) => `<ss:Row>${v.map(cell).join('')}</ss:Row>`;
  const sheet = (name: string, rows: string[]) => `<ss:Worksheet ss:Name="${name}"><ss:Table>${rows.join('')}</ss:Table></ss:Worksheet>`;
  const book = (cur: string, extra = '') => `<?xml version="1.0"?>\n<ss:Workbook xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">`
    + sheet('Fund Header', [row('iShares Core MSCI World UCITS ETF'), row(''), row('NAV as of 11/Dec/2026'), row(`${cur} 135.65`)])
    + sheet('Historical NAVs', [row('', '', '', '', 'Historical NAVs'), row('11/Dec/2026', '135.65', '', ''), row('10/Dec/2026', '135.84', '', ''), row('09/Dec/2026', '1’139.44', '', '')])
    + extra + '</ss:Workbook>';

  it('llegeix els preus sense capçalera i la moneda del full "Fund Header"', async () => {
    let asked = '';
    const fetchFn = (async (u: string | URL | Request) => { asked = String(u); return res(book('USD')); }) as typeof fetch;
    const r = await fetchFeed({ isin: 'IE00B4L5Y983', provider: 'ishares', key: '251882' }, ctx({ since: '2026-12-01', today: '2026-12-14', fetchFn }));
    expect(asked).toContain('blackrock.com');
    expect(asked).toContain('portfolioId=251882');
    expect(r.points).toEqual([
      { date: '2026-12-09', nav: 1139.44, currency: 'USD' },
      { date: '2026-12-10', nav: 135.84, currency: 'USD' },
      { date: '2026-12-11', nav: 135.65, currency: 'USD' },
    ]);
  });

  it('llegeix els dividends amb la moneda dins l\'import', async () => {
    const dist = sheet('Performance Distributions', [row('Record Date', 'Ex-Date', 'Payable Date', 'Total Distribution'), row('17/Jul/2026', '16/Jul/2026', '29/Jul/2026', 'EUR 1.4093')]);
    const fetchFn = (async () => res(book('EUR', dist))) as typeof fetch;
    const r = await fetchFeed({ isin: 'IE00B4WXJJ64', provider: 'ishares', key: '251740', adjustDistributions: true }, ctx({ since: '2026-12-01', today: '2026-12-14', fetchFn }));
    expect(r.distributions).toEqual([{ exDate: '2026-07-16', amount: 1.4093, currency: 'EUR' }]);
    expect(r.points.at(-1)).toEqual({ date: '2026-12-11', nav: 135.65, currency: 'EUR' });
  });

  it('una pàgina web en lloc del fitxer falla de seguida (no es busquen enllaços dins de 3 MB d\'HTML)', async () => {
    const html = '<!doctype html><html>' + 'x'.repeat(3_000_000) + '</html>';
    const fetchFn = (async () => res(html)) as typeof fetch;
    const t = Date.now();
    await expect(fetchFeed({ isin: 'IE00B4L5Y983', provider: 'ishares', key: '251882' }, ctx({ fetchFn }))).rejects.toThrow(/no és el fitxer/);
    expect(Date.now() - t).toBeLessThan(2000);
  });
});

describe('temps límit', () => {
  const hang = (async (_u: string | URL | Request, init?: RequestInit) => new Promise<Response>((_, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  })) as typeof fetch;

  it('una web que no respon es talla i les altres descàrregues a la mateixa web fallen de seguida', async () => {
    const c = ctx({ fetchFn: hang, timeoutMs: 50 });
    await expect(fetchFeed({ isin: 'IE00B4L5Y983', provider: 'ishares', key: '251882' }, c)).rejects.toThrow(/no ha respost/);
    const t = Date.now();
    await expect(fetchFeed({ isin: 'IE00B4K48X80', provider: 'ishares', key: '251861' }, c)).rejects.toThrow(/no s'ha tornat a provar/);
    expect(Date.now() - t).toBeLessThan(40);
  });

  it('una web que envia el cos a poc a poc també es talla', async () => {
    const slowBody = (async () => new Response(new ReadableStream({ start(ctrl) { ctrl.enqueue(new TextEncoder().encode('<?xml')); } }))) as typeof fetch;
    await expect(fetchFeed({ isin: 'ES0119199000', provider: 'cobas', key: 'Cobas Internacional', shareClass: 'C' }, ctx({ fetchFn: slowBody, timeoutMs: 50 })))
      .rejects.toThrow(/no ha respost/);
  });

  it('l\'actualització acaba dins del temps i deixa el resum encara que una web es pengi', async () => {
    __resetNavsForTests();
    await upsertNavs([
      { isin: 'IE00B03HD191', date: '2026-11-21', nav: 59.5, currency: 'EUR' },
      { isin: 'IE00B4L5Y983', date: '2026-11-21', nav: 120, currency: 'USD' },
    ]);
    const fetchFn = (async (u: string | URL | Request, init?: RequestInit) => {
      if (String(u).includes('vanguard.co.uk')) {
        return res(JSON.stringify({ data: { funds: [{ pricingDetails: { navPrices: { items: [
          { price: 59.5, asOfDate: '2026-11-21', currencyCode: 'EUR' }, { price: 60, asOfDate: '2026-11-24', currencyCode: 'EUR' },
        ] } } }] } }));
      }
      if (/kraken|coingecko|bitstamp/.test(String(u))) return res('no', 404);   // el bitcoin va a part
      return hang(u, init);
    }) as typeof fetch;
    const t = Date.now();
    const s = await runNavAutoUpdate('cron', { now: new Date('2026-11-25T12:00:00Z'), fetchFn, timeoutMs: 100, budgetMs: 1000 });
    expect(Date.now() - t).toBeLessThan(5000);
    expect(s.funds.find(f => f.isin === 'IE00B03HD191')?.status).toBe('updated');
    expect(s.funds.find(f => f.isin === 'IE00B4L5Y983')).toMatchObject({ status: 'failed' });
  });
});
