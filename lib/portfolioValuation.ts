// lib/portfolioValuation.ts — part pura (sense BD), usable també des del navegador.
//
// 1) planApplication: converteix una proposta aprovada (pesos) en compres
//    concretes (participacions) amb el valor liquidatiu oficial del dia.
// 2) valuationSeries: valor mensual de la cartera REAL calculat amb els
//    valors liquidatius de fund_navs (participacions × VL a final de mes),
//    en lloc dels snapshots entrats a mà.
//
// Regla del projecte: cap preu inventat. Si a un fons li falta el preu, no es
// compra (planApplication retorna el problema) i aquell mes no surt al gràfic.

import type { NavPoint } from './navMath';

export interface ApplyItem { isin: string; name: string; category: string; weight: number }

export interface ApplyLine {
  isin:     string;
  name:     string;
  category: string;
  weight:   number;   // 0–100
  amount:   number;   // € invertits
  nav:      number;   // valor liquidatiu de compra
  navDate:  string;   // data d'aquest valor (≤ data de compra)
  quantity: number;   // participacions
  currency: string;
}

export interface ApplyPlan { lines: ApplyLine[]; problems: string[] }

/** Preu més antic acceptat per comprar: un VL de fa més de 45 dies no és el preu del dia. */
export const MAX_PRICE_AGE_DAYS = 45;

const DAY = 86_400_000;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

/** Agrupa els preus per ISIN, ordenats per data. */
export function navsByIsin(navs: NavPoint[]): Map<string, NavPoint[]> {
  const m = new Map<string, NavPoint[]>();
  for (const p of navs) {
    const k = p.isin.toUpperCase();
    (m.get(k) ?? m.set(k, []).get(k)!).push(p);
  }
  for (const list of m.values()) list.sort((a, b) => a.date.localeCompare(b.date));
  return m;
}

/** Últim preu amb data ≤ `date` (cerca binària). */
export function navOnOrBefore(list: NavPoint[] | undefined, date: string): NavPoint | null {
  if (!list?.length) return null;
  let lo = 0, hi = list.length - 1, best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].date <= date) { best = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return best >= 0 ? list[best] : null;
}

/**
 * Compres per invertir `amount` € el dia `date` segons els pesos de la
 * proposta. Cada fons es compra al seu últim VL oficial fins a aquella data.
 */
export function planApplication(items: ApplyItem[], amount: number, date: string, navs: NavPoint[]): ApplyPlan {
  const problems: string[] = [];
  const lines: ApplyLine[] = [];
  if (!(amount > 0)) problems.push('L\'import a invertir ha de ser més gran que 0.');
  const active = items.filter(i => i.weight > 0);
  if (!active.length) problems.push('La proposta no té cap fons amb pes.');
  const total = active.reduce((s, i) => s + i.weight, 0);
  if (active.length && Math.abs(total - 100) > 0.5) problems.push(`Els pesos sumen ${round(total, 2)} %, no 100 %.`);
  const by = navsByIsin(navs);

  for (const it of active) {
    const p = navOnOrBefore(by.get(it.isin.toUpperCase()), date);
    if (!p) { problems.push(`${it.name} (${it.isin}): no hi ha cap valor liquidatiu oficial fins al ${date}.`); continue; }
    if (p.currency.toUpperCase() !== 'EUR') { problems.push(`${it.name} (${it.isin}): els preus són en ${p.currency}; la cartera es porta en EUR.`); continue; }
    const age = daysBetween(p.date, date);
    if (age > MAX_PRICE_AGE_DAYS) {
      problems.push(`${it.name} (${it.isin}): l'últim valor liquidatiu és del ${p.date} (${age} dies abans). Carrega preus més recents.`);
      continue;
    }
    const lineAmount = round(amount * it.weight / 100, 2);
    lines.push({
      isin: it.isin.toUpperCase(), name: it.name, category: it.category, weight: it.weight,
      amount: lineAmount, nav: p.nav, navDate: p.date, quantity: round(lineAmount / p.nav, 6), currency: p.currency,
    });
  }
  return { lines: problems.length ? [] : lines, problems };
}

// ─── Reestructuració d'una cartera amb posicions ─────────────────────────────

