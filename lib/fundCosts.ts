// lib/fundCosts.ts — part pura (sense BD), usable també des del navegador.
//
// Cost total de la cartera en euros, en dues parts:
//
// 1) Cost continu (TER / despeses corrents). El fons el descompta cada dia del
//    valor liquidatiu: no surt mai cobrat a l'extracte. Es fa una estimació:
//      cost del dia = participacions × valor liquidatiu × TER / 365
//    (ESMA, Q&A PRIIPs: els costos corrents es carreguen pro rata sobre el
//    patrimoni). Com que el VL ja és net de comissions, l'estimació queda
//    lleugerament per sota del cost real (la diferència és d'un TER sobre un
//    TER: menys del 0,04 % del cost amb un TER del 2 %).
//
// 2) Comissions puntuals (lib/fundOneOffFees.ts): subscripció en comprar i
//    reemborsament en vendre. Les «fixes» del fons s'estimen amb les operacions
//    de la cartera (FIFO per saber l'antiguitat de les participacions venudes);
//    les «màximes» del KID no, perquè depenen de qui ven el fons: es compten les
//    comissions registrades a cada operació.
//
// Regla del projecte: cap xifra inventada. Un fons sense TER amb font queda fora
// del total i es diu. Les accions no tenen TER (es mostren a part).

import type { NavPoint } from './navMath';
import { navOnOrBefore, navsByIsin, stepsFor, MAX_PRICE_AGE_DAYS, type ValuationHolding } from './portfolioValuation';
import { OFFICIAL_TER } from './officialTer';
import { ADVISOR_FUNDS, ALTERNATE_CLASSES, CLIENT_HELD_FUNDS } from './fundUniverse';
import { oneOffFees, type OneOffFees } from './fundOneOffFees';
import { classifyFund } from './fundClassification';
import { isTransferNote } from './taxReport';

export interface CostHolding extends ValuationHolding { assetCategory: string }
export interface CostTx {
  holdingId?: string; operationType: string; date: string;
  quantity: number; priceEur: number; totalEur: number; commission: number; notes?: string;
}

export interface TerInfo { ter: number; source: string }

const ALL_FUNDS = [...ADVISOR_FUNDS, ...ALTERNATE_CLASSES, ...CLIENT_HELD_FUNDS];

/** TER amb font: primer l'oficial (lib/officialTer.ts), si no el del catàleg amb font. */
export function terFor(rawIsin: string): TerInfo | null {
  const isin = (rawIsin ?? '').trim().toUpperCase();
  if (!isin) return null;
  const o = OFFICIAL_TER[isin];
  if (o) return { ter: o.ter, source: o.source };
  const f = ALL_FUNDS.find(x => x.isin === isin);
  if (f && f.ter !== undefined && f.ter > 0 && f.terSource?.trim()) return { ter: f.ter, source: f.terSource };
  return null;
}

export const isStockCategory = (c: string) => /^acci/i.test((c ?? '').trim());

export interface PendingExit {
  quantity: number;   // participacions que pagarien comissió si es venguessin a la data
  value:    number;   // € d'aquestes participacions
  fee:      number;   // € de comissió estimada
  until:    string;   // a partir d'aquest dia ja no en paguen (aaaa-mm-dd)
}

export interface FundCostRow {
  holdingIds: string[];
  isin:       string;
  name:       string;
  ter:        number | null;
  terSource:  string | null;
  value:      number;            // valor a la data amb l'últim VL (0 si venut)
  annualCost: number | null;     // valor × TER: el que costa un any al valor d'avui
  ytdCost:    number | null;     // cost estimat de l'any en curs fins a la data
  byYear:     Record<string, number>;
  totalCost:  number | null;     // des de la primera compra
  fees:       OneOffFees | null; // comissions puntuals oficials (null = pendent)
  entryEstimated: number;        // € estimats de subscripció (comissions fixes)
  exitEstimated:  number;        // € estimats de reemborsament (comissions fixes)
  recordedCommissions: number;   // € registrats a les operacions (bròquer o comercialitzador)
  transferSells: number;         // vendes que són traspassos (poden estar exemptes)
  pendingExit: PendingExit | null;
  missingPrice: boolean;         // algun dia sense preu: el cost acumulat pot quedar curt
  /** Posició oberta sense cap valor liquidatiu: no es pot calcular (no és un 0). */
  noPrices:   boolean;
}

