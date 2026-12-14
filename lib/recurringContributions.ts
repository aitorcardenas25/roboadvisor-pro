// lib/recurringContributions.ts — aportacions periòdiques dels clients.
//
// Molts clients compren cada mes (o cada trimestre) el mateix import als mateixos
// fons, amb una ordre periòdica al seu banc. El banc no ens dona accés a la
// cartera, així que l'app ho reprodueix: l'admin hi entra el pla (fons, import,
// dia i freqüència) i el procés diari (cron dels preus) crea la compra de cada
// període amb el valor liquidatiu oficial del dia de l'ordre o, si aquell dia no
// en té, del primer dia següent que en tingui (els fons liquiden al VL següent).
//
// Regles:
//  - Mai s'inventa un preu: si el fons encara no té VL per a la data, la compra
//    queda pendent i es fa l'endemà (o quan l'admin entri el preu a mà).
//  - Cada període es fa una sola vegada: la taula client_recurring_runs té la
//    clau (pla, període) i es reserva abans d'escriure la compra.
//  - Les compres extra (pagues, canvis puntuals) no surten d'aquí: s'entren a mà
//    o es corregeixen a la revisió trimestral amb l'extracte del banc.

import { getDb } from './supabase';
import { getNavs } from './fundNavs';
import type { NavPoint } from './navMath';
import {
  getPortfolioById, addHolding, addTransaction, updateHolding, removeTransaction, removeHolding,
} from './clientPortfolios';

export type Frequency = 'monthly' | 'quarterly';

export interface RecurringPlan {
  id:          string;
  portfolioId: string;
  isin:        string;
  assetName:   string;
  amount:      number;
  frequency:   Frequency;
  /** Dia del mes de l'ordre (1-28). */
  day:         number;
  /** Trimestral: mesos en què compra (1-12). Mensual: buit (cada mes). */
  months:      number[];
  /** Primer dia (aaaa-mm-dd) des del qual es generen compres. */
  startDate:   string;
  endDate?:    string;
  active:      boolean;
  broker:      string;
  notes?:      string;
  createdAt:   string;
  updatedAt:   string;
}

export interface RecurringRun {
  planId:   string;
  /** Període aaaa-mm. */
  period:   string;
  txId?:    string;
  navDate:  string;
  nav:      number;
  units:    number;
  amount:   number;
  createdAt: string;
}

export interface RunSummary {
  created: { planId: string; portfolioId: string; isin: string; period: string; navDate: string; units: number; amount: number }[];
  pending: { planId: string; portfolioId: string; isin: string; period: string; scheduled: string }[];
  failed:  { planId: string; period: string; error: string }[];
}

export const RECURRING_TAG = '[Aportació periòdica]';

const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
const rid = () => globalThis.crypto.randomUUID().slice(0, 8);
const pad = (n: number) => String(n).padStart(2, '0');

// ─── Calendari ────────────────────────────────────────────────────────────────

