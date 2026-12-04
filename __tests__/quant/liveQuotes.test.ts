// Preu en directe de les accions (Yahoo) amb memòria curta i pla B (tancament desat).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  parseYahooMeta, getLiveQuotes, applyLiveQuotes, withLivePrices, liveSummary, isLiveStock,
  __resetLiveQuotes, CACHE_MS, MAX_PER_DAY, type LiveQuote,
} from '@/lib/liveQuotes';
import { withLivePoint, valuationSeries } from '@/lib/portfolioValuation';

// Dimecres 2 de desembre de 2026, 16:00 a Nova York (borsa oberta: 9:30–16:00 EST)
const OPEN_AT  = Date.parse('2026-12-02T18:00:00Z');
const CLOSED_AT = Date.parse('2026-12-02T22:00:00Z');   // després del tancament (post-market fins a les 01:00Z)
const REG = { start: Date.parse('2026-12-02T14:30:00Z') / 1000, end: Date.parse('2026-12-02T21:00:00Z') / 1000 };

const meta = (symbol: string, currency: string, price: number, time = OPEN_AT) => JSON.stringify({ chart: { error: null, result: [{ meta: {
  symbol, currency, regularMarketPrice: price, regularMarketTime: Math.floor(time / 1000), fullExchangeName: 'NasdaqGS',
  currentTradingPeriod: { pre: { start: REG.start - 19800, end: REG.start }, regular: REG, post: { start: REG.end, end: REG.end + 14400 } },
} }] } });

function fakeFetch(prices: Record<string, number | 'fail'>, calls: string[] = []) {
  return (async (url: string) => {
    const sym = decodeURIComponent(String(url).split('/chart/')[1].split('?')[0]);
    calls.push(sym);
    const p = prices[sym];
    if (p === undefined || p === 'fail') return new Response('error', { status: 500 });
    return new Response(meta(sym, sym.endsWith('=X') ? 'USD' : sym.endsWith('.ST') ? 'SEK' : 'USD', p));
  }) as unknown as typeof fetch;
}

beforeEach(() => __resetLiveQuotes());
afterEach(() => { delete process.env.LIVE_QUOTES; });

describe('parseYahooMeta', () => {
  it('llegeix preu, moneda, hora i si la borsa és oberta', () => {
    const q = parseYahooMeta(JSON.parse(meta('NVDA', 'USD', 150.57)), OPEN_AT);
    expect(q).toMatchObject({ symbol: 'NVDA', price: 150.57, currency: 'USD', marketState: 'open', time: OPEN_AT, exchange: 'NasdaqGS' });
    expect(parseYahooMeta(JSON.parse(meta('NVDA', 'USD', 150.57)), CLOSED_AT).marketState).toBe('post');
    expect(parseYahooMeta(JSON.parse(meta('NVDA', 'USD', 150.57)), CLOSED_AT + 6 * 3600_000).marketState).toBe('closed');
  });
  it('com Trade Republic: abans de l\'obertura dona l\'últim preu negociat (barres amb pre/post)', () => {
    const preAt = REG.start * 1000 - 3600_000;   // 1 h abans de l'obertura
    const j = JSON.parse(meta('NVDA', 'USD', 150.57, Date.parse('2026-12-01T21:00:00Z')));
    j.chart.result[0].timestamp = [preAt / 1000 - 120, preAt / 1000 - 60, preAt / 1000];
    j.chart.result[0].indicators = { quote: [{ close: [143.5, 143.81, null] }] };
    const q = parseYahooMeta(j, preAt);
    expect(q).toMatchObject({ price: 143.81, marketState: 'pre', time: preAt - 60_000 });
  });
  it('si les barres són més antigues que el preu de la sessió, mana el de la sessió', () => {
    const j = JSON.parse(meta('NVDA', 'USD', 150.57, OPEN_AT));
    j.chart.result[0].timestamp = [OPEN_AT / 1000 - 3600];
    j.chart.result[0].indicators = { quote: [{ close: [149] }] };
    expect(parseYahooMeta(j, OPEN_AT)).toMatchObject({ price: 150.57, time: OPEN_AT });
  });
  it('penics de Londres → lliures; error de Yahoo → excepció', () => {
    expect(parseYahooMeta(JSON.parse(meta('X.L', 'GBp', 1234)), OPEN_AT)).toMatchObject({ price: 12.34, currency: 'GBP' });
    expect(() => parseYahooMeta({ chart: { result: null, error: { description: 'No data found' } } })).toThrow(/No data found/);
  });
});

