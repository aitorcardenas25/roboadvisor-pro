import { getDb } from './supabase';

export type AuditAction =
  | 'auth.login'
  | 'auth.logout'
  | 'report.generated'
  | 'report.email_sent'
  | 'portfolio.created'
  | 'portfolio.updated'
  | 'portfolio.deleted'
  | 'portfolio.imported'
  | 'portfolio.recurring_plan_created'
  | 'portfolio.recurring_plan_updated'
  | 'portfolio.recurring_plan_deleted'
  | 'portfolio.recurring_run'
  | 'proposal.saved'
  | 'proposal.approved'
  | 'proposal.applied'
  | 'proposal.shared'
  | 'client.created'
  | 'client.role_changed'
  | 'client.deactivated'
  | 'client.reactivated'
  | 'admin.access_revoked'
  | 'client.finances_updated'
  | 'client.data_exported'
  | 'client.deletion_requested'
  | 'client.consent_accepted'
  | 'client.feedback_sent'
  | 'client.review_requested'
  | 'admin.review_status_changed'
  | 'client.password_changed'
  | 'client.welcome_sent'
  | 'auth.password_link_created'
  | 'auth.password_set'
  | 'auth.password_reset_requested'
  | 'auth.2fa_enabled'
  | 'auth.2fa_disabled'
  | 'email.report_ready'
  | 'email.monthly_report'
  | 'email.monthly_digest'
  | 'client.expense_added'
  | 'client.bank_import_uploaded'
  | 'client.bank_import_reviewed'
  | 'client.bank_import_approved'
  | 'client.bank_import_deleted'
  | 'client.expense_removed'
  | 'client.wealth_updated'
  | 'client.preview_opened'
  | 'client.name_changed'
  | 'clients.exported'
  | 'newsletter.sent'
  | 'fund.created'
  | 'fund.updated'
  | 'fund.deleted'
  | 'fund.navs_saved'
  | 'fund.navs_deleted'
  | 'fund.navs_auto_update'
  | 'fund.navs_backfill'
  | 'system.backup_sent'
  | 'system.nav_alert_sent';

export interface AuditEntry {
  id:        string;
  timestamp: string;
  action:    AuditAction;
  userId:    string | null;
  userEmail: string | null;
  resource:  string | null;
  metadata:  Record<string, unknown>;
  ip:        string | null;
}

const MAX_ENTRIES = 1_000;
const _log: AuditEntry[] = [];

export function logAuditEvent(
  action: AuditAction,
  opts: {
    userId?:    string;
    userEmail?: string;
    resource?:  string;
    metadata?:  Record<string, unknown>;
    ip?:        string;
  } = {},
): AuditEntry {
  const entry: AuditEntry = {
    id:        `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    action,
    userId:    opts.userId    ?? null,
    userEmail: opts.userEmail ?? null,
    resource:  opts.resource  ?? null,
    metadata:  opts.metadata  ?? {},
    ip:        opts.ip        ?? null,
  };

  _log.unshift(entry);
  if (_log.length > MAX_ENTRIES) _log.pop();

  // Best-effort Supabase persistence (non-blocking)
  const db = getDb();
  if (db) {
    db.from('audit_log').insert({
      id:         entry.id,
      timestamp:  entry.timestamp,
      action:     entry.action,
      user_id:    entry.userId,
      user_email: entry.userEmail,
      resource:   entry.resource,
      metadata:   entry.metadata,
      ip:         entry.ip,
    }).then(({ error }) => {
      if (error) { /* silent — in-memory fallback is always populated */ }
    });
  }

  return entry;
}

/**
 * Com logAuditEvent, però espera que la fila quedi desada a Supabase. Per a
 * les tasques programades: en una funció serverless, una escriptura que no
 * s'espera es pot perdre quan la resposta ja ha sortit.
 */
export async function logAuditEventAndWait(
  action: AuditAction,
  opts: Parameters<typeof logAuditEvent>[1] = {},
): Promise<AuditEntry> {
  const entry: AuditEntry = {
    id:        `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    action,
    userId:    opts.userId    ?? null,
    userEmail: opts.userEmail ?? null,
    resource:  opts.resource  ?? null,
    metadata:  opts.metadata  ?? {},
    ip:        opts.ip        ?? null,
  };
  _log.unshift(entry);
  if (_log.length > MAX_ENTRIES) _log.pop();
  const db = getDb();
  if (db) {
    const { error } = await db.from('audit_log').insert({
      id: entry.id, timestamp: entry.timestamp, action: entry.action, user_id: entry.userId,
      user_email: entry.userEmail, resource: entry.resource, metadata: entry.metadata, ip: entry.ip,
    });
    if (error) console.error('[auditLog] no s\'ha pogut desar:', error.message);
  }
  return entry;
}

export interface GetAuditLogOpts {
  limit?:   number;
  action?:  AuditAction;
  userId?:  string;
  /** Accions fetes pel client o sobre el client (l'admin les desa amb resource o metadata.clientId). */
  clientId?: string;
  since?:   string;
  search?:  string;
}

export async function getAuditLog(opts: GetAuditLogOpts = {}): Promise<AuditEntry[]> {
  const db = getDb();

  if (db) {
    let query = db.from('audit_log').select('*').order('timestamp', { ascending: false });
    if (opts.action)  query = query.eq('action', opts.action);
    if (opts.userId)  query = query.eq('user_id', opts.userId);
    if (opts.clientId && /^[\w-]+$/.test(opts.clientId)) {
      const c = opts.clientId;
      query = query.or(`user_id.eq.${c},resource.eq.${c},metadata->>clientId.eq.${c}`);
    }
    if (opts.since)   query = query.gte('timestamp', opts.since);
    query = query.limit(opts.limit ?? 100);

    const { data, error } = await query;
    if (!error && data) {
      let entries = data.map((r: Record<string, unknown>) => ({
        id:        r.id as string,
        timestamp: r.timestamp as string,
        action:    r.action as AuditAction,
        userId:    r.user_id as string | null,
        userEmail: r.user_email as string | null,
        resource:  r.resource as string | null,
        metadata:  (r.metadata as Record<string, unknown>) ?? {},
        ip:        r.ip as string | null,
      }));
      if (opts.search) {
        const q = opts.search.toLowerCase();
        entries = entries.filter(e =>
          e.action.includes(q) ||
          e.userId?.toLowerCase().includes(q) ||
          e.userEmail?.toLowerCase().includes(q) ||
          e.resource?.toLowerCase().includes(q),
        );
      }
      return entries;
    }
  }

  // Fallback: in-memory
  let entries = [..._log];
  if (opts.action)  entries = entries.filter(e => e.action  === opts.action);
  if (opts.userId)  entries = entries.filter(e => e.userId  === opts.userId);
  if (opts.clientId) entries = entries.filter(e =>
    e.userId === opts.clientId || e.resource === opts.clientId || e.metadata?.clientId === opts.clientId);
  if (opts.since)   entries = entries.filter(e => e.timestamp >= opts.since!);
  if (opts.search) {
    const q = opts.search.toLowerCase();
    entries = entries.filter(e =>
      e.action.includes(q) ||
      e.userId?.toLowerCase().includes(q) ||
      e.userEmail?.toLowerCase().includes(q) ||
      e.resource?.toLowerCase().includes(q),
    );
  }
  return entries.slice(0, opts.limit ?? 100);
}

export function auditLogStats(): { total: number; byAction: Record<string, number> } {
  const byAction: Record<string, number> = {};
  for (const entry of _log) {
    byAction[entry.action] = (byAction[entry.action] ?? 0) + 1;
  }
  return { total: _log.length, byAction };
}