export interface RebalanceHolding { id: string; isin: string; name: string; quantity: number }

export interface RebalanceLine {
  isin:       string;
  name:       string;
  category:   string;
  weight:     number;            // pes objectiu, 0–100 (0 = es ven tot)
  holdingId?: string;            // posició existent (si no, es crea)
  side:       'buy' | 'sell';
  quantity:   number;            // participacions a comprar o vendre (> 0)
  amount:     number;            // € de l'operació (> 0)
  nav:        number;
  navDate:    string;
  currency:   string;
  currentQty: number;
  targetQty:  number;
}

export interface RebalancePlan {
  lines:        RebalanceLine[];  // primer les vendes, després les compres
  problems:     string[];
  currentValue: number;           // valor de la cartera a la data, amb VL oficials
  newValue:     number;           // valor després de l'aportació nova
}

/** Operacions de menys d'1 € no es fan (només soroll d'arrodoniment). */
export const MIN_TRADE_EUR = 1;

/**
 * Reestructuració cap als pesos d'una proposta nova: es valora la cartera
 * actual amb els VL oficials de la data, s'hi suma l'aportació nova i es
 * calculen les vendes i compres per arribar als pesos objectiu.
 * Mateixes regles de preu que planApplication (EUR, ≤45 dies).
 */
export function planRebalance(items: ApplyItem[], held: RebalanceHolding[], extra: number, date: string, navs: NavPoint[]): RebalancePlan {
  const problems: string[] = [];
  if (!(extra >= 0)) problems.push('L\'aportació nova no pot ser negativa.');
  const active = items.filter(i => i.weight > 0);
  if (!active.length) problems.push('La proposta no té cap fons amb pes.');
  const total = active.reduce((s, i) => s + i.weight, 0);
  if (active.length && Math.abs(total - 100) > 0.5) problems.push(`Els pesos sumen ${round(total, 2)} %, no 100 %.`);

  const open = held.filter(h => h.quantity > 0);
  const seen = new Set<string>();
  for (const h of open) {
    const k = h.isin.toUpperCase();
    if (seen.has(k)) problems.push(`${h.name} (${k}) és a la cartera en més d'una posició. Unifica-les a "Cartera activa" abans de reestructurar.`);
    seen.add(k);
  }

  const by = navsByIsin(navs);
  const price = new Map<string, NavPoint>();
  const check = (isin: string, name: string) => {
    const k = isin.toUpperCase();
    if (price.has(k)) return;
    const p = navOnOrBefore(by.get(k), date);
    if (!p) { problems.push(`${name} (${k}): no hi ha cap valor liquidatiu oficial fins al ${date}.`); return; }
    if (p.currency.toUpperCase() !== 'EUR') { problems.push(`${name} (${k}): els preus són en ${p.currency}; la cartera es porta en EUR.`); return; }
    const age = daysBetween(p.date, date);
    if (age > MAX_PRICE_AGE_DAYS) { problems.push(`${name} (${k}): l'últim valor liquidatiu és del ${p.date} (${age} dies abans). Carrega preus més recents.`); return; }
    price.set(k, p);
  };
  for (const h of open) check(h.isin, h.name);
  for (const it of active) check(it.isin, it.name);
  if (problems.length) return { lines: [], problems, currentValue: 0, newValue: 0 };

  const currentValue = round(open.reduce((s, h) => s + h.quantity * price.get(h.isin.toUpperCase())!.nav, 0), 2);
  const newValue = round(currentValue + extra, 2);
  if (!(newValue > 0)) return { lines: [], problems: ['La cartera no té valor i no hi ha aportació nova.'], currentValue, newValue };

  const target = new Map(active.map(i => [i.isin.toUpperCase(), i]));
  const heldBy = new Map(open.map(h => [h.isin.toUpperCase(), h]));
  const lines: RebalanceLine[] = [];
  for (const isin of new Set([...heldBy.keys(), ...target.keys()])) {
    const h = heldBy.get(isin), t = target.get(isin), p = price.get(isin)!;
    const currentQty = h?.quantity ?? 0;
    const weight = t?.weight ?? 0;
    const targetQty = weight > 0 ? round(newValue * weight / 100 / p.nav, 6) : 0;
    const diff = round(targetQty - currentQty, 6);
    const amount = round(Math.abs(diff) * p.nav, 2);
    // Vendre-ho tot sempre es fa; la resta, només si passa d'1 €.
    if (diff === 0 || (targetQty > 0 && amount < MIN_TRADE_EUR)) continue;
    lines.push({
      isin, name: t?.name ?? h!.name, category: t?.category ?? '', weight, holdingId: h?.id,
      side: diff > 0 ? 'buy' : 'sell', quantity: Math.abs(diff), amount,
      nav: p.nav, navDate: p.date, currency: p.currency, currentQty, targetQty,
    });
  }
  lines.sort((a, b) => (a.side === b.side ? b.amount - a.amount : a.side === 'sell' ? -1 : 1));
  return { lines, problems: [], currentValue, newValue };
}

