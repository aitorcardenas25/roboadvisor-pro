// Sol·licituds de revisió del client (botó «Demanar revisió» de la cartera).
// GET  → les seves sol·licituds obertes i els dies que pot triar.
// POST → nova sol·licitud: tota la cartera o un fons que té, dia (mínim 3 dies
//        després d'avui) i franja. Només s'avisa l'Aitor per correu.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getClientTarget, consentRequiredResponse, isPreviewSession, previewReadOnly } from '@/lib/clientTarget';
import { rateLimit } from '@/lib/rateLimiter';
import {
  availableDates, dateIssue, dateLabel, isOpen, listReviewRequests, saveReviewRequest,
  CONTACT_LABEL, CONTACT_MODES, MAX_OPEN_PER_CLIENT, SLOTS, SLOT_LABEL,
} from '@/lib/reviewRequests';
import { getPortfolioByClientId } from '@/lib/clientPortfolios';
import { sendReviewRequestToAdmin } from '@/lib/emails';
import { logAuditEvent } from '@/lib/auditLog';

const BodySchema = z.object({
  scope:       z.enum(['cartera', 'fons']),
  isin:        z.string().max(20).optional().nullable(),
  date:        z.string().max(10),
  slot:        z.enum(SLOTS),
  contactMode: z.enum(CONTACT_MODES),
  message:     z.string().max(1000).optional().nullable(),
}).strict();

export async function GET() {
  const t = await getClientTarget();
  if (!t) return NextResponse.json({ error: 'No autoritzat' }, { status: 401 });
  const noConsent = await consentRequiredResponse(t);
  if (noConsent) return noConsent;
  const open = await listReviewRequests(t.id).then(rs => rs.filter(isOpen)).catch(() => []);
  return NextResponse.json({ open, dates: availableDates(), maxOpen: MAX_OPEN_PER_CLIENT }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest) {
  if (await isPreviewSession()) return previewReadOnly();
  const t = await getClientTarget();
  if (!t || t.role !== 'client') return NextResponse.json({ error: 'No autoritzat' }, { status: 401 });
  const noConsent = await consentRequiredResponse(t);
  if (noConsent) return noConsent;
  if (!rateLimit(`review-request:${t.id}`, 5, 3_600_000).ok) {
    return NextResponse.json({ error: 'Ja has enviat diverses sol·licituds fa poc. Prova-ho d\'aquí una estona.' }, { status: 429 });
  }
  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Revisa el formulari: falta el dia, la franja o com vols fer la cita.' }, { status: 400 });
  const b = parsed.data;

  const issue = dateIssue(b.date);
  if (issue) return NextResponse.json({ error: issue }, { status: 400 });

  // Un fons només si el client el té a la cartera (no es pot demanar sobre fons d'altres).
  let fundName: string | null = null;
  let isin: string | null = null;
  if (b.scope === 'fons') {
    isin = (b.isin ?? '').trim().toUpperCase();
    const portfolio = await getPortfolioByClientId(t.id).catch(() => null);
    const h = portfolio?.holdings.find(x => x.assetIsin?.toUpperCase() === isin && x.quantity > 0);
    if (!h) return NextResponse.json({ error: 'Tria un fons de la teva cartera.' }, { status: 400 });
    fundName = h.assetName;
  }

  let open: number;
  try { open = (await listReviewRequests(t.id)).filter(isOpen).length; }
  catch { return NextResponse.json({ error: 'No s\'ha pogut desar. Torna-ho a provar més tard.' }, { status: 503 }); }
  if (open >= MAX_OPEN_PER_CLIENT) {
    return NextResponse.json({ error: `Ja tens ${open} revisions pendents. Quan l'Aitor les hagi fetes en podràs demanar més.` }, { status: 409 });
  }

  const row = await saveReviewRequest({ userId: t.id, scope: b.scope, isin, fundName, preferredDate: b.date, slot: b.slot, contactMode: b.contactMode, message: b.message });
  if (!row) return NextResponse.json({ error: 'No s\'ha pogut desar. Torna-ho a provar més tard.' }, { status: 500 });

  // El correu a l'Aitor no bloqueja la resposta: la sol·licitud ja és desada i surt a l'admin.
  const mail = await sendReviewRequestToAdmin({
    name: t.name ?? t.id, email: t.email,
    what: row.scope === 'cartera' ? 'Tota la cartera' : `${row.fundName} (${row.isin})`,
    date: dateLabel(row.preferredDate), slot: SLOT_LABEL[row.slot], contact: CONTACT_LABEL[row.contactMode], message: row.message,
  }).catch(e => ({ success: false, error: String(e) }));
  logAuditEvent('client.review_requested', {
    userId: t.id, userEmail: t.email ?? undefined, resource: row.id,
    metadata: { scope: row.scope, isin: row.isin, date: row.preferredDate, slot: row.slot, emailed: mail.success, ...(mail.success ? {} : { emailError: mail.error }) },
  });
  return NextResponse.json({ ok: true, request: row });
}
