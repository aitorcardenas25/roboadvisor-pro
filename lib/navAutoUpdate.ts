// lib/navAutoUpdate.ts — actualització diària dels preus dels fons (13:00 a Madrid).
//
// Per a cada fons amb preus a l'app: llegeix la font oficial (lib/navFeeds.ts),
// desa els dies nous a fund_navs, passa l'últim preu a les posicions dels
// clients i deixa un resum a l'audit log perquè l'admin vegi què ha fallat.

import { getDb } from './supabase';
import { logAuditEventAndWait, getAuditLog } from './auditLog';
import { lookupIsin } from './fundUniverse';
import { deleteNavs, getMonthEndNavs, getNavs, upsertNavs } from './fundNavs';
import { syncHoldingsToNavs } from './clientPortfolios';
import type { NavPoint } from './navMath';
import { updateBtcPrices, type CryptoUpdate } from './cryptoPrices';
import {
  MANUAL_ONLY, NAV_SOURCES, STOCK_SOURCES, PROVIDER_LABEL, ecbRates, fetchFeed, toEur,
  type FeedContext, type FeedDistribution, type FeedPoint, type FeedSource,
} from './navFeeds';

export type FundUpdateStatus = 'updated' | 'up_to_date' | 'stale' | 'failed' | 'manual';

export interface FundUpdate {
  isin:      string;
  name:      string;
  status:    FundUpdateStatus;
  source:    string;
  added:     number;         // dies nous desats
  lastDate:  string | null;  // últim preu desat després de l'execució
  message?:  string;
}

export interface AutoUpdateSummary {
  startedAt:  string;
  finishedAt: string;
  trigger:    'cron' | 'admin';
  today:      string;
  funds:      FundUpdate[];
  counts:     Record<FundUpdateStatus, number>;
  holdingsUpdated: number;
  /** Preu diari del bitcoin (només per valorar el que declaren els clients). Absent en execucions antigues. */
  crypto?:    CryptoUpdate[];
}

/** Dies sense preu nou a partir dels quals un fons es considera endarrerit (dies laborables). */
export const STALE_WORKDAYS = 3;
/** Variació màxima acceptada entre dos preus seguits: més és gairebé segur una classe equivocada. */
const MAX_DAILY_JUMP = 0.15;
/** Una acció sola sí que pot moure's un 15-40 % en un dia (resultats, notícies): el límit és més ample. */
const MAX_DAILY_JUMP_STOCK = 0.6;
const STOCK_ISINS = new Set(STOCK_SOURCES.map(s => s.isin));
/** Diferència màxima entre la font i el preu desat el mateix dia (arrodoniments, canvi del BCE). */
const MATCH_TOLERANCE = 0.005;
const LOOKBACK_DAYS = 21;
const CONCURRENCY = 6;
/**
 * Temps màxim per llegir les fonts. Vercel talla la funció als 300 s
 * (maxDuration) i, si la talla, no queda cap resum ni s'envia l'avís: per això
 * es para abans i els fons que no s'han pogut provar surten com a fallats.
 */
export const RUN_BUDGET_MS = 200_000;

export const madridToday = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

const addDays = (d: string, n: number) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);