/** Dates de les ordres (aaaa-mm-dd) entre startDate i `until`, ambdues incloses. */
export function scheduledDates(plan: Pick<RecurringPlan, 'frequency' | 'day' | 'months' | 'startDate' | 'endDate'>, until: string): { period: string; date: string }[] {
  const out: { period: string; date: string }[] = [];
  const end = plan.endDate && plan.endDate < until ? plan.endDate : until;
  let y = Number(plan.startDate.slice(0, 4));
  let m = Number(plan.startDate.slice(5, 7));
  for (let guard = 0; guard < 1200; guard++) {
    const date = `${y}-${pad(m)}-${pad(plan.day)}`;
    if (date > end) break;
    const monthOk = plan.frequency === 'monthly' || plan.months.includes(m);
    if (monthOk && date >= plan.startDate) out.push({ period: `${y}-${pad(m)}`, date });
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}

/** Primer VL amb data >= la de l'ordre (els fons liquiden al VL següent a l'ordre). */
export function navForOrder(navs: NavPoint[], date: string): NavPoint | null {
  let best: NavPoint | null = null;
  for (const n of navs) if (n.date >= date && (!best || n.date < best.date)) best = n;
  return best;
}

// ─── Desament ─────────────────────────────────────────────────────────────────

const _plans: RecurringPlan[] = [];
const _runs: RecurringRun[] = [];

/** Només per als tests (mode sense BD). */
export function _resetRecurringMemory() { _plans.length = 0; _runs.length = 0; }

function rowToPlan(r: Record<string, unknown>): RecurringPlan {
  return {
    id: String(r.id), portfolioId: String(r.portfolio_id), isin: String(r.isin), assetName: String(r.asset_name ?? ''),
    amount: Number(r.amount), frequency: r.frequency as Frequency, day: Number(r.day),
    months: Array.isArray(r.months) ? (r.months as unknown[]).map(Number) : [],
    startDate: String(r.start_date).slice(0, 10), endDate: r.end_date ? String(r.end_date).slice(0, 10) : undefined,
    active: !!r.active, broker: String(r.broker ?? ''), notes: (r.notes as string) ?? undefined,
    createdAt: String(r.created_at), updatedAt: String(r.updated_at),
  };
}

function rowToRun(r: Record<string, unknown>): RecurringRun {
  return {
    planId: String(r.plan_id), period: String(r.period), txId: (r.tx_id as string) ?? undefined,
    navDate: String(r.nav_date).slice(0, 10), nav: Number(r.nav), units: Number(r.units), amount: Number(r.amount),
    createdAt: String(r.created_at),
  };
}

export async function listPlans(portfolioId?: string): Promise<RecurringPlan[]> {
  const db = getDb();
  if (!db) return _plans.filter(p => !portfolioId || p.portfolioId === portfolioId).map(p => ({ ...p }));
  let q = db.from('client_recurring_plans').select('*').order('created_at');
  if (portfolioId) q = q.eq('portfolio_id', portfolioId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []).map(r => rowToPlan(r as Record<string, unknown>));
}

export async function listRuns(planIds: string[]): Promise<RecurringRun[]> {
  if (!planIds.length) return [];
  const db = getDb();
  if (!db) return _runs.filter(r => planIds.includes(r.planId)).map(r => ({ ...r }));
  const { data, error } = await db.from('client_recurring_runs').select('*').in('plan_id', planIds).order('period');
  if (error) throw new Error(error.message);
  return (data ?? []).map(r => rowToRun(r as Record<string, unknown>));
}

export type PlanInput = Pick<RecurringPlan, 'isin' | 'assetName' | 'amount' | 'frequency' | 'day' | 'months' | 'startDate' | 'endDate' | 'active' | 'broker' | 'notes'>;

export async function createPlan(portfolioId: string, input: PlanInput): Promise<RecurringPlan> {
  const now = new Date().toISOString();
  const plan: RecurringPlan = { ...input, months: input.frequency === 'monthly' ? [] : [...input.months].sort((a, b) => a - b), id: `rplan-${Date.now()}-${rid()}`, portfolioId, createdAt: now, updatedAt: now };
  const db = getDb();
  if (!db) { _plans.push(plan); return { ...plan }; }
  const { error } = await db.from('client_recurring_plans').insert({
    id: plan.id, portfolio_id: portfolioId, isin: plan.isin, asset_name: plan.assetName, amount: plan.amount,
    frequency: plan.frequency, day: plan.day, months: plan.months, start_date: plan.startDate, end_date: plan.endDate ?? null,
    active: plan.active, broker: plan.broker, notes: plan.notes ?? null, created_at: now, updated_at: now,
  });
  if (error) throw new Error(error.message);
  return plan;
}

export async function updatePlan(id: string, patch: Partial<PlanInput>): Promise<void> {
  const now = new Date().toISOString();
  const db = getDb();
  if (!db) {
    const p = _plans.find(x => x.id === id);
    if (p) Object.assign(p, patch, { updatedAt: now });
    return;
  }
  const col: Record<string, string> = {
    isin: 'isin', assetName: 'asset_name', amount: 'amount', frequency: 'frequency', day: 'day', months: 'months',
    startDate: 'start_date', endDate: 'end_date', active: 'active', broker: 'broker', notes: 'notes',
  };
  const row: Record<string, unknown> = { updated_at: now };
  for (const [k, c] of Object.entries(col)) if (k in patch) row[c] = (patch as Record<string, unknown>)[k] ?? null;
  const { error } = await db.from('client_recurring_plans').update(row).eq('id', id);
  if (error) throw new Error(error.message);
}

/** Esborra el pla. Les compres que ja ha fet es queden a la cartera. */
export async function deletePlan(id: string): Promise<void> {
  const db = getDb();
  if (!db) { const i = _plans.findIndex(p => p.id === id); if (i > -1) _plans.splice(i, 1); return; }
  const { error } = await db.from('client_recurring_plans').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/** Reserva el període: false si ja estava fet (o un altre procés l'acaba de reservar). */
async function claimRun(run: RecurringRun): Promise<boolean> {
  const db = getDb();
  if (!db) {
    if (_runs.some(r => r.planId === run.planId && r.period === run.period)) return false;
    _runs.push({ ...run });
    return true;
  }
  const { error } = await db.from('client_recurring_runs').insert({
    plan_id: run.planId, period: run.period, nav_date: run.navDate, nav: run.nav, units: run.units, amount: run.amount, created_at: run.createdAt,
  });
  if (!error) return true;
  if ((error as { code?: string }).code === '23505') return false;   // clau duplicada: ja fet
  throw new Error(error.message);
}

async function finishRun(planId: string, period: string, txId: string): Promise<void> {
  const db = getDb();
  if (!db) { const r = _runs.find(x => x.planId === planId && x.period === period); if (r) r.txId = txId; return; }
  await db.from('client_recurring_runs').update({ tx_id: txId }).eq('plan_id', planId).eq('period', period);
}

async function releaseRun(planId: string, period: string): Promise<void> {
  const db = getDb();
  if (!db) { const i = _runs.findIndex(x => x.planId === planId && x.period === period); if (i > -1) _runs.splice(i, 1); return; }
  await db.from('client_recurring_runs').delete().eq('plan_id', planId).eq('period', period);
}

// ─── Execució ─────────────────────────────────────────────────────────────────

/**
 * Crea les compres de tots els períodes vençuts fins a `today` (aaaa-mm-dd) que
 * encara no s'han fet. Es pot cridar tantes vegades com calgui: no duplica.
 */
export async function runRecurringContributions(today = new Date().toISOString().slice(0, 10), opts: { portfolioId?: string } = {}): Promise<RunSummary> {
  const summary: RunSummary = { created: [], pending: [], failed: [] };
  const plans = (await listPlans(opts.portfolioId)).filter(p => p.active);
  if (!plans.length) return summary;
  const done = new Set((await listRuns(plans.map(p => p.id))).map(r => `${r.planId}|${r.period}`));
  const navCache = new Map<string, NavPoint[]>();

  for (const plan of plans) {
    const due = scheduledDates(plan, today).filter(d => !done.has(`${plan.id}|${d.period}`));
    if (!due.length) continue;
    if (!navCache.has(plan.isin)) navCache.set(plan.isin, await getNavs(plan.isin, plan.startDate));
    const navs = navCache.get(plan.isin)!;

    for (const d of due) {
      const nav = navForOrder(navs, d.date);
      if (!nav || nav.date > today) {
        summary.pending.push({ planId: plan.id, portfolioId: plan.portfolioId, isin: plan.isin, period: d.period, scheduled: d.date });
        continue;
      }
      const units = r6(plan.amount / nav.nav);
      const createdAt = new Date().toISOString();
      try {
        if (!await claimRun({ planId: plan.id, period: d.period, navDate: nav.date, nav: nav.nav, units, amount: plan.amount, createdAt })) continue;
      } catch (err) {
        summary.failed.push({ planId: plan.id, period: d.period, error: err instanceof Error ? err.message : String(err) });
        continue;
      }
      let txId: string | undefined;
      let newHoldingId: string | undefined;
      try {
        const portfolio = await getPortfolioById(plan.portfolioId);
        if (!portfolio) throw new Error('La cartera no existeix');
        const h = portfolio.holdings.find(x => x.assetIsin === plan.isin && (!plan.broker || x.broker.toLowerCase() === plan.broker.toLowerCase()))
          ?? portfolio.holdings.find(x => x.assetIsin === plan.isin);
        if (!h) {
          const nh = await addHolding(plan.portfolioId, {
            assetIsin: plan.isin, assetName: plan.assetName || plan.isin, assetCategory: 'Sense categoria', broker: plan.broker,
            quantity: units, avgEntryPrice: nav.nav, currentPrice: nav.nav, priceLastUpdated: nav.date, priceSource: 'manual',
            currency: nav.currency || 'EUR', notes: `${RECURRING_TAG} creada per la primera compra periòdica`,
          });
          newHoldingId = nh.id;
        }
        const tx = await addTransaction(plan.portfolioId, {
          holdingId: h?.id ?? newHoldingId, operationType: 'buy', ticker: plan.isin, assetName: plan.assetName || h?.assetName, date: nav.date,
          quantity: units, priceEur: nav.nav, totalEur: plan.amount, commission: 0, broker: plan.broker || h?.broker || '',
          notes: `${RECURRING_TAG} ${plan.frequency === 'monthly' ? 'mensual' : 'trimestral'}, ordre del ${d.date.split('-').reverse().join('/')}, VL del ${nav.date.split('-').reverse().join('/')}`,
        });
        txId = tx.id;
        if (h) {
          const qty = r6(h.quantity + units);
          const newer = !h.priceLastUpdated || nav.date >= h.priceLastUpdated.slice(0, 10);
          await updateHolding(h.id, plan.portfolioId, {
            quantity: qty, avgEntryPrice: r6((h.quantity * h.avgEntryPrice + plan.amount) / qty),
            ...(newer ? { currentPrice: nav.nav, priceLastUpdated: nav.date } : {}),
          });
        }
        await finishRun(plan.id, d.period, txId!);
        summary.created.push({ planId: plan.id, portfolioId: plan.portfolioId, isin: plan.isin, period: d.period, navDate: nav.date, units, amount: plan.amount });
      } catch (err) {
        // Es desfà la compra i s'allibera el període perquè es torni a provar l'endemà
        if (txId) await removeTransaction(txId, plan.portfolioId).catch(() => {});
        if (newHoldingId) await removeHolding(newHoldingId, plan.portfolioId).catch(() => {});
        await releaseRun(plan.id, d.period).catch(() => {});
        summary.failed.push({ planId: plan.id, period: d.period, error: err instanceof Error ? err.message : String(err) });
      }
    }
  }
  return summary;
}
