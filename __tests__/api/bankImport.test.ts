import { describe, it, expect, vi, beforeEach } from 'vitest';

// Extracte del banc: el client (o l'Aitor) el puja, queda pendent, l'Aitor el
// revisa i l'aprova, i a la fitxa només queden els totals. Un admin limitat
// (l'Oriol) no veu els moviments. Dades inventades.
vi.mock('@/lib/supabase', () => ({ getDb: () => null }));
vi.mock('@/lib/betaConsent', async (orig) => ({ ...(await orig<typeof import('@/lib/betaConsent')>()), getConsent: async () => ({ userId: 'x', version: 'v', acceptedAt: '2026-11-01', surveyOptIn: false }) }));
vi.mock('@/lib/emails', () => ({ sendBankImportToAdmin: vi.fn(async () => ({ success: true })) }));
const session = vi.hoisted(() => ({ current: null as unknown }));
const jar = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock('next-auth', () => ({ getServerSession: async () => session.current }));
vi.mock('@/lib/authOptions', () => ({ authOptions: {} }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => (jar.value ? { value: jar.value } : undefined) }) }));
vi.mock('@/lib/users', () => ({
  findUserById: async (id: string) => ({
    pol:   { id: 'pol', role: 'client', name: 'Pol', email: 'p@x', active: true, isOwner: false },
    aitor: { id: 'aitor', role: 'admin', name: 'Aitor', email: 'a@x', active: true, isOwner: true },
    oriol: { id: 'oriol', role: 'admin', name: 'Oriol', email: 'o@x', active: true, isOwner: false },
  } as Record<string, unknown>)[id] ?? null,
}));
const leads = vi.hoisted(() => ({ data: {} as Record<string, unknown> }));
vi.mock('@/lib/leads', () => ({
  findLeadForUser: async () => ({ id: 'l1', questionnaireData: leads.data }),
  createLead: async () => ({ id: 'l1', questionnaireData: {} }),
  saveLeadQuestionnaire: async (_id: string, q: Record<string, unknown>) => { leads.data = q; return true; },
}));

import { GET as clientGET, POST as clientPOST, DELETE as clientDELETE } from '@/app/api/client/bank-import/route';
import { GET as adminGET, PUT as adminPUT, PATCH as adminPATCH, POST as adminPOST } from '@/app/api/admin/clients/[id]/bank-import/route';
import { __resetBankImportsForTests, __failNextDeleteForTests, getPendingImport } from '@/lib/bankImports';
import { sendBankImportToAdmin } from '@/lib/emails';

