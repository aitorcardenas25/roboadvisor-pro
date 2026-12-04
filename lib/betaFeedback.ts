// lib/betaFeedback.ts
// Opinions dels clients de la beta ("Dóna'ns la teva opinió").
// Serveixen per a la decisió del mes 3 i per al TFG: si l'eina és útil i si
// pagarien 5-10 €/mes. El consentiment v3 ja diu que demanarem la seva opinió.
// Només es guarda el que el client escriu, la pàgina on era i quan: cap xifra.
import { getDb } from './supabase';

export const WILLING_TO_PAY = ['no', 'fins-5', 'fins-10', 'mes-10', 'no-ho-se'] as const;
export type WillingToPay = typeof WILLING_TO_PAY[number];

export const WTP_LABEL: Record<WillingToPay, string> = {
  'no':       'No hi pagaria',
  'fins-5':   'Fins a 5 €/mes',
  'fins-10':  'Fins a 10 €/mes',
  'mes-10':   'Més de 10 €/mes',
  'no-ho-se': 'Encara no ho sé',
};

export interface FeedbackInput {
  userId:       string;
  rating:       number;              // 1-5: com d'útil li és
  useful?:      string | null;       // què li és més útil
  confusing?:   string | null;       // què no entén o milloraria
  willingToPay?: WillingToPay | null;
  page?:        string | null;       // ruta on era (p. ex. /client/cartera)
}

export interface FeedbackRow extends Required<Omit<FeedbackInput, 'useful' | 'confusing' | 'willingToPay' | 'page'>> {
  id:           string;
  useful:       string | null;
  confusing:    string | null;
  willingToPay: WillingToPay | null;
  page:         string | null;
  createdAt:    string;
}

const _mem: FeedbackRow[] = [];

/** Neteja la ruta: només /client/... sense paràmetres (no volem ids ni filtres). */
export function cleanPage(p: string | null | undefined): string | null {
  if (!p) return null;
  const path = p.split(/[?#]/)[0].slice(0, 80);
  return /^\/client(\/[a-z0-9-]+)*\/?$/.test(path) ? path : null;
}

const clean = (s: string | null | undefined) => {
  const t = (s ?? '').trim();
  return t ? t.slice(0, 2000) : null;
};

export async function saveFeedback(f: FeedbackInput, now = new Date()): Promise<FeedbackRow | null> {
  const row: FeedbackRow = {
    id:           `fb-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    userId:       f.userId,
    rating:       Math.round(f.rating),
    useful:       clean(f.useful),
    confusing:    clean(f.confusing),
    willingToPay: f.willingToPay ?? null,
    page:         cleanPage(f.page),
    createdAt:    now.toISOString(),
  };
  const db = getDb();
  if (!db) { _mem.push(row); return row; }
  const { error } = await db.from('client_feedback').insert({
    id: row.id, user_id: row.userId, rating: row.rating, useful: row.useful, confusing: row.confusing,
    willing_to_pay: row.willingToPay, page: row.page, created_at: row.createdAt,
  });
  if (error) { console.error('[feedback] no s\'ha pogut desar:', error.message); return null; }
  return row;
}

/** Totes les opinions, les més recents primer (es llegeixen per blocs de 1.000, el màxim de Supabase). */
export async function listFeedback(): Promise<FeedbackRow[]> {
  const db = getDb();
  if (!db) return [..._mem].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  type DbRow = { id: string; user_id: string; rating: number; useful: string | null; confusing: string | null; willing_to_pay: string | null; page: string | null; created_at: string };
  const data: DbRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data: page, error } = await db.from('client_feedback').select('*')
      .order('created_at', { ascending: false }).range(from, from + 999);
    if (error || !page) return [];
    data.push(...(page as DbRow[]));
    if (page.length < 1000) break;
  }
  return data.map(r => ({
    id: String(r.id), userId: String(r.user_id), rating: Number(r.rating),
    useful: r.useful ?? null, confusing: r.confusing ?? null,
    willingToPay: (r.willing_to_pay ?? null) as WillingToPay | null,
    page: r.page ?? null, createdAt: String(r.created_at),
  }));
}

export function __resetFeedbackForTests() { _mem.length = 0; }

// ── Resum (pur) ─────────────────────────────────────────────────────────────

export interface FeedbackSummary {
  count:        number;
  clients:      number;             // clients diferents que n'han enviat
  avgRating:    number | null;      // mitjana 1-5, amb 1 decimal
  ratings:      Record<1 | 2 | 3 | 4 | 5, number>;
  willingToPay: Record<WillingToPay, number>;  // comptant només la darrera resposta de cada client
  /** % de clients que pagarien (5 €/mes o més) sobre els que han contestat la pregunta. */
  payShare:     number | null;
}

export function summarizeFeedback(rows: FeedbackRow[]): FeedbackSummary {
  const ratings = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as FeedbackSummary['ratings'];
  for (const r of rows) if (r.rating >= 1 && r.rating <= 5) ratings[r.rating as 1 | 2 | 3 | 4 | 5]++;
  const avg = rows.length ? Math.round((rows.reduce((s, r) => s + r.rating, 0) / rows.length) * 10) / 10 : null;

  // Disposició a pagar: la resposta més recent de cada client (pot canviar d'opinió).
  const latest = new Map<string, FeedbackRow>();
  for (const r of rows) {
    if (!r.willingToPay) continue;
    const prev = latest.get(r.userId);
    if (!prev || r.createdAt > prev.createdAt) latest.set(r.userId, r);
  }
  const willingToPay = Object.fromEntries(WILLING_TO_PAY.map(k => [k, 0])) as Record<WillingToPay, number>;
  for (const r of latest.values()) willingToPay[r.willingToPay!]++;
  const answered = latest.size;
  const pay = willingToPay['fins-5'] + willingToPay['fins-10'] + willingToPay['mes-10'];

  return {
    count: rows.length,
    clients: new Set(rows.map(r => r.userId)).size,
    avgRating: avg,
    ratings,
    willingToPay,
    payShare: answered ? Math.round((pay / answered) * 100) : null,
  };
}
