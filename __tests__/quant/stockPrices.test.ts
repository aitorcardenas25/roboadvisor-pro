// Preus diaris de les accions i ETF que els clients tenen al bròquer (Trade Republic).
import { describe, it, expect, beforeEach } from 'vitest';
import { parseYahooChart, toEur, fetchFeed, ecbRates, NAV_SOURCES, STOCK_SOURCES, type FeedContext } from '@/lib/navFeeds';
import { needsBackfill, runNavAutoUpdate } from '@/lib/navAutoUpdate';
import { upsertNavs, getNavs, __resetNavsForTests } from '@/lib/fundNavs';

const res = (body: string, status = 200) => new Response(body, { status });
const ts = (d: string, hourUtc = 21) => Date.parse(`${d}T${String(hourUtc).padStart(2, '0')}:00:00Z`) / 1000;
const chart = (currency: string, rows: [string, number | null][], tz = 'America/New_York') => JSON.stringify({
  chart: { error: null, result: [{
    meta: { currency, exchangeTimezoneName: tz },
    timestamp: rows.map(([d]) => ts(d, tz === 'Europe/Stockholm' ? 8 : 14)),
    indicators: { quote: [{ close: rows.map(([, c]) => c) }] },
  }] },
});
const ecbCsv = (cur: string, rows: [string, number][]) =>
  ['KEY,FREQ,CURRENCY,TIME_PERIOD,OBS_VALUE', ...rows.map(([d, v]) => `EXR.D.${cur}.EUR.SP00.A,D,${cur},${d},${v}`)].join('\n');

describe('parseYahooChart', () => {
  it('dona el tancament de cada dia a la data de la borsa i descarta els buits', () => {
    const pts = parseYahooChart(JSON.parse(chart('USD', [['2026-11-27', 180.5], ['2026-11-28', null], ['2026-12-01', 181.25]])));
    expect(pts).toEqual([
      { date: '2026-11-27', nav: 180.5, currency: 'USD' },
      { date: '2026-12-01', nav: 181.25, currency: 'USD' },
    ]);
  });
  it('passa els penics de Londres a lliures', () => {
    expect(parseYahooChart(JSON.parse(chart('GBp', [['2026-12-01', 1234]], 'Europe/London')))[0]).toMatchObject({ nav: 12.34, currency: 'GBP' });
  });
  it('error de Yahoo → excepció', () => {
    expect(() => parseYahooChart({ chart: { result: null, error: { description: 'No data found' } } })).toThrow(/No data found/);
  });
});

describe('fonts de les accions', () => {
  it('totes les accions i ETF de la beta tenen font i carreguen l\'històric', () => {
    const isins = new Set(NAV_SOURCES.map(s => s.isin));
    for (const s of STOCK_SOURCES) {
      expect(isins.has(s.isin), s.isin).toBe(true);
      expect(s.historyFrom, s.isin).toBeTruthy();
    }
    expect(STOCK_SOURCES).toHaveLength(15);
  });
  it('prova el tíquer següent si el primer no existeix', async () => {
    const tried: string[] = [];
    const fetchFn = (async (u: string | URL | Request) => {
      const url = String(u); tried.push(url);
      return url.includes('/chart/FISV') ? res('{"chart":{"result":null,"error":{"description":"Not found"}}}', 404) : res(chart('USD', [['2026-12-01', 60]]));
    }) as typeof fetch;
    const ctx: FeedContext = { since: '2026-11-20', today: '2026-12-02', fetchFn };
    const r = await fetchFeed({ isin: 'US3377381088', provider: 'yahoo', key: 'FISV|FI' }, ctx);
    expect(r.points).toEqual([{ date: '2026-12-01', nav: 60, currency: 'USD' }]);
    expect(tried.some(u => u.includes('/chart/FI?'))).toBe(true);
  });
  it('qualsevol moneda → EUR amb el canvi del BCE', () => {
    const rates = new Map([['2026-12-01', 11]]);
    expect(toEur({ date: '2026-12-01', nav: 2.2, currency: 'SEK' }, rates)).toEqual({ date: '2026-12-01', nav: 0.2, currency: 'EUR' });
    expect(toEur({ date: '2026-12-01', nav: 5, currency: 'EUR' }, rates)).toEqual({ date: '2026-12-01', nav: 5, currency: 'EUR' });
  });
  it('cal carregar l\'històric si els preus desats comencen més tard', () => {
    const src = { isin: 'X', provider: 'yahoo' as const, key: 'X', historyFrom: '2025-01-02' };
    expect(needsBackfill(src, '2026-12-01')).toBe(true);
    expect(needsBackfill(src, null)).toBe(true);
    expect(needsBackfill(src, '2025-01-02')).toBe(false);
    expect(needsBackfill({ ...src, historyFrom: undefined }, '2026-12-01')).toBe(false);
  });
});