const req = (method: string, body?: unknown, url = 'http://x') => {
  const r = new Request(url, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  return Object.assign(r, { nextUrl: new URL(url) }) as never;
};
const P = { params: Promise.resolve({ id: 'pol' }) };
const txs = [
  { id: 't1', date: '2026-11-01', description: 'NOMINA EMPRESA FICTICIA', amount: 1850, kind: 'ingres', category: 'sou' },
  { id: 't2', date: '2026-11-03', description: 'MERCADONA 5402123412341234', amount: -54.3, kind: 'despesa', category: 'supermercat' },
  { id: 't3', date: '2026-11-30', description: 'BIZUM SOPAR', amount: -15, kind: 'despesa', category: 'bizum', review: true },
];
const as = (id: string, role: string) => { session.current = { user: { id, role, email: `${id}@x` } }; };

describe('extracte del banc', () => {
  beforeEach(() => { __resetBankImportsForTests(); leads.data = { monthlyNetIncome: 1850 }; jar.value = undefined; session.current = null; vi.mocked(sendBankImportToAdmin).mockClear(); });

  it('el client no pot pujar-lo sense acceptar com es tractarà', async () => {
    as('pol', 'client');
    expect((await clientPOST(req('POST', { transactions: txs }))).status).toBe(400);
    expect(await getPendingImport('pol')).toBeNull();
  });

  it('el client el puja: queda pendent, s\'avisa l\'Aitor sense moviments, i el client encara no veu totals', async () => {
    as('pol', 'client');
    const r = await clientPOST(req('POST', { transactions: txs, consent: true }));
    expect(r.status).toBe(200);
    const p = await getPendingImport('pol');
    expect(p?.transactions).toHaveLength(3);
    expect(p?.transactions[1].description).not.toMatch(/5402123412341234/);   // es neteja també al servidor
    expect(sendBankImportToAdmin).toHaveBeenCalledWith(expect.objectContaining({ txCount: 3, period: 'Novembre 2026' }));
    expect(JSON.stringify(vi.mocked(sendBankImportToAdmin).mock.calls[0])).not.toMatch(/MERCADONA/);
    expect(leads.data.bankSummary).toBeUndefined();
  });

  it('l\'Aitor corregeix una categoria i l\'aprova: queden només totals i els moviments s\'esborren', async () => {
    as('pol', 'client');
    await clientPOST(req('POST', { transactions: txs, consent: true }));
    as('aitor', 'admin');
    const got = await (await adminGET(req('GET'), P)).json();
    expect(got.pending.transactions).toHaveLength(3);
    const fixed = got.pending.transactions.map((t: { id: string }) => (t.id === 't3' ? { ...t, category: 'restaurants', review: undefined } : t));
    expect((await adminPUT(req('PUT', { transactions: fixed }), P)).status).toBe(200);
    const ok = await adminPATCH(req('PATCH', {}), P);
    expect(ok.status).toBe(200);
    expect(await getPendingImport('pol')).toBeNull();
    const s = leads.data.bankSummary as { months: { spending: Record<string, number>; income: Record<string, number> }[] };
    expect(s.months[0].spending).toEqual({ supermercat: 54.3, restaurants: 15 });
    expect(s.months[0].income).toEqual({ sou: 1850 });
    expect(JSON.stringify(leads.data)).not.toMatch(/MERCADONA|NOMINA|BIZUM/);
  });

  it('si no es poden esborrar els moviments, l\'aprovació no diu que tot ha anat bé', async () => {
    as('pol', 'client');
    await clientPOST(req('POST', { transactions: txs, consent: true }));
    as('aitor', 'admin');
    __failNextDeleteForTests();
    const r = await adminPATCH(req('PATCH', {}), P);
    expect(r.status).toBe(500);
    expect((await r.json()).error).toMatch(/no s'han pogut esborrar/);
    expect(await getPendingImport('pol')).not.toBeNull();
  });

  it('un admin limitat no veu ni toca els moviments (tampoc a la vista del client)', async () => {
    as('pol', 'client');
    await clientPOST(req('POST', { transactions: txs, consent: true }));
    as('oriol', 'admin');
    expect((await adminGET(req('GET'), P)).status).toBe(403);
    expect((await adminPATCH(req('PATCH', {}), P)).status).toBe(403);
    expect((await adminPOST(req('POST', { transactions: txs, consent: true }), P)).status).toBe(403);
    jar.value = 'pol';
    const preview = await (await clientGET()).json();
    expect(preview.pending.txCount).toBe(3);
    expect(preview.pending.transactions).toBeUndefined();
  });

  it('l\'Aitor també el pot pujar per un client (amb el seu permís)', async () => {
    as('aitor', 'admin');
    expect((await adminPOST(req('POST', { transactions: txs }), P)).status).toBe(400);
    const r = await adminPOST(req('POST', { transactions: txs, consent: true }), P);
    expect(r.status).toBe(200);
    expect((await getPendingImport('pol'))?.uploadedBy).toBe('admin');
  });

  it('el client pot esborrar el pendent i els totals aprovats', async () => {
    as('pol', 'client');
    await clientPOST(req('POST', { transactions: txs, consent: true }));
    expect((await clientDELETE(req('DELETE', undefined, 'http://x?que=pendent'))).status).toBe(200);
    expect(await getPendingImport('pol')).toBeNull();
    leads.data = { ...leads.data, bankSummary: { approvedAt: 'x', months: [] } };
    expect((await clientDELETE(req('DELETE', undefined, 'http://x?que=resum'))).status).toBe(200);
    expect(leads.data.bankSummary).toBeUndefined();
  });

  it('a la vista del client, l\'admin no pot pujar res', async () => {
    as('aitor', 'admin'); jar.value = 'pol';
    expect((await clientPOST(req('POST', { transactions: txs, consent: true }))).status).toBe(403);
  });
});