describe('getLiveQuotes', () => {
  it('només accions conegudes, passades a euros amb el canvi del moment', async () => {
    expect(isLiveStock('US67066G1040')).toBe(true);
    expect(isLiveStock('IE00B03HD191')).toBe(false);   // fons Vanguard: VL diari
    const q = await getLiveQuotes(['US67066G1040', 'IE00B03HD191'], fakeFetch({ NVDA: 150, 'EURUSD=X': 1.08 }), OPEN_AT);
    expect([...q.keys()]).toEqual(['US67066G1040']);
    expect(q.get('US67066G1040')).toMatchObject({ priceEur: 138.888889, price: 150, currency: 'USD', fxRate: 1.08, marketState: 'open' });
  });
  it('fa servir la memòria 60 s i no torna a trucar a Yahoo', async () => {
    const calls: string[] = [];
    const f = fakeFetch({ NVDA: 150, 'EURUSD=X': 1.08 }, calls);
    await getLiveQuotes(['US67066G1040'], f, OPEN_AT);
    await getLiveQuotes(['US67066G1040'], f, OPEN_AT + 30_000);
    expect(calls.filter(c => c === 'NVDA')).toHaveLength(1);
    await getLiveQuotes(['US67066G1040'], f, OPEN_AT + CACHE_MS + 1);
    expect(calls.filter(c => c === 'NVDA')).toHaveLength(2);
  });
  it('si Yahoo falla, cap cotització (la pantalla fa servir el tancament desat)', async () => {
    const q = await getLiveQuotes(['US67066G1040'], fakeFetch({ NVDA: 'fail' }), OPEN_AT);
    expect(q.size).toBe(0);
  });
  it('si Yahoo cau després d\'una bona lectura, es continua amb l\'última (fins a 15 min)', async () => {
    await getLiveQuotes(['US67066G1040'], fakeFetch({ NVDA: 150, 'EURUSD=X': 1.08 }), OPEN_AT);
    const q = await getLiveQuotes(['US67066G1040'], fakeFetch({ NVDA: 'fail', 'EURUSD=X': 'fail' }), OPEN_AT + CACHE_MS + 1);
    expect(q.get('US67066G1040')?.price).toBe(150);
  });
  it('amb Yahoo caigut, la lectura bona caduca als 15 min des de l\'última BONA (no des de l\'últim error)', async () => {
    await getLiveQuotes(['US67066G1040'], fakeFetch({ NVDA: 150, 'EURUSD=X': 1.08 }), OPEN_AT);
    const down = fakeFetch({ NVDA: 'fail', 'EURUSD=X': 'fail' });
    let t = OPEN_AT;
    for (let i = 0; i < 14; i++) { t += CACHE_MS + 1_000; expect((await getLiveQuotes(['US67066G1040'], down, t)).size).toBe(1); }
    t += 2 * (CACHE_MS + 1_000);   // > 15 min des de la lectura bona
    expect((await getLiveQuotes(['US67066G1040'], down, t)).size).toBe(0);
  });
  it('límit diari de peticions: en arribar-hi no es truca i es fa servir el tancament desat', async () => {
    let calls = 0;
    __resetLiveQuotes({
      name: 'Prova',
      async quote(symbol) { calls++; return { symbol, price: 100, currency: 'USD', time: OPEN_AT, marketState: 'open' }; },
      async fxPerEur() { calls++; return 1; },
    });
    const isins = ['US67066G1040', 'US0378331005', 'US5949181045'];   // 3 accions + 1 canvi = 4 lectures/min
    const midnight = Date.parse('2026-12-02T00:00:00Z');
    let last = new Map();
    for (let i = 0; i < 1000; i++) last = await getLiveQuotes(isins, fetch, midnight + i * (CACHE_MS + 1));
    expect(calls).toBe(MAX_PER_DAY);
    expect(last.size).toBe(0);
  });
  it('tíquer antic de reserva (Fiserv FISV|FI)', async () => {
    const q = await getLiveQuotes(['US3377381088'], fakeFetch({ FISV: 'fail', FI: 60, 'EURUSD=X': 1.2 }), OPEN_AT);
    expect(q.get('US3377381088')?.priceEur).toBe(50);
  });
  it('LIVE_QUOTES=off ho apaga', async () => {
    process.env.LIVE_QUOTES = 'off';
    expect((await getLiveQuotes(['US67066G1040'], fakeFetch({ NVDA: 150, 'EURUSD=X': 1.08 }), OPEN_AT)).size).toBe(0);
  });
});

