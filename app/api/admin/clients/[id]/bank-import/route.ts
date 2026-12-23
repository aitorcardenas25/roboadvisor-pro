// Extracte del banc d'un client, des de la fitxa (només el propietari, l'Aitor;
// un admin limitat no veu els moviments).
// GET    → extracte pendent amb els moviments.
// POST   → l'Aitor puja l'extracte que el client li ha enviat (cal confirmar el permís del client).
// PUT    → desa les categories corregides (o moviments trets) sense aprovar.
// PATCH  → aprova: desa a la fitxa els totals per mes i categoria i esborra els moviments.
// DELETE → ?que=pendent descarta l'extracte; ?que=resum esborra els totals aprovats.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/authOptions';
import { getAdminActor, OWNER_ONLY_ERROR } from '@/lib/adminAccess';
import { findUserById } from '@/lib/users';
import { findLeadForUser, createLead, saveLeadQuestionnaire } from '@/lib/leads';
import { BankReviewSchema, BankUploadSchema, periodOf } from '@/lib/bankStatement';
import { getPendingImport, savePendingImport, updatePendingTransactions, deletePendingImport, approvedSummary } from '@/lib/bankImports';
import { pickFinanceFields } from '@/lib/budget';
import { logAuditEvent } from '@/lib/auditLog';

type P = { params: Promise<{ id: string }> };

type Guard = { error: NextResponse } | { actor: NonNullable<Awaited<ReturnType<typeof getAdminActor>>>; client: NonNullable<Awaited<ReturnType<typeof findUserById>>> };

async function guard(params: P['params']): Promise<Guard> {
  const actor = await getAdminActor(await getServerSession(authOptions) as never);
  if (!actor) return { error: NextResponse.json({ error: 'No autoritzat' }, { status: 401 }) };
  if (!actor.isOwner) return { error: NextResponse.json({ error: OWNER_ONLY_ERROR }, { status: 403 }) };
  const client = await findUserById((await params).id);
  if (!client || client.role !== 'client') return { error: NextResponse.json({ error: 'Client no trobat' }, { status: 404 }) };
  return { actor, client };
}

const view = (p: Awaited<ReturnType<typeof getPendingImport>>) => p && ({
  uploadedAt: p.uploadedAt, uploadedBy: p.uploadedBy, updatedAt: p.updatedAt, txCount: p.transactions.length,
  period: periodOf(p.transactions), transactions: p.transactions,
});

export async function GET(_req: NextRequest, { params }: P) {
  const g = await guard(params);
  if ('error' in g) return g.error;
  return NextResponse.json({ pending: view(await getPendingImport(g.client.id)) }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest, { params }: P) {
  const g = await guard(params);
  if ('error' in g) return g.error;
  const parsed = BankUploadSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Dades no vàlides' }, { status: 400 });
  const r = await savePendingImport(g.client.id, parsed.data.transactions, 'admin', parsed.data.fileCount ?? 1);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 500 });
  logAuditEvent('client.bank_import_uploaded', {
    userId: g.actor.id, userEmail: g.actor.email, metadata: { by: 'admin', clientId: g.client.id, txCount: parsed.data.transactions.length, clientPermission: true },
  });
  return NextResponse.json({ pending: view(r.pending) });
}

export async function PUT(req: NextRequest, { params }: P) {
  const g = await guard(params);
  if ('error' in g) return g.error;
  const parsed = BankReviewSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Dades no vàlides' }, { status: 400 });
  const next = await updatePendingTransactions(g.client.id, parsed.data.transactions);
  if (!next) return NextResponse.json({ error: 'No hi ha cap extracte pendent' }, { status: 404 });
  logAuditEvent('client.bank_import_reviewed', { userId: g.actor.id, userEmail: g.actor.email, metadata: { clientId: g.client.id, txCount: next.transactions.length } });
  return NextResponse.json({ pending: view(next) });
}

const ApproveSchema = z.object({ transactions: BankReviewSchema.shape.transactions.optional() }).strict();

export async function PATCH(req: NextRequest, { params }: P) {
  const g = await guard(params);
  if ('error' in g) return g.error;
  const parsed = ApproveSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Dades no vàlides' }, { status: 400 });
  const pending = await getPendingImport(g.client.id);
  if (!pending) return NextResponse.json({ error: 'No hi ha cap extracte pendent' }, { status: 404 });
  const txs = parsed.data.transactions ?? pending.transactions;

  let lead = await findLeadForUser(g.client.id, g.client.email);
  if (!lead) lead = await createLead({ name: g.client.name, email: g.client.email, interest: 'finances', source: 'admin' });
  const summary = approvedSummary(lead.questionnaireData?.bankSummary, txs);
  const next = { ...(lead.questionnaireData ?? {}), bankSummary: summary };
  if (!(await saveLeadQuestionnaire(lead.id, next))) return NextResponse.json({ error: 'No s\'han pogut desar els totals' }, { status: 500 });
  // Els moviments ja no calen: només queden els totals per mes i categoria.
  if (!(await deletePendingImport(g.client.id))) {
    return NextResponse.json({ error: 'Els totals s\'han desat, però els moviments no s\'han pogut esborrar. Torna a prémer «Aprovar» o «Descartar».' }, { status: 500 });
  }
  logAuditEvent('client.bank_import_approved', {
    userId: g.actor.id, userEmail: g.actor.email, resource: lead.id,
    metadata: { clientId: g.client.id, txCount: txs.length, months: summary.months.length },
  });
  return NextResponse.json({ pending: null, data: pickFinanceFields(next) });
}

export async function DELETE(req: NextRequest, { params }: P) {
  const g = await guard(params);
  if ('error' in g) return g.error;
  const what = req.nextUrl.searchParams.get('que');
  if (what === 'pendent') {
    if (!(await deletePendingImport(g.client.id))) return NextResponse.json({ error: 'No s\'ha pogut esborrar' }, { status: 500 });
    logAuditEvent('client.bank_import_deleted', { userId: g.actor.id, userEmail: g.actor.email, metadata: { by: 'admin', clientId: g.client.id, what } });
    return NextResponse.json({ pending: null });
  }
  if (what === 'resum') {
    const lead = await findLeadForUser(g.client.id, g.client.email);
    if (!lead) return NextResponse.json({ data: {} });
    const next = { ...(lead.questionnaireData ?? {}) };
    delete next.bankSummary;
    if (!(await saveLeadQuestionnaire(lead.id, next))) return NextResponse.json({ error: 'No s\'ha pogut esborrar' }, { status: 500 });
    logAuditEvent('client.bank_import_deleted', { userId: g.actor.id, userEmail: g.actor.email, resource: lead.id, metadata: { by: 'admin', clientId: g.client.id, what } });
    return NextResponse.json({ data: pickFinanceFields(next) });
  }
  return NextResponse.json({ error: 'Falta què cal esborrar' }, { status: 400 });
}
