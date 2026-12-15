// Correu mensual automàtic als clients (lib/monthlyDigest.ts).
// GET  → vista prèvia: les xifres del mes passat de cada client (no envia res).
// POST → prova: envia el correu de cada client a l'ADMIN_EMAIL (mai al client).
// L'enviament real el fa sol el cron diari dels preus, del dia 5 al 15.
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/authOptions';
import { runMonthlyDigests } from '@/lib/monthlyDigestRunner';
import { monthlyDigestEnabled, DIGEST_FIRST_DAY, DIGEST_LAST_DAY } from '@/lib/monthlyDigest';
import { getAuditLog } from '@/lib/auditLog';
import { rateLimit, rateLimitResponse } from '@/lib/rateLimiter';

type S = { user?: { id?: string; role?: string } } | null;
const NO_STORE = { 'Cache-Control': 'no-store' };

async function admin() {
  const s = await getServerSession(authOptions) as S;
  return s?.user?.role === 'admin' ? s : null;
}

export async function GET() {
  if (!(await admin())) return NextResponse.json({ error: 'No autoritzat' }, { status: 401 });
  const run = await runMonthlyDigests('preview');
  const log = await getAuditLog({ action: 'email.monthly_digest', since: `${run.month}-01T00:00:00Z`, limit: 1000 });
  const sentAt: Record<string, string> = {};
  for (const e of log) if (e.metadata?.ok === true && e.userId && !sentAt[e.userId]) sentAt[e.userId] = e.timestamp;
  return NextResponse.json({
    month: run.month, enabled: monthlyDigestEnabled(), window: [DIGEST_FIRST_DAY, DIGEST_LAST_DAY],
    results: run.results.map(r => ({ ...r, sentAt: sentAt[r.userId] ?? null })),
  }, { headers: NO_STORE });
}

export async function POST() {
  const s = await admin();
  if (!s) return NextResponse.json({ error: 'No autoritzat' }, { status: 401 });
  const rl = rateLimit(`admin-digest-test:${s.user?.id ?? 'admin'}`, 3, 10 * 60_000);
  if (!rl.ok) return rateLimitResponse(rl.resetInMs);
  const run = await runMonthlyDigests('test');
  return NextResponse.json({
    month: run.month,
    sent: run.results.filter(r => r.status === 'enviat').map(r => r.name),
    pending: run.results.filter(r => r.status === 'falten-preus').map(r => r.name),
    failed: run.results.filter(r => r.status === 'error').map(r => ({ name: r.name, error: r.error })),
  }, { headers: NO_STORE });
}
