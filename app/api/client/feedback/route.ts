// POST → el client envia la seva opinió sobre l'app (botó "Dóna'ns la teva opinió").
// Es desa a client_feedback i s'envia un correu a l'Aitor. L'admin la veu a Beta → Opinions.
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/authOptions';
import { isPreviewSession, previewReadOnly } from '@/lib/clientTarget';
import { getConsent } from '@/lib/betaConsent';
import { rateLimit } from '@/lib/rateLimiter';
import { saveFeedback, WILLING_TO_PAY, WTP_LABEL } from '@/lib/betaFeedback';
import { sendFeedbackToAdmin } from '@/lib/emails';
import { findUserById } from '@/lib/users';
import { logAuditEvent } from '@/lib/auditLog';

type S = { user?: { id?: string; email?: string | null; name?: string | null; role?: string } } | null;

const BodySchema = z.object({
  rating:       z.number().int().min(1).max(5),
  useful:       z.string().max(2000).optional().nullable(),
  confusing:    z.string().max(2000).optional().nullable(),
  willingToPay: z.enum(WILLING_TO_PAY).optional().nullable(),
  page:         z.string().max(200).optional().nullable(),
}).strict();

export async function POST(req: NextRequest) {
  if (await isPreviewSession()) return previewReadOnly();
  const session = await getServerSession(authOptions) as S;
  const u = session?.user;
  if (!u?.id || u.role !== 'client') return NextResponse.json({ error: 'No autoritzat' }, { status: 401 });
  if (!(await getConsent(u.id))) {
    return NextResponse.json({ error: 'Cal acceptar el consentiment de la beta', code: 'consent_required' }, { status: 403 });
  }
  // Com a màxim 5 opinions per hora per client (evita enviaments repetits per error).
  if (!rateLimit(`client-feedback:${u.id}`, 5, 3_600_000).ok) {
    return NextResponse.json({ error: 'Ja ens has enviat diverses opinions fa poc. Prova-ho d\'aquí una estona.' }, { status: 429 });
  }
  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Tria una puntuació de l\'1 al 5.' }, { status: 400 });

  const row = await saveFeedback({ userId: u.id, ...parsed.data });
  if (!row) return NextResponse.json({ error: 'No s\'ha pogut desar. Torna-ho a provar.' }, { status: 500 });

  const fresh = await findUserById(u.id).catch(() => null);
  const name = fresh?.name ?? u.name ?? u.id;
  // El correu no bloqueja la resposta al client: si falla, l'opinió ja és desada.
  const mail = await sendFeedbackToAdmin({
    name, email: u.email ?? null, rating: row.rating, useful: row.useful, confusing: row.confusing,
    willingToPay: row.willingToPay ? WTP_LABEL[row.willingToPay] : null, page: row.page,
  }).catch(e => ({ success: false, error: String(e) }));
  logAuditEvent('client.feedback_sent', {
    userId: u.id, userEmail: u.email ?? undefined, resource: row.id,
    metadata: { rating: row.rating, emailed: mail.success, ...(mail.success ? {} : { emailError: mail.error }) },
  });
  return NextResponse.json({ ok: true });
}
