// lib/opsAlerts.ts — avisos d'operació i còpia de seguretat setmanal.
//
// Per què (revisió 2026-12-01): si una gestora canviava la web o la tasca diària
// fallava, ningú se n'assabentava; i amb el pla gratuït de Supabase no hi ha cap
// còpia de seguretat que l'admin pugui descarregar.
import { gzipSync } from 'node:zlib';
import { getDb } from './supabase';
import { sendBackupToAdmin, sendNavAlertToAdmin, type EmailResult } from './emails';
import { STALE_WORKDAYS, workdaysAfter, type AutoUpdateSummary } from './navAutoUpdate';
import { MANUAL_ONLY } from './navFeeds';

/**
 * Fons que necessiten l'admin: els que han fallat o porten massa dies sense preu.
 * Els que només es poden entrar a mà només s'avisen els dilluns (si no, cada dia
 * arribaria el mateix correu).
 */
export function navProblems(s: Pick<AutoUpdateSummary, 'funds' | 'today'>, weekday = new Date(`${s.today}T12:00:00Z`).getUTCDay()) {
  return s.funds.filter(f => {
    if (f.status === 'failed' || f.status === 'stale') return true;
    if (f.status === 'manual') {
      const behind = f.lastDate ? workdaysAfter(f.lastDate, s.today) > STALE_WORKDAYS : true;
      return behind && weekday === 1;
    }
    return false;
  });
}

/** Envia l'avís si cal. Mai llença. */
export async function alertNavProblems(s: AutoUpdateSummary): Promise<EmailResult | null> {
  const problems = navProblems(s);
  if (!problems.length) return null;
  return sendNavAlertToAdmin({ date: s.today, problems }).catch(e => ({ success: false, error: String(e) }));
}

export async function alertNavFailure(error: string, today = new Date().toISOString().slice(0, 10)): Promise<EmailResult> {
  return sendNavAlertToAdmin({ date: today, problems: [], error }).catch(e => ({ success: false, error: String(e) }));
}

/** Taules amb dades dels clients. fund_navs només per als fons entrats a mà (la resta es tornen a descarregar). */
export const BACKUP_TABLES = [
  'users', 'leads', 'client_consents', 'client_activity', 'client_feedback', 'client_portfolios', 'client_holdings',
  'client_transactions', 'client_proposals', 'portfolio_snapshots', 'monthly_reports', 'reports',
  'advisor_notes', 'notifications', 'portfolios', 'audit_log',
] as const;

/** Columnes que no surten mai de la base de dades. */
const SECRET_COLUMNS: Record<string, string[]> = { users: ['password_hash', 'totp_secret'] };

export function stripSecrets(table: string, rows: Record<string, unknown>[]): Record<string, unknown>[] {
  const drop = SECRET_COLUMNS[table];
  if (!drop) return rows;
  return rows.map(r => Object.fromEntries(Object.entries(r).filter(([k]) => !drop.includes(k))));
}

export async function buildBackup(now = new Date()): Promise<{ filename: string; content: Buffer; counts: Record<string, number> }> {
  const db = getDb();
  if (!db) throw new Error('Sense base de dades');
  const tables: Record<string, Record<string, unknown>[]> = {};
  const counts: Record<string, number> = {};
  for (const t of BACKUP_TABLES) {
    const rows: Record<string, unknown>[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from(t).select('*').range(from, from + 999);
      if (error) {
        // Una taula que no existeix no ha de tombar la còpia de les altres
        if (/does not exist|schema cache/i.test(error.message)) break;
        throw new Error(`${t}: ${error.message}`);
      }
      rows.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    tables[t] = stripSecrets(t, rows);
    counts[t] = rows.length;
  }
  // Preus entrats a mà: no hi ha cap font automàtica per recuperar-los
  const manual: Record<string, unknown>[] = [];
  const manualIsins = Object.keys(MANUAL_ONLY);
  for (let from = 0; manualIsins.length; from += 1000) {
    const { data, error } = await db.from('fund_navs').select('*').in('isin', manualIsins).order('isin').order('nav_date').range(from, from + 999);
    if (error) throw new Error(`fund_navs: ${error.message}`);
    manual.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  tables.fund_navs = manual;
  counts['fund_navs (només fons entrats a mà)'] = manual.length;
  const date = now.toISOString().slice(0, 10);
  const json = JSON.stringify({ app: 'factor-otc', version: 1, createdAt: now.toISOString(), tables });
  return { filename: `factor-otc-copia-${date}.json.gz`, content: gzipSync(json), counts };
}

export async function sendWeeklyBackup(now = new Date()): Promise<EmailResult & { counts?: Record<string, number> }> {
  const b = await buildBackup(now);
  const r = await sendBackupToAdmin({ date: now.toISOString().slice(0, 10), ...b });
  return { ...r, counts: b.counts };
}
