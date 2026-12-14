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
  /** Posició que la compra actualitza i quantitat que tenia abans (per recuperar una execució interrompuda). */
  holdingId?: string;
  qtyBefore?: number;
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
let _lock: { token: string; expires: number } | null = null;

/** Només per als tests: deixa un període reservat com si l'execució s'hagués tallat. */
export function _reserveRunForTest(run: RecurringRun) { _runs.push({ ...run }); }

/** Només per als tests (mode sense BD). */
export function _resetRecurringMemory() { _plans.length = 0; _runs.length = 0; _lock = null; }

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
    holdingId: (r.holding_id as string) ?? undefined, qtyBefore: r.qty_before == null ? undefined : Number(r.qty_before),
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
    plan_id: run.planId, period: run.period, nav_date: run.navDate, nav: run.nav, units: run.units, amount: run.amount,
    holding_id: run.holdingId ?? null, qty_before: run.qtyBefore ?? null, created_at: run.createdAt,
  });
  if (!error) return true;
  if ((error as { code?: string }).code === '23505') return false;   // clau duplicada: ja fet
  throw new Error(error.message);
}

async function finishRun(planId: string, period: string, txId: string): Promise<void> {
  const db = getDb();
  if (!db) { const r = _runs.find(x => x.planId === planId && x.period === period); if (r) r.txId = txId; return; }
  const { error } = await db.from('client_recurring_runs').update({ tx_id: txId }).eq('plan_id', planId).eq('period', period);
  if (error) throw new Error(error.message);
}

async function releaseRun(planId: string, period: string): Promise<void> {
  const db = getDb();
  if (!db) { const i = _runs.findIndex(x => x.planId === planId && x.period === period); if (i > -1) _runs.splice(i, 1); return; }
  await db.from('client_recurring_runs').delete().eq('plan_id', planId).eq('period', period);
}

// ─── Bloqueig ─────────────────────────────────────────────────────────────────
//
// El cron i el botó de l'admin poden coincidir. Només una execució alhora: així
// dues compres no llegeixen la mateixa quantitat d'una posició i es trepitgen.

const LOCK_NAME = 'recurring-contributions';
const LOCK_MS = 10 * 60 * 1000;

async function acquireLock(): Promise<string | null> {
  const token = rid() + rid();
  const now = Date.now();
  const db = getDb();
  if (!db) {
    if (_lock && _lock.expires > now) return null;
    _lock = { token, expires: now + LOCK_MS };
    return token;
  }
  // Un bloqueig caducat (procés mort) s'allibera abans d'intentar-ho.
  await db.from('app_locks').delete().eq('name', LOCK_NAME).lt('expires_at', new Date(now).toISOString());
  const { error } = await db.from('app_locks').insert({ name: LOCK_NAME, token, expires_at: new Date(now + LOCK_MS).toISOString() });
  if (!error) return token;
  if ((error as { code?: string }).code === '23505') return null;
  throw new Error(error.message);
}

async function releaseLock(token: string): Promise<void> {
  const db = getDb();
  if (!db) { if (_lock?.token === token) _lock = null; return; }
  await db.from('app_locks').delete().eq('name', LOCK_NAME).eq('token', token);
}

// ─── Execució ─────────────────────────────────────────────────────────────────

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const orderNote = (plan: RecurringPlan, orderDate: string, navDate: string) =>
  `${RECURRING_TAG} ${plan.frequency === 'monthly' ? 'mensual' : 'trimestral'}, ordre del ${orderDate.split('-').reverse().join('/')}, VL del ${navDate.split('-').reverse().join('/')}`;

/**
 * Una execució anterior es va aturar a mig fer (p. ex. el servidor la va tallar):
 * el període està reservat però sense compra completada. Com que tenim el
 * bloqueig, ningú més hi treballa. Si la compra no es va arribar a escriure,
 * s'allibera el període (es tornarà a fer); si es va escriure, es completa.
 */
async function recoverRun(run: RecurringRun, plan: RecurringPlan | undefined): Promise<'released' | 'completed'> {
  if (!plan) { await releaseRun(run.planId, run.period); return 'released'; }
  const portfolio = await getPortfolioById(plan.portfolioId);
  const tx = portfolio?.transactions.find(t =>
    t.operationType === 'buy' && t.ticker === plan.isin && t.date === run.navDate && near(t.quantity, run.units)
    && (t.notes ?? '').startsWith(RECURRING_TAG) && (!run.holdingId || t.holdingId === run.holdingId));
  if (!portfolio || !tx) { await releaseRun(run.planId, run.period); return 'released'; }
  const h = portfolio.holdings.find(x => x.id === (run.holdingId ?? tx.holdingId));
  // La compra hi és però la posició no es va arribar a actualitzar.
  if (h && run.qtyBefore != null && near(h.quantity, run.qtyBefore)) {
    const qty = r6(h.quantity + run.units);
    await updateHolding(h.id, plan.portfolioId, { quantity: qty, avgEntryPrice: r6((h.quantity * h.avgEntryPrice + run.amount) / qty) });
  }
  await finishRun(run.planId, run.period, tx.id);
  return 'completed';
}

/**
 * Crea les compres de tots els períodes vençuts fins a `today` (aaaa-mm-dd) que
 * encara no s'han fet. Es pot cridar tantes vegades com calgui: no duplica.
 * Si ja n'hi ha una altra en marxa, no fa res i retorna `busy`.
 */
export async function runRecurringContributions(today = new Date().toISOString().slice(0, 10), opts: { portfolioId?: string } = {}): Promise<RunSummary & { busy?: boolean; recovered?: number }> {
  const summary: RunSummary & { busy?: boolean; recovered?: number } = { created: [], pending: [], failed: [] };
  const lock = await acquireLock();
  if (!lock) return { ...summary, busy: true };
  try {
    await runLocked(today, opts, summary);
  } finally {
    await releaseLock(lock).catch(() => {});
  }
  return summary;
}

