// GET   → totes les sol·licituds de revisió dels clients, amb el nom.
// PATCH → canvia l'estat (nova → cita acordada → feta / cancel·lada).
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/authOptions';
import { getAllUsers } from '@/lib/users';
import { listReviewRequests, setReviewStatus, STATUSES } from '@/lib/reviewRequests';
import { logAuditEvent } from '@/lib/auditLog';

type S = { user?: { id?: string; email?: string | null; role?: string } } | null;

async function admin(): Promise<S> {
  const s = await getServerSession(authOptions) as S;
  return s?.user?.role === 'admin' ? s : null;
}

export async function GET() {
  if (!(await admin())) return NextResponse.json({ error: 'No autoritzat' }, { status: 401 });
  try {
    const [rows, users] = await Promise.all([listReviewRequests(), getAllUsers()]);
    const by = new Map(users.map(u => [u.id, u]));
    return NextResponse.json({
      items: rows.map(r => ({ ...r, name: by.get(r.userId)?.name ?? r.userId, email: by.get(r.userId)?.email ?? null })),
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const missing = /review_requests/.test(msg) && /exist|schema cache/i.test(msg);
    return NextResponse.json({ error: missing ? 'Falta crear la taula review_requests a Supabase (db/migrations/2026-12-15_review_requests.sql).' : 'No s\'han pogut carregar les sol·licituds.' }, { status: 503 });
  }
}

const PatchSchema = z.object({ id: z.string().min(1).max(80), status: z.enum(STATUSES) }).strict();

export async function PATCH(req: NextRequest) {
  const s = await admin();
  if (!s) return NextResponse.json({ error: 'No autoritzat' }, { status: 401 });
  const parsed = PatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Dades no vàlides' }, { status: 400 });
  const row = await setReviewStatus(parsed.data.id, parsed.data.status).catch(() => null);
  if (!row) return NextResponse.json({ error: 'No s\'ha trobat la sol·licitud' }, { status: 404 });
  logAuditEvent('admin.review_status_changed', {
    userId: s.user?.id, userEmail: s.user?.email ?? undefined, resource: row.id, metadata: { status: row.status },
  });
  return NextResponse.json({ ok: true, request: row });
}