export interface CostReport {
  asOf:  string;
  year:  string;
  rows:  FundCostRow[];          // fons i ETF (amb TER o pendents)
  stocks: { name: string; value: number; recordedCommissions: number }[];
  totals: {
    value:        number;        // valor dels fons amb TER conegut
    annualCost:   number;
    weightedTer:  number | null; // % sobre aquest valor
    ytdCost:      number;
    byYear:       Record<string, number>;
    totalCost:    number;
    tenYears:     number;        // cost anual d'avui × 10 (sense revaloració ni aportacions)
    entryEstimated: number;
    exitEstimated:  number;
    recordedCommissions: number;
    unallocatedCommissions: number; // de les registrades, les d'operacions sense fons assignat
    pendingExitFee: number;
  };
  missingTer: string[];          // fons sense TER amb font (fora del total)
  missingFees: string[];         // fons sense comissions puntuals verificades
  missingPrices: string[];       // fons oberts sense cap valor liquidatiu (fora del total)
  /** Referència informativa: TER mitjà dels fons indexats del catàleg (no és una recomanació). */
  reference: { equityTer: number; bondTer: number; annualCost: number | null; count: number };
}

const DAY = 86_400_000;
const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const r2 = (n: number) => Math.round(n * 100) / 100;
const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);

/** TER mitjà dels fons indexats (gestió passiva) del catàleg, per renda variable i renda fixa. */
export function indexTerAverages(): { equityTer: number; bondTer: number; count: number } {
  const eq: number[] = [], bond: number[] = [];
  for (const f of ALL_FUNDS) {
    const c = classifyFund(f.isin, f.category, f.name);
    const t = terFor(f.isin);
    if (c.management !== 'passiva' || !t) continue;
    if (c.assetType === 'renda_variable') eq.push(t.ter);
    else if (c.assetType === 'renda_fixa' || c.assetType === 'monetari') bond.push(t.ter);
  }
  return { equityTer: r2(avg(eq)), bondTer: r2(avg(bond)), count: eq.length + bond.length };
}

interface Lot { date: string; qty: number }

/**
 * Lots de compra que queden i comissió de reemborsament estimada de les vendes
 * (FIFO, com Hisenda). Si les operacions no quadren amb la posició, la posició
 * compta com un sol lot des de la seva alta (igual que la valoració).
 */
function exitFifo(h: CostHolding, txs: CostTx[], fees: OneOffFees | null, today: string) {
  const own = txs.filter(t => t.holdingId === h.id && (t.operationType === 'buy' || t.operationType === 'sell'))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.operationType === 'buy' ? -1 : 1));
  const net = own.reduce((s, t) => s + (t.operationType === 'buy' ? t.quantity : -t.quantity), 0);
  const consistent = own.length > 0 && Math.abs(net - h.quantity) < 1e-6 * Math.max(1, h.quantity);
  const lots: Lot[] = consistent ? [] : [{ date: (h.createdAt || today).slice(0, 10), qty: h.quantity }];
  const exit = fees?.exit;
  const entry = fees?.entry;
  let exitEstimated = 0, entryEstimated = 0, transferSells = 0;
  for (const t of consistent ? own : []) {
    const d = t.date.slice(0, 10);
    if (t.operationType === 'buy') {
      lots.push({ date: d, qty: t.quantity });
      // Si l'operació ja té comissió registrada, aquesta mana (no es compta dues vegades).
      if (entry && entry.kind === 'fixa' && entry.pct > 0 && !(t.commission > 0)) entryEstimated += t.totalEur * entry.pct / 100;
      continue;
    }
    const transfer = isTransferNote(t.notes);
    if (transfer) transferSells++;
    let left = t.quantity, young = 0;
    while (left > 1e-9 && lots.length) {
      const lot = lots[0];
      const take = Math.min(lot.qty, left);
      if (exit?.withinDays && daysBetween(lot.date, d) < exit.withinDays) young += take;
      lot.qty -= take; left -= take;
      if (lot.qty <= 1e-9) lots.shift();
    }
    // Els traspassos poden estar exempts segons el fons de destinació: no es compten.
    if (exit && exit.kind === 'fixa' && exit.pct > 0 && !transfer && !(t.commission > 0)) {
      const price = t.quantity > 0 ? t.totalEur / t.quantity : t.priceEur;
      const qty = exit.withinDays ? young : t.quantity;
      exitEstimated += qty * price * exit.pct / 100;
    }
  }
  return { lots, entryEstimated, exitEstimated, transferSells };
}

