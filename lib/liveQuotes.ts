/**
 * Preu EN DIRECTE de les accions que els clients tenen al bròquer.
 *
 * Els fons tenen un sol valor liquidatiu al dia (lib/navFeeds.ts + tasca de les
 * 13:00) i no canvien aquí. Les accions, en canvi, es mouen mentre la borsa és
 * oberta: quan el client o l'admin obre la cartera, es demana l'última cotització
 * i es fa servir en lloc del tancament desat. No es desa res a la base de dades:
 * el preu oficial del dia continua sent el tancament que guarda la tasca diària.
 *
 * Font actual: Yahoo Finance (/v8/finance/chart, sense API oficial). Com a Trade
 * Republic, es mostra l'últim preu negociat, també abans i després de la sessió. Les seves
 * condicions no permeten l'ús comercial: NOMÉS per a la beta gratuïta. Per
 * canviar a un proveïdor amb llicència n'hi ha prou d'escriure un altre
 * `QuoteProvider` i posar-lo a `PROVIDER` (la resta de l'app no canvia).
 *
 * Seguretat:
 *  - Memòria curta (60 s) per acció i per moneda: no es truca a Yahoo a cada clic.
 *  - Si Yahoo falla o tarda més de 4 s → es fa servir l'últim preu desat (tancament).
 *  - Un preu en directe que s'allunyi més d'un 50 % del preu desat es descarta
 *    (tíquer equivocat, dada absurda).
 *  - `LIVE_QUOTES=off` a Vercel ho apaga tot (torna als tancaments diaris).
 */
import { STOCK_SOURCES } from './navFeeds';

export type MarketState = 'open' | 'pre' | 'post' | 'closed';

/** Cotització tal com la dona la font, en la moneda de la borsa. */
export interface RawQuote {
  symbol:      string;
  price:       number;        // últim preu negociat (inclou abans/després de la sessió)
  currency:    string;        // moneda de cotització (USD, SEK, EUR...)
  time:        number;        // moment del preu (ms)
  marketState: MarketState;
  exchange?:   string;
}

/** Cotització passada a euros, la que es posa a la posició. */
export interface LiveQuote {
  isin:        string;
  symbol:      string;
  priceEur:    number;
  price:       number;        // en la moneda de cotització
  currency:    string;
  fxRate:      number | null; // unitats de `currency` per euro (null si ja és EUR)
  time:        string;        // ISO
  marketState: MarketState;
  exchange?:   string;
  source:      string;        // nom de la font (per a l'etiqueta de la pantalla)
}

