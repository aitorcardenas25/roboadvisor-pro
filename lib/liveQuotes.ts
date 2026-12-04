/**
 * Preu EN DIRECTE de les accions que els clients tenen al bròquer.
 *
 * Els fons tenen un sol valor liquidatiu al dia (lib/navFeeds.ts + tasca de les
 * 13:00) i no canvien aquí. Les accions, en canvi, es mouen mentre la borsa és
 * oberta: quan el client o l'admin obre la cartera, es demana l'última cotització
 * i es fa servir en lloc del tancament desat. No es desa res a la base de dades:
 * el preu oficial del dia continua sent el tancament que guarda la tasca diària.
 *
 * Font actual: Yahoo Finance (/v8/finance/chart, sense API oficial). Les seves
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
  price:       number;        // últim preu de la sessió normal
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
  /** Últim preu d'un tíquer. Ha de llançar error si no en té. */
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
  const m = (r?.result?.[0] as { meta?: Record<string, unknown> } | undefined)?.meta as {
    symbol?: string; currency?: string; regularMarketPrice?: number; regularMarketTime?: number;
    fullExchangeName?: string; exchangeName?: string;
    currentTradingPeriod?: Record<'pre' | 'regular' | 'post', { start: number; end: number } | undefined>;
  } | undefined;
  const raw = Number(m?.regularMarketPrice);
  if (!m?.currency || !Number.isFinite(raw) || raw <= 0) throw new Error('finance.yahoo.com: resposta sense preu');
  // Londres de vegades cotitza en penics (GBp)
  const pence = m.currency === 'GBp' || m.currency === 'GBX';
  const s = Math.floor(now / 1000);
  const p = m.currentTradingPeriod;
  const inside = (k: 'pre' | 'regular' | 'post') => !!p?.[k] && p[k]!.start < p[k]!.end && s >= p[k]!.start && s < p[k]!.end;
  const marketState: MarketState = inside('regular') ? 'open' : inside('pre') ? 'pre' : inside('post') ? 'post' : 'closed';
  return {
    symbol: m.symbol ?? '',
    price: pence ? raw / 100 : raw,
    currency: pence ? 'GBP' : m.currency.toUpperCase(),
    time: Number(m.regularMarketTime) > 0 ? Number(m.regularMarketTime) * 1000 : now,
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
      return parseYahooMeta(await getJson(fetchFn, `https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`), now);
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

interface Entry<T> { at: number; value?: T; error?: boolean; pending?: Promise<T> }
const quoteCache = new Map<string, Entry<RawQuote>>();
const fxCache    = new Map<string, Entry<number>>();

async function cached<T>(cache: Map<string, Entry<T>>, key: string, load: () => Promise<T>, now: number): Promise<T | null> {
  const e = cache.get(key);
  if (e?.pending) return e.pending.catch(() => null);
  if (e && now - e.at < CACHE_MS) return e.error ? (e.value ?? null) : e.value!;
  const pending = load();
  cache.set(key, { at: now, value: e?.value, pending });
  try {
    const value = await pending;
    cache.set(key, { at: now, value });
    return value;
  } catch {
    // Error: es recorda 60 s (no es torna a provar a cada visita) i, si hi ha
    // un valor recent d'abans, es continua fent servir.
    const keep = e?.value !== undefined && now - (e.at ?? 0) < STALE_OK_MS ? e.value : undefined;
    cache.set(key, { at: now, value: keep, error: true });
    return keep ?? null;
  }
}

/** Només per als tests. */
export function __resetLiveQuotes(provider: QuoteProvider = yahooProvider) {
  quoteCache.clear(); fxCache.clear(); PROVIDER = provider;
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
  await Promise.all(wanted.map(async isin => {
    const symbols = STOCK_SYMBOLS.get(isin)!;
    let q: RawQuote | null = null;
    for (const sym of symbols) {
      q = await cached(quoteCache, sym, () => PROVIDER.quote(sym, fetchFn, now), now);
      if (q) break;
    }
    if (!q) return;
    let fx: number | null = null;
    if (q.currency !== 'EUR') {
      fx = await cached(fxCache, q.currency, () => PROVIDER.fxPerEur(q!.currency, fetchFn, now), now);
      if (!fx || !(fx > 0)) return;
    }
    const priceEur = Math.round((fx ? q.price / fx : q.price) * 1e6) / 1e6;
    out.set(isin, {
      isin, symbol: q.symbol || symbols[0], priceEur, price: q.price, currency: q.currency, fxRate: fx,
      time: new Date(q.time).toISOString(), marketState: q.marketState, exchange: q.exchange, source: PROVIDER.name,
    });
  }));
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
export interface LiveSummary { source: string; count: number; latest: string; anyOpen: boolean; states: Record<string, MarketState> }

export function liveSummary(live: Map<string, LiveQuote>): LiveSummary | null {
  if (!live.size) return null;
  const qs = [...live.values()];
  return {
    source: qs[0].source,
    count: qs.length,
    latest: qs.map(q => q.time).sort().at(-1)!,
    anyOpen: qs.some(q => q.marketState === 'open'),
    states: Object.fromEntries(qs.map(q => [q.isin, q.marketState])),
  };
}
