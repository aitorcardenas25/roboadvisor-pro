// Tasca programada de Vercel (vercel.json → crons): cada dia a les 12:00 UTC,
// és a dir, a les 13:00 de Madrid a l'hivern (14:00 a l'estiu), descarrega els
// valors liquidatius oficials del dia anterior i els desa a fund_navs.
//
// Seguretat: cal la variable CRON_SECRET a Vercel. Vercel l'envia com a
// "Authorization: Bearer …" i aquí es comprova. Sense la variable, la ruta no
// s'executa mai (la capçalera user-agent la pot posar qualsevol). A més, com a
// màxim una execució cada 30 minuts.
import { NextRequest, NextResponse } from 'next/server';
import { ranRecently, runNavAutoUpdate } from '@/lib/navAutoUpdate';
import { alertNavFailure, alertNavProblems } from '@/lib/opsAlerts';
import { logAuditEvent } from '@/lib/auditLog';
import { runRecurringContributions } from '@/lib/recurringContributions';
import { runMonthlyDigests } from '@/lib/monthlyDigestRunner';

export const maxDuration = 300;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error('[cron/fund-navs] falta la variable CRON_SECRET a Vercel: no s\'actualitzen els preus');
    return NextResponse.json({ error: 'Falta configurar CRON_SECRET' }, { status: 503 });
  }
  if ((req.headers.get('authorization') ?? '') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'No autoritzat' }, { status: 401 });
  }
  if (await ranRecently(30).catch(() => false)) {
    return NextResponse.json({ ok: true, skipped: 'Ja s\'ha executat fa menys de 30 minuts' });
  }
  try {
    const summary = await runNavAutoUpdate('cron');
    // Avís per correu a l'admin si algun fons ha fallat o porta dies sense preu
    const alert = await alertNavProblems(summary);
    if (alert) logAuditEvent('system.nav_alert_sent', { resource: 'fund_navs', metadata: { success: alert.success, error: alert.error } });
    // Aportacions periòdiques dels clients: amb els preus nous ja es poden fer
    // les compres que esperaven el VL. Un error aquí no fa fallar els preus.
    let recurring: { created: number; pending: number; failed: number; busy?: boolean } | null = null;
    try {
      const r = await runRecurringContributions();
      recurring = { created: r.created.length, pending: r.pending.length, failed: r.failed.length, ...(r.busy ? { busy: true } : {}) };
      if (r.created.length || r.failed.length) {
        logAuditEvent('portfolio.recurring_run', { resource: 'client_recurring_plans', metadata: { ...recurring, by: 'cron', failures: r.failed.slice(0, 10) } });
      }
    } catch (err) {
      console.error('[cron/fund-navs] aportacions periòdiques:', err instanceof Error ? err.message : err);
    }
    // Correu mensual als clients (dies 5-15, un cop per client i mes). Va després
    // dels preus perquè necessita el VL de final de mes. Un error aquí no fa fallar res.
    let digest: { month: string; sent: number; pending: number; failed: number; skipped?: string } | null = null;
    try {
      const d = await runMonthlyDigests('cron');
      digest = {
        month: d.month, skipped: d.skipped,
        sent: d.results.filter(r => r.status === 'enviat').length,
        pending: d.results.filter(r => r.status === 'falten-preus').length,
        failed: d.results.filter(r => r.status === 'error').length,
      };
    } catch (err) {
      console.error('[cron/fund-navs] correu mensual:', err instanceof Error ? err.message : err);
    }
    return NextResponse.json({ ok: true, counts: summary.counts, holdingsUpdated: summary.holdingsUpdated, recurring, digest });
  } catch (err) {
    console.error('[cron/fund-navs]', err instanceof Error ? err.message : err);
    await alertNavFailure(err instanceof Error ? err.message : String(err));
    return NextResponse.json({ error: 'No s\'ha pogut fer l\'actualització' }, { status: 500 });
  }
}