/** Diumenge de Pasqua (algorisme de Meeus/Jones/Butcher, calendari gregorià). */
export function easterSunday(year: number): string {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Dies que el sistema de pagaments TARGET2 de l'euro tanca (BCE): 1 de gener,
 * Divendres Sant, Dilluns de Pasqua, 1 de maig, 25 i 26 de desembre. Gairebé
 * cap fons europeu publica valor liquidatiu aquests dies.
 * Per què (29/12/2026): l'avís de preus comptava Nadal i Sant Esteve com a dies
 * laborables i va marcar 12 fons com a "no publicats" quan només anaven 1-2
 * dies de mercat endarrerits, com sempre.
 */
export function isMarketHoliday(d: string): boolean {
  const md = d.slice(5);
  if (md === '01-01' || md === '05-01' || md === '12-25' || md === '12-26') return true;
  const easter = easterSunday(Number(d.slice(0, 4)));
  return d === addDays(easter, -2) || d === addDays(easter, 1);
}

/** Dies laborables de mercat entre dues dates (sense comptar la primera; ni caps de setmana ni festius TARGET2). */
export function workdaysAfter(from: string, to: string): number {
  let n = 0;
  for (let d = addDays(from, 1); d <= to; d = addDays(d, 1)) {
    const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (wd !== 0 && wd !== 6 && !isMarketHoliday(d)) n++;
  }
  return n;
}

/** Dies laborables que pot anar endarrerit un fons abans d'avisar (per defecte STALE_WORKDAYS). */
export const staleLimit = (src?: Pick<FeedSource, 'staleAfterWorkdays'>) => src?.staleAfterWorkdays ?? STALE_WORKDAYS;

/** Últim preu desat de cada ISIN (amb la data, el valor i la moneda). */
async function lastStored(): Promise<Map<string, NavPoint>> {
  const out = new Map<string, NavPoint>();
  for (const p of await getMonthEndNavs()) out.set(p.isin, p);   // ordenat per ISIN i data: l'últim és el més recent
  return out;
}

/**
 * Factors per ajustar l'històric d'una classe de distribució: el dia que el
 * fons descompta un dividend, tots els preus anteriors es multipliquen per
 * P_ex / (P_ex + D), com es va fer amb l'històric (vegeu cobertura-historics.md).
 */
export function distributionFactors(dists: FeedDistribution[], rawPoints: FeedPoint[], after: string): { exDate: string; factor: number }[] {
  const out: { exDate: string; factor: number }[] = [];
  for (const d of dists) {
    if (d.exDate <= after) continue;
    const pEx = rawPoints.find(p => p.date === d.exDate && p.currency === d.currency);
    if (!pEx) continue;   // encara no tenim el preu del dia ex-dividend
    out.push({ exDate: d.exDate, factor: pEx.nav / (pEx.nav + d.amount) });
  }
  return out.sort((a, b) => a.exDate.localeCompare(b.exDate));
}

/**
 * Aplica un factor de dividend als preus desats anteriors al dia ex-dividend.
 * És idempotent: compara l'últim preu desat abans d'aquell dia amb el preu
 * sense ajustar de la font. Si encara coincideixen, s'ajusta; si ja coincideix
 * amb el preu ajustat (una altra execució ja ho ha fet), no es torna a aplicar.
 */
export async function applyDistributionAdjustment(
  isin: string, exDate: string, factor: number, rawStored: Map<string, number>,
): Promise<'applied' | 'already'> {
  const before = (await getNavs(isin)).filter(p => p.date < exDate);
  if (!before.length) return 'already';
  const ref = [...before].reverse().find(p => rawStored.has(p.date));
  if (!ref) throw new Error(`no es pot comprovar l'ajust pel dividend del ${exDate}: la font no dona preus dels dies anteriors`);
  const raw = rawStored.get(ref.date)!;
  if (Math.abs(ref.nav / (raw * factor) - 1) <= MATCH_TOLERANCE / 5) return 'already';
  if (Math.abs(ref.nav / raw - 1) > MATCH_TOLERANCE) {
    throw new Error(`el preu desat del ${ref.date} no coincideix amb la font; no s'ha ajustat el dividend del ${exDate}`);
  }
  await upsertNavs(before.map(p => ({ ...p, nav: Math.round(p.nav * factor * 1e6) / 1e6 })));
  return 'applied';
}

/**
 * Accions i ETF amb `historyFrom`: si els preus desats comencen més tard (p. ex.
 * només el preu provisional del dia que es va importar la cartera), cal carregar
 * tota la sèrie de la font des d'aquell dia i substituir els provisionals.
 */
export function needsBackfill(src: FeedSource, firstStored: string | null): boolean {
  if (!src.historyFrom) return false;
  if (!firstStored) return true;
  return workdaysAfter(src.historyFrom, firstStored) > STALE_WORKDAYS;
}

async function firstStoredDate(isin: string): Promise<string | null> {
  return (await getNavs(isin))[0]?.date ?? null;
}

type Rates = (currency: string) => Promise<Map<string, number>>;

/** Passa a EUR (canvi del BCE) els preus d'una font que no cotitza en la moneda desada. */
/** Dilluns a divendres (els fons i les borses no publiquen preu el cap de setmana). */
function isWeekday(iso: string): boolean {
  const d = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return d !== 0 && d !== 6;
}

async function convert(pts: FeedPoint[], storedCurrency: string, rates: Rates): Promise<FeedPoint[]> {
  if (!pts.some(p => p.currency !== storedCurrency)) return pts;
  if (storedCurrency !== 'EUR') {
    throw new Error(`la font dona preus en ${pts.find(p => p.currency !== storedCurrency)!.currency} i a l'app el fons és en ${storedCurrency}`);
  }
  const out: FeedPoint[] = [];
  for (const p of pts) {
    const v = p.currency === 'EUR' ? p : toEur(p, await rates(p.currency));
    if (!v) throw new Error(`falta el canvi del BCE per passar el preu de ${p.currency} a euros (${p.date})`);
    out.push(v);
  }
  return out;
}

async function updateOne(
  src: FeedSource, ctx: FeedContext, last: NavPoint | undefined, rates: Rates, backfill = false,
): Promise<{ update: FundUpdate; latest?: NavPoint }> {
  const name = lookupIsin(src.isin)?.name ?? last?.name ?? src.isin;
  const base = { isin: src.isin, name, source: PROVIDER_LABEL[src.provider], added: 0, lastDate: last?.date ?? null };
  // Càrrega de l'històric: es tornen a desar tots els dies (els preus provisionals es substitueixen)
  const after = backfill ? '0000-00-00' : (last?.date ?? '0000-00-00');
  try {
    const feed = await fetchFeed(src, ctx);
    const storedCurrency = backfill ? 'EUR' : (last?.currency ?? 'EUR');
    let pts = await convert(feed.points.filter(p => p.date > after), storedCurrency, rates);
    // Control de qualitat 1: el preu de la font el dia de l'últim preu desat ha de
    // coincidir amb el desat (mateixa classe i moneda). Si no, no es desa res.
    // (no s'aplica quan es carrega l'històric: el preu desat era provisional)
    if (last && !backfill) {
      const same = feed.points.find(p => p.date === last.date);
      if (same) {
        let v: FeedPoint | null = same;
        if (same.currency !== storedCurrency && storedCurrency === 'EUR') v = toEur(same, await rates(same.currency));
        if (v && Math.abs(v.nav / last.nav - 1) > MATCH_TOLERANCE) {
          throw new Error(`el preu de la font del ${last.date} (${v.nav} ${v.currency}) no coincideix amb el desat (${last.nav} ${storedCurrency}); pot ser una altra classe del fons`);
        }
      }
    }
    // Forats: dies dins la finestra que la font ja publica però que no es van desar
    // perquè la font anava endarrerida aquell dia (Yahoo, Cobas…). Només s'hi
    // afegeixen els dies que falten; els desats no es toquen (poden estar ajustats).
    let gapsAdded = 0;
    if (last && !backfill && !src.adjustDistributions) {
      const stored = await getNavs(src.isin, ctx.since);
      const have = new Set(stored.map(p => p.date));
      const cand = feed.points.filter(p => p.date >= ctx.since && p.date < last.date && !have.has(p.date) && isWeekday(p.date));
      if (cand.length) {
        // Cada dia nou es compara amb els preus del dia anterior i del següent (desats o
        // ja acceptats), amb el mateix límit de salt diari que els dies nous.
        const maxJump = STOCK_ISINS.has(src.isin) ? MAX_DAILY_JUMP_STOCK : MAX_DAILY_JUMP;
        const known = stored.map(p => ({ date: p.date, nav: p.nav }));
        const gaps: FeedPoint[] = [];
        for (const p of (await convert(cand, storedCurrency, rates)).sort((a, b) => a.date.localeCompare(b.date))) {
          const prev = [...known, ...gaps].filter(k => k.date < p.date).sort((a, b) => b.date.localeCompare(a.date))[0];
          const next = known.filter(k => k.date > p.date).sort((a, b) => a.date.localeCompare(b.date))[0];
          const ok = [prev, next].every(k => !k || Math.abs(p.nav / k.nav - 1) <= maxJump);
          if (ok) gaps.push(p);
        }
        if (gaps.length) await upsertNavs(gaps.map(p => ({ isin: src.isin, date: p.date, nav: p.nav, currency: p.currency, name })));
        gapsAdded = gaps.length;
      }
    }
    // Control de qualitat 2: un salt de més del 15 % d'un dia per l'altre no es desa
    let prev = backfill ? undefined : last?.nav;
    // Accions: marge ampli (poden pujar o baixar molt en un dia). Fons (també els de Yahoo): 15 %.
    const maxJump = STOCK_ISINS.has(src.isin) ? MAX_DAILY_JUMP_STOCK : MAX_DAILY_JUMP;
    for (const p of pts) {
      if (prev && Math.abs(p.nav / prev - 1) > maxJump) {
        const factors = src.adjustDistributions ? distributionFactors(feed.distributions ?? [], feed.points, after) : [];
        if (!factors.length) throw new Error(`el preu del ${p.date} (${p.nav}) canvia més d'un ${maxJump * 100} % respecte de l'anterior (${prev}); no s'ha desat`);
      }
      prev = p.nav;
    }
    if (!pts.length) {
      const latestSeen = feed.points.at(-1)?.date ?? last?.date ?? null;
      const stale = !latestSeen || workdaysAfter(latestSeen, ctx.today) > staleLimit(src);
      return { update: { ...base, added: gapsAdded, status: stale ? 'stale' : 'up_to_date',
        ...(stale ? { message: latestSeen ? `la gestora encara no ha publicat preus posteriors al ${latestSeen}` : 'la font no ha retornat cap preu' } : {}) } };
    }
    // Classes de distribució: ajustar l'històric pels dividends nous
    if (src.adjustDistributions && last) {
      // Preus sense ajustar de la font, en la moneda desada (per saber si ja s'ha ajustat)
      const r = feed.points.some(p => p.currency === 'USD' && storedCurrency === 'EUR') ? await rates('USD') : null;
      const rawStored = new Map<string, number>();
      for (const p of feed.points) {
        const v = p.currency === storedCurrency ? p : (r && p.currency === 'USD' ? toEur(p, r) : null);
        if (v) rawStored.set(p.date, v.nav);
      }
      for (const f of distributionFactors(feed.distributions ?? [], feed.points, after)) {
        await applyDistributionAdjustment(src.isin, f.exDate, f.factor, rawStored);
        pts = pts.map(p => p.date < f.exDate ? { ...p, nav: Math.round(p.nav * f.factor * 1e6) / 1e6 } : p);
      }
    }
    const rows: NavPoint[] = pts.map(p => ({ isin: src.isin, date: p.date, nav: p.nav, currency: p.currency, name }));
    await upsertNavs(rows);
    const latest = rows.at(-1)!;
    // Càrrega de l'històric: un preu provisional posterior a l'últim de la font
    // (p. ex. entrat avui abans del tancament de la borsa) es treu; si no, quedaria
    // com a "últim preu" i el control de continuïtat rebutjaria el tancament real.
    if (backfill) {
      for (const p of await getNavs(src.isin, addDays(latest.date, 1))) await deleteNavs(src.isin, p.date);
    }
    const stale = workdaysAfter(latest.date, ctx.today) > staleLimit(src);
    return {
      update: { ...base, status: stale ? 'stale' : 'updated', added: rows.length + gapsAdded, lastDate: latest.date,
        ...(stale ? { message: `l'últim preu publicat és del ${latest.date}` }
          : backfill ? { message: `històric carregat des del ${rows[0].date} (${rows.length} dies)` } : {}) },
      latest,
    };
  } catch (err) {
    return { update: { ...base, status: 'failed', message: err instanceof Error ? err.message : String(err) } };
  }
}

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

/** Executa l'actualització de tots els fons. */
/**
 * Ordre d'execució: alterna les gestores (Vanguard, iShares, Bestinver, …) en
 * lloc d'anar-les fent en bloc, perquè una web lenta no ocupi tots els torns.
 */
export function interleaveByProvider(sources: FeedSource[]): FeedSource[] {
  const groups = new Map<string, FeedSource[]>();
  for (const s of sources) groups.set(s.provider, [...(groups.get(s.provider) ?? []), s]);
  const lists = [...groups.values()];
  const out: FeedSource[] = [];
  for (let i = 0; out.length < sources.length; i++) for (const l of lists) if (l[i]) out.push(l[i]);
  return out;
}

export async function runNavAutoUpdate(
  trigger: 'cron' | 'admin',
  opts: { fetchFn?: typeof fetch; now?: Date; budgetMs?: number; timeoutMs?: number } = {},
): Promise<AutoUpdateSummary> {
  const startedAt = (opts.now ?? new Date()).toISOString();
  const today = madridToday(opts.now);
  const deadline = Date.now() + (opts.budgetMs ?? RUN_BUDGET_MS);
  const stored = await lastStored();
  const ctx: FeedContext = {
    since: addDays(today, -LOOKBACK_DAYS), today, fetchFn: opts.fetchFn,
    cache: new Map(), slowHosts: new Map(), deadline, timeoutMs: opts.timeoutMs,
  };
  // Canvis del BCE des del primer dia que pot fer falta (el fons més endarrerit), amb marge
  const earliest = [...stored.values()].reduce((m, p) => (p.date < m ? p.date : m), ctx.since);
  const firstHistory = NAV_SOURCES.reduce((m, s) => (s.historyFrom && s.historyFrom < m ? s.historyFrom : m), earliest);
  const ratesP = new Map<string, Promise<Map<string, number>>>();
  const rates: Rates = (cur) => {
    let p = ratesP.get(cur);
    if (!p) {
      p = ecbRates(ctx, cur, addDays(firstHistory < ctx.since ? firstHistory : ctx.since, -10));
      p.catch(() => ratesP.delete(cur));
      ratesP.set(cur, p);
    }
    return p;
  };

  // Fons a actualitzar: els que tenen font i ja tenen l'històric carregat (un fons
  // nou s'ha de carregar primer amb l'històric complet des de «Preus dels fons»).
  // Les accions i ETF dels clients (amb `historyFrom`) carreguen soles l'històric,
  // encara que no tinguin cap preu desat (la importació de l'Excel no en crea).
  const todo = interleaveByProvider(NAV_SOURCES.filter(src => stored.has(src.isin) || !!src.historyFrom));
  const results = await pool(todo, CONCURRENCY, async src => {
    const last = stored.get(src.isin);
    if (Date.now() >= deadline) {
      return { update: {
        isin: src.isin, name: lookupIsin(src.isin)?.name ?? last?.name ?? src.isin, source: PROVIDER_LABEL[src.provider],
        added: 0, lastDate: last?.date ?? null, status: 'failed' as const,
        message: 'no s\'ha arribat a provar: s\'ha acabat el temps de l\'actualització (altres webs han anat lentes)',
      } };
    }
    const backfill = src.historyFrom ? needsBackfill(src, await firstStoredDate(src.isin)) : false;
    const since = backfill ? src.historyFrom! : last ? (last.date < ctx.since ? last.date : ctx.since) : ctx.since;
    return updateOne(src, { ...ctx, since }, last, rates, backfill);
  });
  const order = new Map(NAV_SOURCES.map((x, i) => [x.isin, i]));
  const funds = results.map(r => r.update).sort((a, b) => (order.get(a.isin) ?? 0) - (order.get(b.isin) ?? 0));
  // Bitcoin: independent dels fons (si falla no n'atura cap)
  const crypto = [await updateBtcPrices({ fetchFn: opts.fetchFn, now: opts.now })];

  // Fons amb preus a l'app sense font automàtica: cal entrar-los a mà
  const auto = new Set(NAV_SOURCES.map(s => s.isin));
  for (const [isin, last] of stored) {
    if (auto.has(isin)) continue;
    const behind = workdaysAfter(last.date, today);
    funds.push({
      isin, name: lookupIsin(isin)?.name ?? last.name ?? isin, status: 'manual', source: 'entrada a mà', added: 0,
      lastDate: last.date,
      message: `${MANUAL_ONLY[isin] ?? 'no hi ha cap font automàtica per a aquest fons'}${behind > STALE_WORKDAYS ? ` (últim preu: ${last.date})` : ''}`,
    });
  }

  const latest = results.map(r => r.latest).filter((x): x is NavPoint => !!x);
  const holdingsUpdated = latest.length
    ? await syncHoldingsToNavs(latest.map(l => ({ isin: l.isin, date: l.date, nav: l.nav, currency: l.currency }))).catch(err => {
        console.error('[navAutoUpdate] no s\'han pogut actualitzar les posicions:', err instanceof Error ? err.message : err);
        return 0;
      })
    : 0;

  const counts = { updated: 0, up_to_date: 0, stale: 0, failed: 0, manual: 0 } as Record<FundUpdateStatus, number>;
  for (const f of funds) counts[f.status]++;
  const summary: AutoUpdateSummary = { startedAt, finishedAt: new Date().toISOString(), trigger, today, funds, counts, holdingsUpdated, crypto };

  for (const f of funds) {
    console.log(`[navAutoUpdate] ${f.status.padEnd(10)} ${f.isin} ${f.source} +${f.added} ${f.lastDate ?? '-'} ${f.message ?? ''}`);
  }
  for (const c of crypto) console.log(`[navAutoUpdate] ${c.status.padEnd(10)} ${c.symbol} ${c.source} +${c.added} ${c.lastDate ?? '-'} ${c.message ?? ''}`);
  await logAuditEventAndWait('fund.navs_auto_update', { resource: 'fund_navs', metadata: summary as unknown as Record<string, unknown> });
  return summary;
}

/** Resum de l'última execució (per a l'admin), o null si encara no n'hi ha cap. */
export async function lastAutoUpdate(): Promise<AutoUpdateSummary | null> {
  const [e] = await getAuditLog({ action: 'fund.navs_auto_update', limit: 1 });
  return e ? (e.metadata as unknown as AutoUpdateSummary) : null;
}

/** Evita execucions repetides: true si n'hi ha hagut una fa menys de `minutes` minuts. */
export async function ranRecently(minutes: number, now = new Date()): Promise<boolean> {
  if (!getDb()) return false;
  const last = await lastAutoUpdate();
  return !!last && now.getTime() - new Date(last.startedAt).getTime() < minutes * 60_000;
}