/**
 * Informe de costos de la cartera fins a `today` (inclòs), amb els VL oficials.
 * `navs` pot incloure preus de qualsevol ISIN; es fan servir els de cada fons.
 */
export function buildCostReport(holdings: CostHolding[], txs: CostTx[], navs: NavPoint[], today = new Date().toISOString().slice(0, 10)): CostReport {
  const year = today.slice(0, 4);
  const by = navsByIsin(navs);
  const traded = new Set(txs.filter(t => t.holdingId && (t.operationType === 'buy' || t.operationType === 'sell')).map(t => t.holdingId!));
  const live = holdings.filter(h => h.quantity > 0 || traded.has(h.id));

  const recordedOf = (ids: string[]) => r2(txs.filter(t => t.holdingId && ids.includes(t.holdingId) && (t.operationType === 'buy' || t.operationType === 'sell'))
    .reduce((s, t) => s + (t.commission || 0), 0));

  const stocks: CostReport['stocks'] = [];
  const groups = new Map<string, CostHolding[]>();
  for (const h of live) {
    if (isStockCategory(h.assetCategory)) {
      const p = by.get((h.assetIsin ?? '').toUpperCase())?.at(-1);
      stocks.push({ name: h.assetName, value: r2(p ? h.quantity * p.nav : 0), recordedCommissions: recordedOf([h.id]) });
      continue;
    }
    const k = (h.assetIsin || h.assetName).toUpperCase();
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(h);
  }

  const rows: FundCostRow[] = [];
  for (const [isin, hs] of groups) {
    const t = terFor(isin);
    const fees = oneOffFees(isin) ?? null;
    const list = by.get(isin);
    const lastNav = list?.length ? navOnOrBefore(list, today) : null;
    const qtyNow = hs.reduce((s, h) => s + h.quantity, 0);
    const value = r2(lastNav ? qtyNow * lastNav.nav : 0);
    const noPrices = qtyNow > 1e-9 && !lastNav;

    // Cost continu, dia a dia
    const byYear: Record<string, number> = {};
    let total = 0, missingPrice = false;
    if (t && list?.length) {
      const steps = hs.flatMap(h => stepsFor(h, txs)).sort((a, b) => a.date.localeCompare(b.date));
      if (steps.length) {
        let i = 0, qty = 0, j = 0;
        for (let d = steps[0].date; d <= today; d = addDays(d, 1)) {
          while (i < steps.length && steps[i].date <= d) qty += steps[i++].qty;
          if (qty <= 1e-9) continue;
          while (j + 1 < list.length && list[j + 1].date <= d) j++;
          const p = list[j].date <= d ? list[j] : null;
          if (!p || daysBetween(p.date, d) > MAX_PRICE_AGE_DAYS) { missingPrice = true; continue; }
          const c = qty * p.nav * t.ter / 100 / 365;
          const y = d.slice(0, 4);
          byYear[y] = (byYear[y] ?? 0) + c;
          total += c;
        }
      }
    }
    for (const y of Object.keys(byYear)) byYear[y] = r2(byYear[y]);

    // Comissions puntuals
    let entryEstimated = 0, exitEstimated = 0, transferSells = 0;
    let pq = 0, pv = 0, pf = 0, pUntil = '';
    for (const h of hs) {
      const f = exitFifo(h, txs, fees, today);
      entryEstimated += f.entryEstimated; exitEstimated += f.exitEstimated; transferSells += f.transferSells;
      const ex = fees?.exit;
      if (ex && ex.kind === 'fixa' && ex.pct > 0 && ex.withinDays && lastNav) {
        const days = ex.withinDays;
        const young = f.lots.filter(l => l.qty > 1e-9 && daysBetween(l.date, today) < days);
        const q = young.reduce((s, l) => s + l.qty, 0);
        if (q > 1e-9) {
          const until = addDays(young.map(l => l.date).sort().at(-1)!, days);
          pq += q; pv += q * lastNav.nav; pf += q * lastNav.nav * ex.pct / 100;
          if (until > pUntil) pUntil = until;
        }
      }
    }
    const pendingExit: PendingExit | null = pq > 1e-9
      ? { quantity: Math.round(pq * 1e6) / 1e6, value: r2(pv), fee: r2(pf), until: pUntil }
      : null;

    rows.push({
      holdingIds: hs.map(h => h.id), isin, name: hs[0].assetName,
      ter: t?.ter ?? null, terSource: t?.source ?? null, value,
      annualCost: t && !noPrices ? r2(value * t.ter / 100) : null,
      ytdCost: t && !noPrices ? (byYear[year] ?? 0) : null,
      byYear, totalCost: t && !noPrices ? r2(total) : null, fees,
      entryEstimated: r2(entryEstimated), exitEstimated: r2(exitEstimated),
      recordedCommissions: recordedOf(hs.map(h => h.id)), transferSells,
      pendingExit, missingPrice: missingPrice || noPrices, noPrices,
    });
  }
  rows.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));

  const known = rows.filter(r => r.ter !== null && !r.noPrices);
  const value = r2(known.reduce((s, r) => s + r.value, 0));
  const annualCost = r2(known.reduce((s, r) => s + (r.annualCost ?? 0), 0));
  const byYear: Record<string, number> = {};
  for (const r of known) for (const [y, c] of Object.entries(r.byYear)) byYear[y] = r2((byYear[y] ?? 0) + c);

  // Referència: el mateix saldo al TER mitjà dels indexats de cada classe d'actiu
  const ref = indexTerAverages();
  let refCost: number | null = 0;
  for (const r of known) {
    if (r.value <= 0) continue;
    const c = classifyFund(r.isin, '', r.name);
    if (!c.assetType || c.assetType === 'altres') { refCost = null; break; }
    const eq = c.equityPct / 100;
    refCost += r.value * (eq * ref.equityTer + (1 - eq) * ref.bondTer) / 100;
  }

  return {
    asOf: today, year, rows, stocks,
    totals: {
      value, annualCost,
      weightedTer: value > 0 ? Math.round(annualCost / value * 10000) / 100 : null,
      ytdCost: r2(byYear[year] ?? 0), byYear,
      totalCost: r2(known.reduce((s, r) => s + (r.totalCost ?? 0), 0)),
      tenYears: r2(annualCost * 10),
      entryEstimated: r2(rows.reduce((s, r) => s + r.entryEstimated, 0)),
      exitEstimated: r2(rows.reduce((s, r) => s + r.exitEstimated, 0)),
      // Totes les operacions de compra i venda, també les que no estan lligades a cap posició
      recordedCommissions: r2(txs.filter(t => t.operationType === 'buy' || t.operationType === 'sell').reduce((s, t) => s + (t.commission || 0), 0)),
      unallocatedCommissions: r2(txs.filter(t => !t.holdingId && (t.operationType === 'buy' || t.operationType === 'sell')).reduce((s, t) => s + (t.commission || 0), 0)),
      pendingExitFee: r2(rows.reduce((s, r) => s + (r.pendingExit?.fee ?? 0), 0)),
    },
    missingTer: rows.filter(r => r.ter === null).map(r => r.name),
    missingFees: rows.filter(r => !r.fees).map(r => r.name),
    missingPrices: rows.filter(r => r.noPrices).map(r => r.name),
    reference: { equityTer: ref.equityTer, bondTer: ref.bondTer, annualCost: refCost === null || value <= 0 ? null : r2(refCost), count: ref.count },
  };
}
