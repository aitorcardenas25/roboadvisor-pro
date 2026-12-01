// Tasca programada de Vercel (vercel.json → crons): cada dilluns a les 06:00 UTC
// envia a l'admin (ADMIN_EMAIL) una còpia de seguretat de les dades dels clients.
// Mateixa seguretat que /api/cron/fund-navs: cal CRON_SECRET.
import { NextRequest, NextResponse } from 'next/server';
import { sendWeeklyBackup } from '@/lib/opsAlerts';
import { logAuditEventAndWait } from '@/lib/auditLog';

export const maxDuration = 120;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: 'Falta configurar CRON_SECRET' }, { status: 503 });
  if ((req.headers.get('authorization') ?? '') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'No autoritzat' }, { status: 401 });
  }
  try {
    const r = await sendWeeklyBackup();
    await logAuditEventAndWait('system.backup_sent', { resource: 'backup', metadata: { success: r.success, error: r.error, counts: r.counts } });
    return NextResponse.json({ ok: r.success, error: r.error, counts: r.counts }, { status: r.success ? 200 : 502 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[cron/backup]', msg);
    await logAuditEventAndWait('system.backup_sent', { resource: 'backup', metadata: { success: false, error: msg } }).catch(() => {});
    return NextResponse.json({ error: 'No s\'ha pogut fer la còpia' }, { status: 500 });
  }
}