export interface QuoteProvider {
  name: string;
  /** Últim preu negociat d'un tíquer (també fora de la sessió normal). Ha de llançar error si no en té. */
  quote(symbol: string, fetchFn: typeof fetch, now?: number): Promise<RawQuote>;
  /** Unitats de `currency` per 1 euro, al moment. */
  fxPerEur(currency: string, fetchFn: typeof fetch, now?: number): Promise<number>;
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const TIMEOUT_MS = 4_000;
export const CACHE_MS = 60_000;
/** Si Yahoo cau, una cotització en memòria de fins a 15 min encara és millor que el tancament. */
const STALE_OK_MS = 15 * 60_000;
const MAX_JUMP = 0.5;

/** Meta de Yahoo /v8/finance/chart → cotització. */
export function parseYahooMeta(json: unknown, now = Date.now()): RawQuote {
  const r = (json as { chart?: { result?: unknown[]; error?: { description?: string } | null } })?.chart;
  if (r?.error) throw new Error(`finance.yahoo.com: ${r.error.description ?? 'error'}`);
  const res0 = r?.result?.[0] as { meta?: Record<string, unknown>; timestamp?: number[]; indicators?: { quote?: { close?: (number | null)[] }[] } } | undefined;
  const m = res0?.meta as {
    symbol?: string; currency?: string; regularMarketPrice?: number; regularMarketTime?: number;
    fullExchangeName?: string; exchangeName?: string;
    currentTradingPeriod?: Record<'pre' | 'regular' | 'post', { start: number; end: number } | undefined>;
  } | undefined;
  // Com Trade Republic: l'últim preu negociat, també abans i després de la
  // sessió normal (barres d'1 minut amb includePrePost). Sense barres (cap de
  // setmana, borsa sense horari estès) → preu de la sessió normal.
  const ts = res0?.timestamp ?? [];
  const closes = res0?.indicators?.quote?.[0]?.close ?? [];
  let i = Math.min(ts.length, closes.length) - 1;
  while (i >= 0 && !(Number(closes[i]) > 0)) i--;
  const regTime = Number(m?.regularMarketTime) > 0 ? Number(m!.regularMarketTime) * 1000 : 0;
  const useBar = i >= 0 && ts[i] * 1000 >= regTime;
  const raw = useBar ? Number(closes[i]) : Number(m?.regularMarketPrice);
  if (!m?.currency || !Number.isFinite(raw) || raw <= 0) throw new Error('finance.yahoo.com: resposta sense preu');
  // Londres de vegades cotitza en penics (GBp)
  const pence = m.currency === 'GBp' || m.currency === 'GBX';
  const s = Math.floor(now / 1000);
  const p = m.currentTradingPeriod;
  const inside = (k: 'pre' | 'regular' | 'post') => !!p?.[k] && p[k]!.start < p[k]!.end && s >= p[k]!.start && s < p[k]!.end;
  const marketState: MarketState = inside('regular') ? 'open' : inside('pre') ? 'pre' : inside('post') ? 'post' : 'closed';
  return {
    symbol: m.symbol ?? '',
    price: Math.round((pence ? raw / 100 : raw) * 1e6) / 1e6,
    currency: pence ? 'GBP' : m.currency.toUpperCase(),
    time: useBar ? ts[i] * 1000 : regTime || now,
    marketState,
    exchange: m.fullExchangeName ?? m.exchangeName,
  };
}

async function getJson(fetchFn: typeof fetch, url: string): Promise<unknown> {
  const res = await fetchFn(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' });
  if (!res.ok) throw new Error(`${new URL(url).host} ha respost ${res.status}`);
  return res.json();
}

async function yahooChart(symbol: string, fetchFn: typeof fetch, now = Date.now()): Promise<RawQuote> {
  let last: unknown;
  for (const host of ['query2', 'query1']) {
    try {
      return parseYahooMeta(await getJson(fetchFn, `https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1m&range=1d&includePrePost=true`), now);
    } catch (e) { last = e; }
  }
  throw last instanceof Error ? last : new Error('finance.yahoo.com: sense resposta');
}

export const yahooProvider: QuoteProvider = {
  name: 'Yahoo Finance',
  quote: yahooChart,
  async fxPerEur(currency, fetchFn, now) {
    const q = await yahooChart(`EUR${currency}=X`, fetchFn, now);
    return q.price;
  },
};

/** Proveïdor actiu. Per canviar de font (amb llicència), canviar només aquesta línia. */
let PROVIDER: QuoteProvider = yahooProvider;

export function liveQuotesEnabled(): boolean {
  return (process.env.LIVE_QUOTES ?? '').toLowerCase() !== 'off';
}

// ─── Memòria curta (per instància del servidor) ───────────────────────────────

interface Entry<T> {
  at:       number;        // últim intent (èxit o error): marca la memòria de 60 s
  okAt?:    number;        // última lectura BONA: marca el límit de 15 min si després falla
  value?:   T;
  error?:   boolean;
  pending?: Promise<T>;
}
const quoteCache = new Map<string, Entry<RawQuote>>();
const fxCache    = new Map<string, Entry<number>>();

/**
 * Límit propi de peticions a la font (per instància del servidor): com a molt
 * MAX_PER_MIN lectures per minut i MAX_PER_DAY per dia. Si s'arriba al límit no
 * es truca: es fa servir la memòria o el tancament desat.
 */
export const MAX_PER_MIN = 60;
export const MAX_PER_DAY = 3_000;
const budget = { minute: 0, minuteStart: 0, day: 0, dayKey: '' };

function takeBudget(now: number): boolean {
  const dayKey = new Date(now).toISOString().slice(0, 10);
  if (budget.dayKey !== dayKey) { budget.dayKey = dayKey; budget.day = 0; }
  if (now - budget.minuteStart >= 60_000) { budget.minuteStart = now; budget.minute = 0; }
  if (budget.minute >= MAX_PER_MIN || budget.day >= MAX_PER_DAY) return false;
  budget.minute++; budget.day++;
  return true;
}

/** Valor bo encara utilitzable (llegit fa menys de 15 min). */
const fresh = <T>(e: Entry<T> | undefined, now: number): T | null =>
  e?.value !== undefined && e.okAt !== undefined && now - e.okAt < STALE_OK_MS ? e.value : null;

async function cached<T>(cache: Map<string, Entry<T>>, key: string, load: () => Promise<T>, now: number): Promise<T | null> {
  const e = cache.get(key);
  if (e?.pending) return e.pending.catch(() => fresh(e, now));
  if (e && now - e.at < CACHE_MS) return e.error ? fresh(e, now) : e.value!;
  if (!takeBudget(now)) {
    console.warn(`[liveQuotes] ${PROVIDER.name} ${key}: límit de peticions assolit → memòria o tancament desat`);
    return fresh(e, now);
  }
  const pending = load();
  cache.set(key, { ...e, at: now, pending });
  try {
    const value = await pending;
    cache.set(key, { at: now, okAt: now, value });
    return value;
  } catch (err) {
    // Error: es recorda 60 s (no es torna a provar a cada visita). La lectura
    // bona anterior només es fa servir si té menys de 15 min (comptats des de
    // l'última lectura BONA, no des de l'últim error).
    const keep = fresh(e, now);
    cache.set(key, { at: now, okAt: e?.okAt, value: e?.value, error: true });
    console.warn(`[liveQuotes] ${PROVIDER.name} ${key}: error (${err instanceof Error ? err.message : err}) → ${keep !== null ? 'última lectura bona' : 'tancament desat'}`);
    return keep;
  }
}

/** Només per als tests. */
export function __resetLiveQuotes(provider: QuoteProvider = yahooProvider) {
  quoteCache.clear(); fxCache.clear(); PROVIDER = provider;
  Object.assign(budget, { minute: 0, minuteStart: 0, day: 0, dayKey: '' });
}

// ─── API ──────────────────────────────────────────────────────────────────────

/** Tíquers de cada ISIN d'acció (el primer de la llista; la resta són antics). */
const STOCK_SYMBOLS = new Map(
  STOCK_SOURCES.filter(s => s.provider === 'yahoo').map(s => [s.isin.toUpperCase(), s.key.split('|')]),
);

export function isLiveStock(isin: string | undefined | null): boolean {
  return !!isin && STOCK_SYMBOLS.has(isin.toUpperCase());
}

/**
 * Cotització en euros de cada acció de la llista (les que no són accions o no
 * tenen preu ara mateix no hi surten: la pantalla fa servir el preu desat).
 */
export async function getLiveQuotes(isins: string[], fetchFn: typeof fetch = fetch, now = Date.now()): Promise<Map<string, LiveQuote>> {
  const out = new Map<string, LiveQuote>();
  if (!liveQuotesEnabled()) return out;
  const wanted = [...new Set(isins.map(i => i.toUpperCase()))].filter(i => STOCK_SYMBOLS.has(i));
  const missed: string[] = [];
  await Promise.all(wanted.map(async isin => {
    const symbols = STOCK_SYMBOLS.get(isin)!;
    let q: RawQuote | null = null;
    for (const sym of symbols) {
      q = await cached(quoteCache, sym, () => PROVIDER.quote(sym, fetchFn, now), now);
      if (q) break;
    }
    if (!q) { missed.push(isin); return; }
    let fx: number | null = null;
    if (q.currency !== 'EUR') {
      fx = await cached(fxCache, q.currency, () => PROVIDER.fxPerEur(q!.currency, fetchFn, now), now);
      if (!fx || !(fx > 0)) { missed.push(isin); return; }
    }
    const priceEur = Math.round((fx ? q.price / fx : q.price) * 1e6) / 1e6;
    out.set(isin, {
      isin, symbol: q.symbol || symbols[0], priceEur, price: q.price, currency: q.currency, fxRate: fx,
      time: new Date(q.time).toISOString(), marketState: q.marketState, exchange: q.exchange, source: PROVIDER.name,
    });
  }));
  // Traça de la font de cada preu (auditabilitat): directe vs tancament desat
  if (wanted.length) console.info(`[liveQuotes] font=${PROVIDER.name} directe=${out.size} tancament-desat=${missed.length}${missed.length ? ` (${missed.join(',')})` : ''}`);
  return out;
}

// ─── Aplicar a la cartera ─────────────────────────────────────────────────────

interface HoldingLike { assetIsin?: string; currency?: string; currentPrice: number; priceLastUpdated: string; priceSource?: string }

/** Dia (aaaa-mm-dd) a Madrid d'un instant. */
export const madridDate = (iso: string | number | Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

/**
 * Posa el preu en directe a les posicions d'accions en EUR (sense tocar la base
 * de dades). Es descarta si s'allunya més d'un 50 % del preu desat o si la
 * posició encara és provisional. Retorna les cotitzacions aplicades per ISIN.
 */
export function applyLiveQuotes<H extends HoldingLike>(holdings: H[], quotes: Map<string, LiveQuote>): { holdings: (H & { live?: LiveQuote })[]; applied: Map<string, LiveQuote> } {
  const applied = new Map<string, LiveQuote>();
  const out = holdings.map(h => {
    const q = quotes.get((h.assetIsin ?? '').toUpperCase());
    if (!q || (h.currency || 'EUR').toUpperCase() !== 'EUR' || h.priceSource === 'pending') return h;
    if (h.currentPrice > 0 && Math.abs(q.priceEur / h.currentPrice - 1) > MAX_JUMP) return h;
    applied.set(q.isin, q);
    return { ...h, currentPrice: q.priceEur, priceLastUpdated: madridDate(q.time), live: q };
  });
  return { holdings: out, applied };
}

/**
 * Cartera amb preus en directe per a les accions. Si no n'hi ha cap (o falla
 * tot), retorna la cartera tal com era: mai no trenca la pantalla.
 */
export async function withLivePrices<P extends { holdings: HoldingLike[] }>(portfolio: P, fetchFn: typeof fetch = fetch): Promise<{ portfolio: P; live: Map<string, LiveQuote> }> {
  try {
    const isins = portfolio.holdings.filter(h => isLiveStock(h.assetIsin)).map(h => h.assetIsin!);
    if (!isins.length) return { portfolio, live: new Map() };
    const quotes = await getLiveQuotes(isins, fetchFn);
    const { holdings, applied } = applyLiveQuotes(portfolio.holdings, quotes);
    return applied.size ? { portfolio: { ...portfolio, holdings }, live: applied } : { portfolio, live: applied };
  } catch (err) {
    console.error('[liveQuotes]', err instanceof Error ? err.message : err);
    return { portfolio, live: new Map() };
  }
}

/** Resum per a la pantalla: hora de l'últim preu i si alguna borsa és oberta. */
/** anyOpen: alguna borsa negocia ara (sessió normal o abans/després); regularOpen: alguna en sessió normal. */
export interface LiveSummary { source: string; count: number; latest: string; anyOpen: boolean; regularOpen: boolean; states: Record<string, MarketState> }

export function liveSummary(live: Map<string, LiveQuote>): LiveSummary | null {
  if (!live.size) return null;
  const qs = [...live.values()];
  return {
    source: qs[0].source,
    count: qs.length,
    latest: qs.map(q => q.time).sort().at(-1)!,
    anyOpen: qs.some(q => q.marketState !== 'closed'),
    regularOpen: qs.some(q => q.marketState === 'open'),
    states: Object.fromEntries(qs.map(q => [q.isin, q.marketState])),
  };
}
