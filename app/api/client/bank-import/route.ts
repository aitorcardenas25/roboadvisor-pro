// Extracte del banc del client («Les meves finances» → «Despesa real del banc»).
// GET    → si té un extracte pendent de revisió (i els seus moviments, només al
//          mateix client o a l'Aitor; mai a un admin limitat).
// POST   → el client puja els moviments (llegits al seu navegador). Queden
//          pendents fins que l'Aitor els revisa i aprova. Consentiment explícit.
// DELETE → ?que=pendent esborra l'extracte pendent; ?que=resum esborra els
//          totals ja aprovats de la fitxa.
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/authOptions';
import { getClientTarget, consentRequiredResponse, isPreviewSession, previewReadOnly } from '@/lib/clientTarget';
import { getAdminActor } from '@/lib/adminAccess';
import { BankUploadSchema, periodOf } from '@/lib/bankStatement';
import { getPendingImport, savePendingImport, deletePendingImport } from '@/lib/bankImports';
import { findLeadForUser, saveLeadQuestionnaire } from '@/lib/leads';
import { sendBankImportToAdmin } from '@/lib/emails';
import { logAuditEvent } from '@/lib/auditLog';
import { rateLimit, rateLimitResponse } from '@/lib/rateLimiter';
import { recordActivity } from '@/lib/betaActivity';
import { pickFinanceFields } from '@/lib/budget';

export async function GET() {
  const t = await getClientTarget();
  if (!t) return NextResponse.json({ error: 'No autoritzat' }, { status: 401 });
  const noConsent = await consentRequiredResponse(t);
  if (noConsent) return noConsent;
  const p = await getPendingImport(t.id).catch(() => null);
  if (!p) return NextResponse.json({ pending: null }, { headers: { 'Cache-Control': 'no-store' } });
  // A la «vista del client», els moviments només els veu el propietari (l'Aitor).
  let showTx = t.role === 'client';
  if (t.role === 'admin') showTx = !!(await getAdminActor(await getServerSession(authOptions) as never))?.isOwner;
  return NextResponse.json({
    pending: {
      uploadedAt: p.uploadedAt, uploadedBy: p.uploadedBy, txCount: p.transactions.length, period: periodOf(p.transactions),
      transactions: showTx ? p.transactions : undefined,
    },
  }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest) {
  if (await isPreviewSession()) return previewReadOnly();
  const t = await getClientTarget();
  if (!t || t.role !== 'client') return NextResponse.json({ error: 'No autoritzat' }, { status: 401 });
  const noConsent = await consentRequiredResponse(t);
  if (noConsent) return noConsent;
  const rl = rateLimit(`bank-import:${t.id}`, 10, 3_600_000);
  if (!rl.ok) return rateLimitResponse(rl.resetInMs);

  const parsed = BankUploadSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Dades no vàlides' }, { status: 400 });
  const r = await savePendingImport(t.id, parsed.data.transactions, 'client', parsed.data.fileCount ?? 1);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 500 });

  logAuditEvent('client.bank_import_uploaded', {
    userId: t.id, userEmail: t.email ?? undefined,
    metadata: { by: 'client', txCount: parsed.data.transactions.length, files: parsed.data.fileCount ?? 1, consent: true },
  });
  recordActivity(t.id, 'finances.update');
  sendBankImportToAdmin({ name: t.name ?? t.email ?? 'Client', email: t.email, txCount: r.pending.transactions.length, period: periodOf(r.pending.transactions) })
    .catch(() => undefined);
  return NextResponse.json({ pending: { uploadedAt: r.pending.uploadedAt, uploadedBy: r.pending.uploadedBy, txCount: r.pending.transactions.length, period: periodOf(r.pending.transactions), transactions: r.pending.transactions } });
}

export async function DELETE(req: NextRequest) {
  if (await isPreviewSession()) return previewReadOnly();
  const t = await getClientTarget();
  if (!t || t.role !== 'client') return NextResponse.json({ error: 'No autoritzat' }, { status: 401 });
  const what = req.nextUrl.searchParams.get('que');
  if (what === 'pendent') {
    if (!(await deletePendingImport(t.id))) return NextResponse.json({ error: 'No s\'ha pogut esborrar' }, { status: 500 });
    logAuditEvent('client.bank_import_deleted', { userId: t.id, userEmail: t.email ?? undefined, metadata: { by: 'client', what } });
    return NextResponse.json({ ok: true });
  }
  if (what === 'resum') {
    const lead = await findLeadForUser(t.id, t.email);
    if (!lead) return NextResponse.json({ ok: true, data: {} });
    const next = { ...(lead.questionnaireData ?? {}) };
    delete next.bankSummary;
    if (!(await saveLeadQuestionnaire(lead.id, next))) return NextResponse.json({ error: 'No s\'ha pogut esborrar' }, { status: 500 });
    logAuditEvent('client.bank_import_deleted', { userId: t.id, userEmail: t.email ?? undefined, resource: lead.id, metadata: { by: 'client', what } });
    return NextResponse.json({ ok: true, data: pickFinanceFields(next) });
  }
  return NextResponse.json({ error: 'Falta què cal esborrar' }, { status: 400 });
}
