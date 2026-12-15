// lib/reviewRequests.ts — sol·licituds de revisió desades (taula review_requests).
// Regles i textos (purs) a lib/reviewRules.ts.
import { getDb } from './supabase';
import type { ContactMode, ReviewRequest, ReviewScope, ReviewStatus, Slot } from './reviewRules';

export * from './reviewRules';

// ── Persistència ────────────────────────────────────────────────────────────

const _mem: ReviewRequest[] = [];

type DbRow = {
  id: string; user_id: string; scope: string; isin: string | null; fund_name: string | null;
  preferred_date: string; slot: string; contact_mode: string; message: string | null;
  status: string; created_at: string; updated_at: string;
};
const fromDb = (r: DbRow): ReviewRequest => ({
  id: String(r.id), userId: String(r.user_id), scope: r.scope as ReviewScope, isin: r.isin ?? null,
  fundName: r.fund_name ?? null, preferredDate: String(r.preferred_date).slice(0, 10), slot: r.slot as Slot,
  contactMode: r.contact_mode as ContactMode, message: r.message ?? null, status: r.status as ReviewStatus,
  createdAt: String(r.created_at), updatedAt: String(r.updated_at),
});

export interface NewReviewRequest {
  userId: string; scope: ReviewScope; isin?: string | null; fundName?: string | null;
  preferredDate: string; slot: Slot; contactMode: ContactMode; message?: string | null;
}

export async function saveReviewRequest(f: NewReviewRequest, now = new Date()): Promise<ReviewRequest | null> {
  const msg = (f.message ?? '').trim().slice(0, 1000);
  const row: ReviewRequest = {
    id: `rv-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    userId: f.userId, scope: f.scope,
    isin: f.scope === 'fons' ? (f.isin ?? null) : null,
    fundName: f.scope === 'fons' ? (f.fundName ?? null) : null,
    preferredDate: f.preferredDate, slot: f.slot, contactMode: f.contactMode,
    message: msg || null, status: 'nova', createdAt: now.toISOString(), updatedAt: now.toISOString(),
  };
  const db = getDb();
  if (!db) { _mem.push(row); return row; }
  const { error } = await db.from('review_requests').insert({
    id: row.id, user_id: row.userId, scope: row.scope, isin: row.isin, fund_name: row.fundName,
    preferred_date: row.preferredDate, slot: row.slot, contact_mode: row.contactMode, message: row.message,
    status: row.status, created_at: row.createdAt, updated_at: row.updatedAt,
  });
  if (error) { console.error('[review-requests] no s\'ha pogut desar:', error.message); return null; }
  return row;
}

/** Sol·licituds (d'un client o de tots), les més recents primer. */
export async function listReviewRequests(userId?: string): Promise<ReviewRequest[]> {
  const db = getDb();
  if (!db) {
    return _mem.filter(r => !userId || r.userId === userId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  const out: ReviewRequest[] = [];
  for (let from = 0; ; from += 1000) {
    let q = db.from('review_requests').select('*').order('created_at', { ascending: false }).range(from, from + 999);
    if (userId) q = q.eq('user_id', userId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    out.push(...(data as DbRow[] ?? []).map(fromDb));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function setReviewStatus(id: string, status: ReviewStatus, now = new Date()): Promise<ReviewRequest | null> {
  const db = getDb();
  if (!db) {
    const r = _mem.find(x => x.id === id);
    if (!r) return null;
    r.status = status; r.updatedAt = now.toISOString();
    return { ...r };
  }
  const { data, error } = await db.from('review_requests')
    .update({ status, updated_at: now.toISOString() }).eq('id', id).select('*');
  if (error) throw new Error(error.message);
  return data?.[0] ? fromDb(data[0] as DbRow) : null;
}

export function __resetReviewRequestsForTests() { _mem.length = 0; }