// ─── Evolució de la cartera real ──────────────────────────────────────────────

export interface ValuationHolding { id: string; assetIsin: string; assetName: string; quantity: number; avgEntryPrice: number; createdAt: string }
export interface ValuationTx { holdingId?: string; operationType: string; date: string; quantity: number; totalEur: number; commission: number }

export interface ValuationPoint { date: string; value: number; invested: number }
export interface Valuation {
  points:  ValuationPoint[];
  missing: string[];    // fons sense cap preu: no es pot calcular el total
  source:  'navs';
}

/** Últim dia de cada mes entre dues dates (incloses), en format aaaa-mm-dd. */
export function monthEnds(from: string, to: string): string[] {
  const out: string[] = [];
  let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7));
  for (;;) {
    const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    if (end > to) break;
    out.push(end);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

export interface Step { date: string; qty: number; cash: number }

/** Moviments de participacions i diners de cada posició. */
export function stepsFor(h: ValuationHolding, txs: ValuationTx[]): Step[] {
  const own = txs.filter(t => t.holdingId === h.id && (t.operationType === 'buy' || t.operationType === 'sell'));
  const fromTx = own.map(t => t.operationType === 'buy'
    ? { date: t.date.slice(0, 10), qty: t.quantity, cash: t.totalEur + (t.commission || 0) }
    : { date: t.date.slice(0, 10), qty: -t.quantity, cash: -(t.totalEur - (t.commission || 0)) });
  const sum = fromTx.reduce((s, x) => s + x.qty, 0);
  // Si les operacions no quadren amb la posició (p. ex. posició entrada a mà
  // sense compres), es fa servir la posició actual des de la primera data.
  if (fromTx.length && Math.abs(sum - h.quantity) < 1e-6 * Math.max(1, h.quantity)) {
    return fromTx.sort((a, b) => a.date.localeCompare(b.date));
  }
  const start = [fromTx.map(x => x.date).sort()[0], h.createdAt.slice(0, 10)].filter(Boolean).sort()[0]!;
  return [{ date: start, qty: h.quantity, cash: h.avgEntryPrice * h.quantity }];
}

/**
 * Participacions i cost mitjà d'una posició en una data, amb els mateixos moviments
 * que la valoració oficial (una posició entrada a mà compta des de la seva alta).
 * Les compres recalculen el cost mitjà sobre les participacions que queden; les
 * vendes no el canvien.
 */
export function holdingAt(h: ValuationHolding, txs: ValuationTx[], date: string): { quantity: number; avgCost: number } {
  let quantity = 0, avgCost = 0;
  for (const s of stepsFor(h, txs)) {
    if (s.date > date) break;
    if (s.qty > 0) { avgCost = (quantity * avgCost + s.cash) / (quantity + s.qty); quantity += s.qty; }
    else quantity += s.qty;
  }
  return { quantity: quantity > 1e-9 ? quantity : 0, avgCost };
}

/** Valor i capital aportat en una data; null si algun fons que es té no té preu prou recent. */
function pointAt(live: ValuationHolding[], steps: Map<string, Step[]>, by: Map<string, NavPoint[]>, d: string): ValuationPoint | null {
  let value = 0, invested = 0, any = false;
  for (const h of live) {
    const st = steps.get(h.id)!.filter(s => s.date <= d);
    const qty = st.reduce((s, x) => s + x.qty, 0);
    invested += st.reduce((s, x) => s + x.cash, 0);
    if (qty <= 1e-9) continue;
    any = true;
    const p = navOnOrBefore(by.get(h.assetIsin.toUpperCase()), d);
    if (!p || daysBetween(p.date, d) > MAX_PRICE_AGE_DAYS) return null;
    value += qty * p.nav;
  }
  return any ? { date: d, value: round(value, 2), invested: round(invested, 2) } : null;
}

/**
 * Valor de la cartera en dates concretes (p. ex. inici i final del període d'un
 * informe), amb les participacions que es tenien aquell dia i el VL oficial
 * d'aquell dia o de l'anterior amb preu (≤45 dies). Una data sense preu → null.
 */
export function valuationAt(holdings: ValuationHolding[], txs: ValuationTx[], navs: NavPoint[], dates: string[]): { points: (ValuationPoint | null)[]; missing: string[] } {
  const traded = new Set(txs.filter(t => t.holdingId && (t.operationType === 'buy' || t.operationType === 'sell')).map(t => t.holdingId!));
  const live = holdings.filter(h => h.quantity > 0 || traded.has(h.id));
  const by = navsByIsin(navs);
  const missing = live.flatMap(h => {
    const list = by.get(h.assetIsin.toUpperCase());
    if (!list?.length) return [h.assetName];
    const cur = list.find(p => p.currency.toUpperCase() !== 'EUR')?.currency;
    return cur ? [`${h.assetName} (preus en ${cur})`] : [];
  });
  if (missing.length) return { points: dates.map(() => null), missing };
  const steps = new Map(live.map(h => [h.id, stepsFor(h, txs)]));
  return {
    points: dates.map(d => {
      const pt = pointAt(live, steps, by, d);
      // Abans de la primera compra la cartera val 0 (no és "sense preu").
      if (!pt && [...steps.values()].flat().every(s => s.date > d)) return { date: d, value: 0, invested: 0 };
      return pt;
    }),
    missing: [],
  };
}

/**
 * Valor de la cartera a cada final de mes (i el dia de la primera compra),
 * amb els valors liquidatius oficials. Un mes on algun fons no té preu
 * d'aquell mes no surt (no s'inventa cap valor).
 */
export function valuationSeries(holdings: ValuationHolding[], txs: ValuationTx[], navs: NavPoint[], today = new Date().toISOString().slice(0, 10)): Valuation {
  // També les posicions ja venudes del tot: en dates passades formaven part de la cartera.
  const traded = new Set(txs.filter(t => t.holdingId && (t.operationType === 'buy' || t.operationType === 'sell')).map(t => t.holdingId!));
  const live = holdings.filter(h => h.quantity > 0 || traded.has(h.id));
  const by = navsByIsin(navs);
  // Sense preus, o amb preus en una altra moneda (no es converteixen aquí), no es calcula res.
  const missing = live.flatMap(h => {
    const list = by.get(h.assetIsin.toUpperCase());
    if (!list?.length) return [h.assetName];
    const cur = list.find(p => p.currency.toUpperCase() !== 'EUR')?.currency;
    return cur ? [`${h.assetName} (preus en ${cur})`] : [];
  });
  if (!live.length || missing.length) return { points: [], missing, source: 'navs' };

  const steps = new Map(live.map(h => [h.id, stepsFor(h, txs)]));
  const first = [...steps.values()].flat().map(s => s.date).sort()[0];
  // Fins a l'últim preu del fons que encara es té i que té el preu més antic
  const held = live.filter(h => h.quantity > 0);
  const lastNav = held.length
    ? held.map(h => by.get(h.assetIsin.toUpperCase())!.at(-1)!.date).sort()[0]
    : [...steps.values()].flat().map(s => s.date).sort().at(-1)!;
  const end = lastNav < today ? lastNav : today;
  const dates = [first, ...monthEnds(first, end).filter(d => d > first)];
  if (end > dates.at(-1)!) dates.push(end);   // mes en curs: fins a l'últim preu
  // Operacions posteriors a l'últim preu (p. ex. una reestructuració feta avui amb el
  // VL del divendres): sense aquest punt la sèrie acabava abans i no les mostrava.
  const lastStep = [...steps.values()].flat().map(s => s.date).sort().at(-1)!;
  if (lastStep > dates.at(-1)! && lastStep <= today) dates.push(lastStep);

  const points: ValuationPoint[] = [];
  for (const d of dates) {
    const pt = pointAt(live, steps, by, d);
    if (pt) points.push(pt);
  }
  // Dates repetides (primera compra a final de mes)
  const uniq = points.filter((p, i) => i === 0 || p.date !== points[i - 1].date);
  return { points: uniq, missing: [], source: 'navs' };
}

/**
 * Afegeix (o substitueix) el punt d'avui a la sèrie amb el preu en directe de
 * les accions i l'últim valor liquidatiu de la resta (fons: ≤45 dies, com sempre).
 * El dia és el de l'última cotització en directe (hora de Madrid).
 */
export function withLivePoint(series: Valuation, holdings: ValuationHolding[], txs: ValuationTx[], navs: NavPoint[], live: Map<string, { isin: string; priceEur: number; time: string }>): Valuation {
  if (!series.points.length || series.missing.length || !live.size) return series;
  const madrid = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
  const date = [...live.values()].map(q => madrid(q.time)).sort().at(-1)!;
  const last = series.points.at(-1)!;
  if (date < last.date) return series;
  const extra: NavPoint[] = [...live.values()].map(q => ({ isin: q.isin.toUpperCase(), date, nav: q.priceEur, currency: 'EUR' }));
  // El preu en directe mana sobre un tancament desat del mateix dia
  const merged = [...navs.filter(n => !(n.date === date && live.has(n.isin.toUpperCase()))), ...extra];
  const pt = valuationAt(holdings, txs, merged, [date]).points[0];
  if (!pt) return series;
  const points = last.date === date ? [...series.points.slice(0, -1), pt] : [...series.points, pt];
  return { ...series, points };
}

// ─── Evolució per períodes (Excel del client) ─────────────────────────────────

export type Period = 'month' | 'quarter' | 'year';

export interface PeriodRow {
  date:        string;   // final del període (o l'últim preu, si és el període en curs)
  value:       number;   // valor de mercat
  invested:    number;   // capital net aportat acumulat
  flow:        number;   // aportacions netes dins del període
  gain:        number;   // guany del període en € (sense comptar aportacions)
  periodReturn: number | null;  // % del període (Modified Dietz)
  totalReturn: number | null;   // % acumulat sobre el capital aportat
}

const isPeriodEnd = (d: string, period: Period) => {
  const m = Number(d.slice(5, 7));
  const last = new Date(Date.UTC(Number(d.slice(0, 4)), m, 0)).toISOString().slice(0, 10) === d;
  if (!last) return false;
  return period === 'month' || (period === 'quarter' ? m % 3 === 0 : m === 12);
};

/**
 * Agrupa la sèrie mensual per mesos, trimestres o anys. La rendibilitat de
 * cada període descompta les aportacions amb el mètode Modified Dietz
 * (Dietz, 1968), suposant les aportacions a mig període:
 *   r = (V1 − V0 − CF) / (V0 + CF / 2)
 */
export function aggregatePeriods(points: ValuationPoint[], period: Period): PeriodRow[] {
  if (!points.length) return [];
  const keep = points.filter((p, i) => i === 0 || i === points.length - 1 || isPeriodEnd(p.date, period));
  const rows: PeriodRow[] = [];
  keep.forEach((p, i) => {
    const prev = i ? keep[i - 1] : null;
    const flow = prev ? p.invested - prev.invested : p.invested;
    const gain = prev ? p.value - prev.value - flow : p.value - p.invested;
    const base = prev ? prev.value + flow / 2 : 0;
    rows.push({
      date: p.date, value: p.value, invested: p.invested, flow: round(flow, 2), gain: round(gain, 2),
      periodReturn: prev && base > 0 ? round(gain / base * 100, 2) : null,
      totalReturn: p.invested > 0 ? round((p.value / p.invested - 1) * 100, 2) : null,
    });
  });
  return rows;
}
