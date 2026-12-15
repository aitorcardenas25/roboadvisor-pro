// lib/monthlyDigestRunner.ts
// Envia (o prova) el correu mensual de cada client. Vegeu lib/monthlyDigest.ts.
import { getAllUsers } from './users';
import { getPortfolioByClientId } from './clientPortfolios';
import { loadPortfolioNavs } from './portfolioExcel';
import { valuationSeries } from './portfolioValuation';
import { getConsent } from './betaConsent';
import { getAuditLog, logAuditEventAndWait } from './auditLog';
import { madridDay } from './betaActivity';
import {
  buildMonthlyDigest, monthEndPricesReady, previousMonth, digestKey, inDigestWindow, monthlyDigestEnabled, type MonthlyDigest,
} from './monthlyDigest';
import { sendMonthlyDigest, sendMonthlyDigestTestToAdmin, sendMonthlyDigestSummaryToAdmin } from './emails';

export type DigestMode = 'cron' | 'test' | 'preview';

export interface DigestClientResult {
  userId: string;
  name:   string;
  status: 'enviat' | 'ja-enviat' | 'falten-preus' | 'sense-consentiment' | 'error' | 'vista-previa';
  error?: string;
  digest?: MonthlyDigest;
}

export interface DigestRun {
  month:   string;
  skipped?: string;              // per què no s'ha fet res (fora de dates, apagat)
  results: DigestClientResult[];
}

/**
 * mode 'cron'    → envia als clients que encara no el tenen aquest mes (només dies 5-15).
 * mode 'test'    → envia el de cada client a l'admin (sempre, per revisar-lo).
 * mode 'preview' → no envia res: retorna les xifres de cada client.
 */
export async function runMonthlyDigests(mode: DigestMode, now = new Date()): Promise<DigestRun> {
  const today = madridDay(now);
  const month = previousMonth(today);
  if (mode === 'cron') {
    if (!monthlyDigestEnabled()) return { month, skipped: 'Apagat (MONTHLY_CLIENT_EMAIL=off)', results: [] };
    if (!inDigestWindow(today)) return { month, skipped: 'Només s\'envia del dia 5 al 15', results: [] };
  }

  const clients = (await getAllUsers()).filter(u => u.role === 'client' && u.active && !!u.email);
  const already = new Set<string>();
  if (mode === 'cron') {
    const log = await getAuditLog({ action: 'email.monthly_digest', since: `${month}-01T00:00:00Z`, limit: 1000 });
    for (const e of log) if (e.metadata?.ok === true && e.resource) already.add(e.resource);
  }

  const results: DigestClientResult[] = [];
  for (const u of clients) {
    const key = digestKey(u.id, month);
    try {
      const portfolio = await getPortfolioByClientId(u.id);
      if (!portfolio?.holdings.length) continue;               // sense cartera: res a explicar
      if (mode === 'cron' && already.has(key)) { results.push({ userId: u.id, name: u.name, status: 'ja-enviat' }); continue; }
      if (mode === 'cron' && !(await getConsent(u.id))) { results.push({ userId: u.id, name: u.name, status: 'sense-consentiment' }); continue; }
      const navs = await loadPortfolioNavs(portfolio);
      const digest = monthEndPricesReady(portfolio.holdings, portfolio.transactions, navs, month)
        ? buildMonthlyDigest(valuationSeries(portfolio.holdings, portfolio.transactions, navs).points, month)
        : null;
      if (!digest) { results.push({ userId: u.id, name: u.name, status: 'falten-preus' }); continue; }
      if (mode === 'preview') { results.push({ userId: u.id, name: u.name, status: 'vista-previa', digest }); continue; }

      const r = mode === 'test'
        ? await sendMonthlyDigestTestToAdmin(u.name, digest, u.username)
        : await sendMonthlyDigest(u.email, u.name, digest, u.username);
      if (mode === 'cron') {
        await logAuditEventAndWait('email.monthly_digest', {
          userId: u.id, userEmail: u.email, resource: key,
          metadata: { ok: r.success, error: r.error, clientId: u.id, month },
        });
      }
      results.push({ userId: u.id, name: u.name, status: r.success ? 'enviat' : 'error', error: r.error, digest });
    } catch (err) {
      results.push({ userId: u.id, name: u.name, status: 'error', error: err instanceof Error ? err.message : String(err) });
    }
  }

  // Resum a l'admin només si aquest cop s'ha enviat (o ha fallat) algun correu real
  if (mode === 'cron') {
    const sent = results.filter(r => r.status === 'enviat').map(r => r.name);
    const failed = results.filter(r => r.status === 'error').map(r => ({ name: r.name, error: r.error ?? 'Error' }));
    if (sent.length || failed.length) await sendMonthlyDigestSummaryToAdmin(month, sent, failed).catch(() => {});
  }
  return { month, results };
}
