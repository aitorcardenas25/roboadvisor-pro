// Aportacions periòdiques d'un client (lib/recurringContributions.ts).
// GET    → plans de la cartera + compres ja fetes + compres pendents de preu
// POST   → { action: 'create', plan } | { action: 'update', planId, patch } | { action: 'delete', planId } | { action: 'run' }
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/authOptions';
import { findUserById } from '@/lib/users';
import { getPortfolioByClientId } from '@/lib/clientPortfolios';
import { isValidIsin } from '@/lib/fundUniverse';
import {
  listPlans, listRuns, createPlan, updatePlan, deletePlan, runRecurringContributions, scheduledDates,
} from '@/lib/recurringContributions';
import { logAuditEvent, type AuditAction } from '@/lib/auditLog';

type S = { user?: { id?: string; email?: string; role?: string } } | null;
type P = { params: Promise<{ id: string }> };

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data no vàlida (aaaa-mm-dd)');
const PlanFields = z.object({
  isin:      z.string().trim().toUpperCase().refine(isValidIsin, 'ISIN no vàlid'),
  assetName: z.string().trim().max(200).default(''),
  amount:    z.number().positive('L\'import ha de ser positiu').max(1_000_000),
  frequency: z.enum(['monthly', 'quarterly']),
  day:       z.number().int().min(1).max(28, 'El dia ha de ser entre 1 i 28'),
  months:    z.array(z.number().int().min(1).max(12)).max(12).default([]),
  startDate: ymd,
  endDate:   ymd.optional(),
  active:    z.boolean().default(true),
  broker:    z.string().trim().max(100).default(''),
  notes:     z.string().trim().max(1000).optional(),
});
const quarterlyNeedsMonths = (p: { frequency?: string; months?: number[] }) => p.frequency !== 'quarterly' || (p.months?.length ?? 0) > 0;

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create'), plan: PlanFields.refine(quarterlyNeedsMonths, 'Tria en quins mesos compra') }),
  z.object({ action: z.literal('update'), planId: z.string().min(1), patch: PlanFields.partial().refine(quarterlyNeedsMonths, 'Tria en quins mesos compra') }),
  z.object({ action: z.literal('delete'), planId: z.string().min(1) }),
  z.object({ action: z.literal('run') }),
]);

async function context(params: P['params']) {
  const s = await getServerSession(authOptions) as S;
  if (s?.user?.role !== 'admin') return { error: NextResponse.json({ error: 'No autoritzat' }, { status: 401 }) };
  const client = await findUserById((await params).id);
  if (!client) return { error: NextResponse.json({ error: 'Client no trobat' }, { status: 404 }) };
  const portfolio = await getPortfolioByClientId(client.id);
  return { s, client, portfolio };
}

async function state(portfolioId: string) {
  const plans = await listPlans(portfolioId);
  const runs = await listRuns(plans.map(p => p.id));
  const today = new Date().toISOString().slice(0, 10);
  const done = new Set(runs.map(r => `${r.planId}|${r.period}`));
  // Propera ordre de cada pla (per ensenyar-la a l'admin)
  const next = Object.fromEntries(plans.map(p => {
    const horizon = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;
    const n = scheduledDates({ ...p, startDate: p.startDate > today ? p.startDate : today }, horizon).find(d => !done.has(`${p.id}|${d.period}`) && d.date >= today);
    return [p.id, n?.date ?? null];
  }));
  return { plans, runs, next };
}

export async function GET(_req: NextRequest, { params }: P) {
  const c = await context(params);
  if ('error' in c) return c.error;
  if (!c.portfolio) return NextResponse.json({ plans: [], runs: [], next: {}, pending: [], noPortfolio: true });
  // Compres vençudes que esperen el preu del fons (sense escriure res)
  const plans = await listPlans(c.portfolio.id);
  const runs = await listRuns(plans.map(p => p.id));
  const done = new Set(runs.map(r => `${r.planId}|${r.period}`));
  const today = new Date().toISOString().slice(0, 10);
  const pending = plans.filter(p => p.active).flatMap(p => scheduledDates(p, today)
    .filter(d => !done.has(`${p.id}|${d.period}`)).map(d => ({ planId: p.id, isin: p.isin, period: d.period, scheduled: d.date })));
  return NextResponse.json({ ...(await state(c.portfolio.id)), pending });
}

export async function POST(req: NextRequest, { params }: P) {
  const c = await context(params);
  if ('error' in c) return c.error;
  if (!c.portfolio) return NextResponse.json({ error: 'El client encara no té cartera: importa-la o aplica una proposta primer.' }, { status: 409 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Dades no vàlides' }, { status: 400 });
  const op = parsed.data;
  const portfolioId = c.portfolio.id;
  const own = async (planId: string) => (await listPlans(portfolioId)).some(p => p.id === planId);
  const audit = (action: AuditAction, metadata: Record<string, unknown>) => logAuditEvent(action, {
    userId: c.s.user?.id, userEmail: c.s.user?.email, resource: portfolioId, metadata: { clientId: c.client.id, ...metadata },
    ip: req.headers.get('x-forwarded-for')?.split(',')[0] ?? undefined,
  });

  switch (op.action) {
    case 'create': {
      const plan = await createPlan(portfolioId, op.plan);
      audit('portfolio.recurring_plan_created', { planId: plan.id, isin: plan.isin, amount: plan.amount, frequency: plan.frequency });
      break;
    }
    case 'update': {
      if (!await own(op.planId)) return NextResponse.json({ error: 'Pla no trobat' }, { status: 404 });
      await updatePlan(op.planId, op.patch);
      audit('portfolio.recurring_plan_updated', { planId: op.planId, fields: Object.keys(op.patch) });
      break;
    }
    case 'delete': {
      if (!await own(op.planId)) return NextResponse.json({ error: 'Pla no trobat' }, { status: 404 });
      await deletePlan(op.planId);
      audit('portfolio.recurring_plan_deleted', { planId: op.planId });
      break;
    }
    case 'run': {
      const summary = await runRecurringContributions(undefined, { portfolioId });
      if (summary.created.length || summary.failed.length) audit('portfolio.recurring_run', { created: summary.created.length, pending: summary.pending.length, failed: summary.failed.length, by: 'admin' });
      return NextResponse.json({ ...(await state(portfolioId)), summary });
    }
  }
  return NextResponse.json(await state(portfolioId));
}