describe('runNavAutoUpdate amb accions (sense base de dades)', () => {
  beforeEach(() => __resetNavsForTests());

  const fetchFn = (rows: [string, number][], cur = 'SEK', ecb: [string, number][] = [['2025-01-02', 11.5], ['2026-12-01', 11]]) => (async (u: string | URL | Request) => {
    const url = String(u);
    if (url.includes('finance.yahoo.com') && url.includes('OSSD.ST')) return res(chart(cur, rows, 'Europe/Stockholm'));
    if (url.includes('data-api.ecb.europa.eu') && url.includes(`D.${cur}.EUR`)) return res(ecbCsv(cur, ecb));
    return res('no', 404);
  }) as typeof fetch;

  it('substitueix el preu provisional per tot l\'històric de la borsa, en euros', async () => {
    // Preu provisional entrat el dia de la importació (valor de Trade Republic / unitats)
    await upsertNavs([{ isin: 'SE0012570448', date: '2026-12-01', nav: 0.2785, currency: 'EUR', name: 'OssDsign' }]);
    const s = await runNavAutoUpdate('admin', { now: new Date('2026-12-02T12:00:00Z'), fetchFn: fetchFn([['2025-01-02', 4.6], ['2026-12-01', 3.08]]) });
    const f = s.funds.find(x => x.isin === 'SE0012570448')!;
    expect(f.status).toBe('updated');
    expect(f.message).toMatch(/històric carregat/);
    const navs = await getNavs('SE0012570448');
    expect(navs.map(n => [n.date, n.nav, n.currency])).toEqual([['2025-01-02', 0.4, 'EUR'], ['2026-12-01', 0.28, 'EUR']]);
  });

  it('carrega l\'històric encara que no hi hagi cap preu desat', async () => {
    const s = await runNavAutoUpdate('admin', { now: new Date('2026-12-02T12:00:00Z'), fetchFn: fetchFn([['2025-01-02', 4.6], ['2026-12-01', 3.08]]) });
    expect(s.funds.find(x => x.isin === 'SE0012570448')!.status).toBe('updated');
    expect(await getNavs('SE0012570448')).toHaveLength(2);
  });

  it('treu el preu provisional posterior a l\'últim tancament de la font', async () => {
    // Provisional d'avui (la borsa encara no ha tancat): no pot quedar com a últim preu
    await upsertNavs([{ isin: 'SE0012570448', date: '2026-12-02', nav: 0.31, currency: 'EUR' }]);
    await runNavAutoUpdate('admin', { now: new Date('2026-12-02T12:00:00Z'), fetchFn: fetchFn([['2025-01-02', 4.6], ['2026-12-01', 3.08]]) });
    expect((await getNavs('SE0012570448')).map(n => n.date)).toEqual(['2025-01-02', '2026-12-01']);
  });

  it('un cop carregat, només afegeix els dies nous i comprova la continuïtat', async () => {
    await upsertNavs([
      { isin: 'SE0012570448', date: '2025-01-02', nav: 0.4, currency: 'EUR' },
      { isin: 'SE0012570448', date: '2026-12-01', nav: 0.28, currency: 'EUR' },
    ]);
    const s = await runNavAutoUpdate('admin', { now: new Date('2026-12-03T12:00:00Z'), fetchFn: fetchFn(
      [['2026-12-01', 3.08], ['2026-12-02', 3.3]], 'SEK', [['2026-12-01', 11], ['2026-12-02', 11]]) });
    const f = s.funds.find(x => x.isin === 'SE0012570448')!;
    expect(f.status).toBe('updated');
    expect(f.added).toBe(1);
    expect((await getNavs('SE0012570448')).at(-1)).toMatchObject({ date: '2026-12-02', nav: 0.3 });
  });
});

describe('canvi de moneda quan el BCE no respon (regressió 16/12/2026)', () => {
  const ctx = (fetchFn: typeof fetch): FeedContext => ({ since: '2026-12-01', today: '2026-12-16', fetchFn, timeoutMs: 50 });

  it('si el BCE no respon a temps, fa servir Frankfurter (canvis del BCE)', async () => {
    const fetchFn = (async (u: string | URL | Request) => {
      const url = String(u);
      if (url.includes('data-api.ecb.europa.eu')) return new Promise<Response>(() => {});
      if (url.includes('api.frankfurter.dev/v1/2026-12-10..2026-12-16') && url.includes('symbols=USD')) {
        return res(JSON.stringify({ base: 'EUR', rates: { '2026-12-11': { USD: 1.05 }, '2026-12-14': { USD: 1.06 } } }));
      }
      return res('no', 404);
    }) as typeof fetch;
    const r = await ecbRates(ctx(fetchFn), 'USD', '2026-12-10');
    expect([...r]).toEqual([['2026-12-11', 1.05], ['2026-12-14', 1.06]]);
  });

  it('demana Frankfurter per anys quan l\'històric és llarg', async () => {
    const urls: string[] = [];
    const fetchFn = (async (u: string | URL | Request) => {
      const url = String(u);
      if (url.includes('data-api.ecb.europa.eu')) return res('error', 503);
      urls.push(url);
      const d = url.match(/v1\/(\d{4}-\d{2}-\d{2})/)![1];
      return res(JSON.stringify({ rates: { [d]: { USD: 1.1 } } }));
    }) as typeof fetch;
    const r = await ecbRates(ctx(fetchFn), 'USD', '2025-06-02');
    expect(urls.map(u => u.match(/v1\/([^?]+)/)![1])).toEqual(['2025-06-02..2025-12-31', '2026-01-01..2026-12-16']);
    expect(r.size).toBe(2);
  });

  it('si tampoc respon Frankfurter, fa servir el tancament de Yahoo (EURUSD=X)', async () => {
    const fetchFn = (async (u: string | URL | Request) => {
      const url = String(u);
      if (url.includes('finance.yahoo.com') && url.includes(encodeURIComponent('EURUSD=X'))) {
        return res(chart('USD', [['2026-12-12', 1.051], ['2026-12-15', 1.062]], 'Europe/London'));
      }
      return res('error', 503);
    }) as typeof fetch;
    const r = await ecbRates(ctx(fetchFn), 'USD', '2026-12-10');
    expect(r.get('2026-12-15')).toBe(1.062);
  });

  it('si no respon cap font, l\'error diu què ha fallat a cada una', async () => {
    const fetchFn = (async () => res('error', 503)) as unknown as typeof fetch;
    await expect(ecbRates(ctx(fetchFn), 'USD', '2026-12-10')).rejects.toThrow(/BCE: .*503.*Frankfurter.*Yahoo/);
  });
});