const q = (isin: string, priceEur: number, time = new Date(OPEN_AT).toISOString()): LiveQuote =>
  ({ isin, symbol: 'X', priceEur, price: priceEur, currency: 'EUR', fxRate: null, time, marketState: 'open', source: 'Yahoo Finance' });

describe('applyLiveQuotes', () => {
  const h = (isin: string, currentPrice: number, extra = {}) => ({ assetIsin: isin, currency: 'EUR', currentPrice, priceLastUpdated: '2026-12-01', priceSource: 'manual', ...extra });
  it('posa el preu en directe i la data de Madrid; no toca els fons', () => {
    const { holdings, applied } = applyLiveQuotes([h('US67066G1040', 140), h('IE00B03HD191', 50)], new Map([['US67066G1040', q('US67066G1040', 141.5)]]));
    expect(holdings[0]).toMatchObject({ currentPrice: 141.5, priceLastUpdated: '2026-12-02' });
    expect(holdings[0].live?.priceEur).toBe(141.5);
    expect(holdings[1]).toMatchObject({ currentPrice: 50, priceLastUpdated: '2026-12-01' });
    expect(applied.size).toBe(1);
  });
  it('descarta salts de més del 50 % i posicions provisionals', () => {
    const quotes = new Map([['US67066G1040', q('US67066G1040', 300)], ['US0378331005', q('US0378331005', 200)]]);
    const { holdings, applied } = applyLiveQuotes([h('US67066G1040', 140), h('US0378331005', 190, { priceSource: 'pending' })], quotes);
    expect(holdings.map(x => x.currentPrice)).toEqual([140, 190]);
    expect(applied.size).toBe(0);
  });
  it('withLivePrices mai no trenca: amb error retorna la cartera igual', async () => {
    const p = { holdings: [h('US67066G1040', 140)] };
    const r = await withLivePrices(p, (async () => { throw new Error('xarxa'); }) as unknown as typeof fetch);
    expect(r.portfolio).toBe(p);
    expect(liveSummary(r.live)).toBeNull();
  });
});

describe('withLivePoint', () => {
  const holdings = [
    { id: 'a', assetIsin: 'US67066G1040', assetName: 'NVIDIA', quantity: 10, avgEntryPrice: 100, createdAt: '2026-11-02' },
    { id: 'b', assetIsin: 'LU0292109690', assetName: 'Nifty 50', quantity: 2, avgEntryPrice: 200, createdAt: '2026-11-02' },
  ];
  const navs = [
    { isin: 'US67066G1040', date: '2026-11-02', nav: 100, currency: 'EUR' }, { isin: 'US67066G1040', date: '2026-12-01', nav: 140, currency: 'EUR' },
    { isin: 'LU0292109690', date: '2026-11-02', nav: 200, currency: 'EUR' }, { isin: 'LU0292109690', date: '2026-12-01', nav: 240, currency: 'EUR' },
  ];
  it('afegeix el punt d\'avui: acció amb preu en directe + fons amb l\'últim VL', () => {
    const series = valuationSeries(holdings, [], navs, '2026-12-02');
    expect(series.points.at(-1)).toMatchObject({ date: '2026-12-01', value: 1880 });
    const out = withLivePoint(series, holdings, [], navs, new Map([['US67066G1040', q('US67066G1040', 150)]]));
    expect(out.points.at(-1)).toEqual({ date: '2026-12-02', value: 1980, invested: 1400 });
    expect(out.points).toHaveLength(series.points.length + 1);
  });
  it('substitueix un tancament desat del mateix dia', () => {
    const navs2 = [...navs, { isin: 'US67066G1040', date: '2026-12-02', nav: 145, currency: 'EUR' }];
    const series = valuationSeries(holdings, [], navs2, '2026-12-02');
    const out = withLivePoint(series, holdings, [], navs2, new Map([['US67066G1040', q('US67066G1040', 150)]]));
    expect(out.points.at(-1)).toMatchObject({ date: '2026-12-02', value: 1980 });
    expect(out.points.filter(p => p.date === '2026-12-02')).toHaveLength(1);
  });
});