async function runLocked(today: string, opts: { portfolioId?: string }, summary: RunSummary & { recovered?: number }): Promise<void> {
  const all = await listPlans(opts.portfolioId);
  const plans = all.filter(p => p.active);
  if (!plans.length) return;
  const runs = await listRuns(all.map(p => p.id));

  // Períodes reservats sense compra completada: execució anterior interrompuda.
  let recovered = 0;
  for (const run of runs.filter(r => !r.txId)) {
    try {
      if (await recoverRun(run, all.find(p => p.id === run.planId)) === 'completed') { run.txId = 'recovered'; recovered++; }
    } catch (err) {
      summary.failed.push({ planId: run.planId, period: run.period, error: `Recuperació: ${err instanceof Error ? err.message : String(err)}` });
      run.txId = 'blocked';   // no es torna a comprar fins que es resolgui
    }
  }
  if (recovered) summary.recovered = recovered;
  const done = new Set(runs.filter(r => r.txId).map(r => `${r.planId}|${r.period}`));

  // Històric de VL des de la data d'inici més antiga de cada ISIN (diversos plans poden compartir fons).
  const fromByIsin = new Map<string, string>();
  for (const p of plans) {
    const prev = fromByIsin.get(p.isin);
    if (!prev || p.startDate < prev) fromByIsin.set(p.isin, p.startDate);
  }
  const navCache = new Map<string, NavPoint[]>();

  for (const plan of plans) {
    const due = scheduledDates(plan, today).filter(d => !done.has(`${plan.id}|${d.period}`));
    if (!due.length) continue;
    if (!navCache.has(plan.isin)) navCache.set(plan.isin, await getNavs(plan.isin, fromByIsin.get(plan.isin)!));
    const navs = navCache.get(plan.isin)!;

    for (const d of due) {
      const nav = navForOrder(navs, d.date);
      if (!nav || nav.date > today) {
        summary.pending.push({ planId: plan.id, portfolioId: plan.portfolioId, isin: plan.isin, period: d.period, scheduled: d.date });
        continue;
      }
      const units = r6(plan.amount / nav.nav);
      let claimed = false;
      let txId: string | undefined;
      let newHoldingId: string | undefined;
      let before: { id: string; quantity: number; avgEntryPrice: number } | undefined;
      let holdingUpdated = false;
      try {
        const portfolio = await getPortfolioById(plan.portfolioId);
        if (!portfolio) throw new Error('La cartera no existeix');
        let h = portfolio.holdings.find(x => x.assetIsin === plan.isin && (!plan.broker || x.broker.toLowerCase() === plan.broker.toLowerCase()))
          ?? portfolio.holdings.find(x => x.assetIsin === plan.isin);
        if (!h) {
          // Posició nova amb quantitat 0: la quantitat només canvia en un sol punt (més avall).
          h = await addHolding(plan.portfolioId, {
            assetIsin: plan.isin, assetName: plan.assetName || plan.isin, assetCategory: 'Sense categoria', broker: plan.broker,
            quantity: 0, avgEntryPrice: nav.nav, currentPrice: nav.nav, priceLastUpdated: nav.date, priceSource: 'manual',
            currency: nav.currency || 'EUR', notes: `${RECURRING_TAG} creada per la primera compra periòdica`,
          });
          newHoldingId = h.id;
        }
        before = { id: h.id, quantity: h.quantity, avgEntryPrice: h.avgEntryPrice };
        claimed = await claimRun({ planId: plan.id, period: d.period, navDate: nav.date, nav: nav.nav, units, amount: plan.amount, holdingId: h.id, qtyBefore: h.quantity, createdAt: new Date().toISOString() });
        if (!claimed) {
          if (newHoldingId) await removeHolding(newHoldingId, plan.portfolioId).catch(() => {});
          continue;
        }
        const tx = await addTransaction(plan.portfolioId, {
          holdingId: h.id, operationType: 'buy', ticker: plan.isin, assetName: plan.assetName || h.assetName, date: nav.date,
          quantity: units, priceEur: nav.nav, totalEur: plan.amount, commission: 0, broker: plan.broker || h.broker || '',
          notes: orderNote(plan, d.date, nav.date),
        });
        txId = tx.id;
        const qty = r6(h.quantity + units);
        const newer = !h.priceLastUpdated || nav.date >= h.priceLastUpdated.slice(0, 10);
        await updateHolding(h.id, plan.portfolioId, {
          quantity: qty, avgEntryPrice: r6((h.quantity * h.avgEntryPrice + plan.amount) / qty),
          ...(newer ? { currentPrice: nav.nav, priceLastUpdated: nav.date } : {}),
        });
        holdingUpdated = true;
        await finishRun(plan.id, d.period, txId);
        summary.created.push({ planId: plan.id, portfolioId: plan.portfolioId, isin: plan.isin, period: d.period, navDate: nav.date, units, amount: plan.amount });
      } catch (err) {
        // Es desfà tot i s'allibera el període perquè es torni a provar l'endemà
        if (holdingUpdated && before && !newHoldingId) {
          await updateHolding(before.id, plan.portfolioId, { quantity: before.quantity, avgEntryPrice: before.avgEntryPrice }).catch(() => {});
        }
        if (txId) await removeTransaction(txId, plan.portfolioId).catch(() => {});
        if (newHoldingId) await removeHolding(newHoldingId, plan.portfolioId).catch(() => {});
        if (claimed) await releaseRun(plan.id, d.period).catch(() => {});
        summary.failed.push({ planId: plan.id, period: d.period, error: err instanceof Error ? err.message : String(err) });
      }
    }
  }
}
