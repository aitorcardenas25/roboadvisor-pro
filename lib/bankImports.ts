// lib/bankImports.ts — extractes del banc pendents de revisió (taula bank_imports).
// Només hi ha moviments mentre l'Aitor no els ha aprovat: en aprovar-los es
// desen els totals per mes i categoria a la fitxa del client (bankSummary) i
// aquesta fila s'esborra. Un client té, com a màxim, una importació pendent;
// si en puja una altra abans de la revisió, els moviments s'hi afegeixen.
import { getDb } from './supabase';
import { mergeTransactions, summarizeMonths, mergeMonths, MAX_TX, type BankTx } from './bankStatement';
import type { BankSummary } from './spending';

export interface PendingImport {
  userId:       string;
  uploadedBy:   'client' | 'admin';
  uploadedAt:   string;
  updatedAt:    string;
  fileCount:    number;
  transactions: BankTx[];
}

type DbRow = { user_id: string; uploaded_by: string; uploaded_at: string; updated_at: string; file_count: number; transactions: BankTx[] };
const fromDb = (r: DbRow): PendingImport => ({
  userId: String(r.user_id), uploadedBy: r.uploaded_by === 'admin' ? 'admin' : 'client',
  uploadedAt: String(r.uploaded_at), updatedAt: String(r.updated_at), fileCount: Number(r.file_count) || 1,
  transactions: Array.isArray(r.transactions) ? r.transactions : [],
});

const _mem = new Map<string, PendingImport>();
let _failNextDelete = false;

export async function getPendingImport(userId: string): Promise<PendingImport | null> {
  const db = getDb();
  if (!db) { const p = _mem.get(userId); return p ? { ...p, transactions: p.transactions.map(t => ({ ...t })) } : null; }
  const { data, error } = await db.from('bank_imports').select('*').eq('user_id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? fromDb(data as DbRow) : null;
}

/** Clients amb un extracte pendent (per a l'avís a l'admin). Sense moviments. */
export async function listPendingImports(): Promise<{ userId: string; uploadedAt: string; uploadedBy: string; txCount: number }[]> {
  const db = getDb();
  if (!db) return [..._mem.values()].map(p => ({ userId: p.userId, uploadedAt: p.uploadedAt, uploadedBy: p.uploadedBy, txCount: p.transactions.length }));
  const { data, error } = await db.from('bank_imports').select('user_id, uploaded_at, uploaded_by, transactions');
  if (error) throw new Error(error.message);
  return (data as DbRow[] ?? []).map(r => ({ userId: String(r.user_id), uploadedAt: String(r.uploaded_at), uploadedBy: r.uploaded_by, txCount: Array.isArray(r.transactions) ? r.transactions.length : 0 }));
}

async function write(p: PendingImport): Promise<boolean> {
  const db = getDb();
  if (!db) { _mem.set(p.userId, p); return true; }
  const { error } = await db.from('bank_imports').upsert({
    user_id: p.userId, uploaded_by: p.uploadedBy, uploaded_at: p.uploadedAt, updated_at: p.updatedAt,
    file_count: p.fileCount, transactions: p.transactions,
  }, { onConflict: 'user_id' });
  if (error) { console.error('[bank-imports] no s\'ha pogut desar:', error.message); return false; }
  return true;
}

/** Desa un extracte nou; si ja n'hi havia un de pendent, hi afegeix els moviments (sense duplicats). */
export async function savePendingImport(userId: string, txs: BankTx[], by: 'client' | 'admin', fileCount = 1, now = new Date()): Promise<{ ok: true; pending: PendingImport } | { ok: false; error: string }> {
  const prev = await getPendingImport(userId);
  const merged = prev ? mergeTransactions([prev.transactions, txs]) : mergeTransactions([txs]);
  if (merged.length > MAX_TX) return { ok: false, error: `Massa moviments pendents (màxim ${MAX_TX}).` };
  const pending: PendingImport = {
    userId, uploadedBy: prev && prev.uploadedBy !== by ? 'admin' : by,
    uploadedAt: prev?.uploadedAt ?? now.toISOString(), updatedAt: now.toISOString(),
    fileCount: (prev?.fileCount ?? 0) + fileCount, transactions: merged,
  };
  return (await write(pending)) ? { ok: true, pending } : { ok: false, error: 'No s\'ha pogut desar l\'extracte' };
}

/** L'Aitor corregeix categories (o treu moviments) abans d'aprovar. */
export async function updatePendingTransactions(userId: string, txs: BankTx[], now = new Date()): Promise<PendingImport | null> {
  const prev = await getPendingImport(userId);
  if (!prev) return null;
  const next = { ...prev, transactions: txs, updatedAt: now.toISOString() };
  return (await write(next)) ? next : null;
}

export async function deletePendingImport(userId: string): Promise<boolean> {
  const db = getDb();
  if (!db) {
    if (_failNextDelete) { _failNextDelete = false; return false; }
    _mem.delete(userId); return true;
  }
  const { error } = await db.from('bank_imports').delete().eq('user_id', userId);
  if (error) { console.error('[bank-imports] no s\'ha pogut esborrar:', error.message); return false; }
  return true;
}

/** Totals que queden a la fitxa en aprovar (els mesos que tornen a sortir se substitueixen). */
export function approvedSummary(existing: unknown, txs: BankTx[], now = new Date()): BankSummary {
  const prev = existing && typeof existing === 'object' && Array.isArray((existing as BankSummary).months) ? (existing as BankSummary).months : [];
  return { approvedAt: now.toISOString(), months: mergeMonths(prev, summarizeMonths(txs)) };
}

export function __resetBankImportsForTests() { _mem.clear(); _failNextDelete = false; }
/** Tests: la propera eliminació falla (com si la BD donés error). */
export function __failNextDeleteForTests() { _failNextDelete = true; }
