import { describe, it, expect, vi, beforeEach } from 'vitest';

// Enviament del correu mensual: a qui, quan i un sol cop.
// ── Runner ──────────────────────────────────────────────────────────────────
const r = vi.hoisted(() => ({
  users: [] as Record<string, unknown>[],
  portfolios: {} as Record<string, unknown>,
  consent: new Set<string>(),
  log: [] as Record<string, unknown>[],
  send: vi.fn(async (..._a: unknown[]) => ({ success: true })),
  test: vi.fn(async () => ({ success: true })),
  summary: vi.fn(async () => ({ success: true })),
  audit: vi.fn(async () => ({})),
}));
vi.mock('@/lib/users', () => ({ getAllUsers: async () => r.users }));
vi.mock('@/lib/clientPortfolios', () => ({ getPortfolioByClientId: async (id: string) => r.portfolios[id] ?? null }));
vi.mock('@/lib/portfolioExcel', () => ({ loadPortfolioNavs: async (p: { pts: unknown; ready?: boolean }) => p }));
vi.mock('@/lib/portfolioValuation', async (orig) => ({
  ...(await orig<typeof import('@/lib/portfolioValuation')>()),
  valuationSeries: (_h: unknown, _t: unknown, p: { pts: unknown }) => ({ points: p.pts, missing: [], source: 'navs' }),
}));
vi.mock('@/lib/monthlyDigest', async (orig) => ({
  ...(await orig<typeof import('@/lib/monthlyDigest')>()),
  monthEndPricesReady: (_h: unknown, _t: unknown, p: { ready?: boolean }) => p.ready !== false,
}));
vi.mock('@/lib/betaConsent', () => ({ getConsent: async (id: string) => (r.consent.has(id) ? { userId: id } : null) }));
vi.mock('@/lib/auditLog', () => ({ getAuditLog: async () => r.log, logAuditEventAndWait: r.audit }));
vi.mock('@/lib/emails', async (orig) => ({
  ...(await orig<typeof import('@/lib/emails')>()),
  sendMonthlyDigest: r.send, sendMonthlyDigestTestToAdmin: r.test, sendMonthlyDigestSummaryToAdmin: r.summary,
}));

import { runMonthlyDigests } from '@/lib/monthlyDigestRunner';
const jan6 = new Date('2027-01-06T12:00:00Z');
const decPts = [{ date: '2026-11-30', value: 1000, invested: 1000 }, { date: '2026-12-31', value: 1100, invested: 1050 }];

describe('runMonthlyDigests', () => {
  beforeEach(() => {
    r.users = [
      { id: 'pol', name: 'Pol', email: 'pol@x.test', username: 'pol', role: 'client', active: true },
      { id: 'marc', name: 'Marc', email: 'marc@x.test', username: 'marc', role: 'client', active: true },
      { id: 'adri', name: 'Adrià', email: 'a@x.test', username: 'adri', role: 'client', active: true },
      { id: 'adm', name: 'Admin', email: 'adm@x.test', username: 'adm', role: 'admin', active: true },
    ];
    r.portfolios = {
      pol: { holdings: [{}], pts: decPts },
      marc: { holdings: [{}], pts: decPts, ready: false },  // falta el VL de final de desembre d'algun fons
      // adri: sense cartera
    };
    r.consent = new Set(['pol', 'marc']);
    r.log = [];
    for (const f of [r.send, r.test, r.summary, r.audit]) f.mockClear();
  });

  it('cron: envia només a qui té cartera, consentiment i preus de final de mes', async () => {
    const run = await runMonthlyDigests('cron', jan6);
    expect(run.month).toBe('2026-12');
    expect(r.send).toHaveBeenCalledTimes(1);
    expect(r.send.mock.calls[0][0]).toBe('pol@x.test');
    expect(run.results.find(x => x.userId === 'marc')?.status).toBe('falten-preus');
    expect(run.results.some(x => x.userId === 'adri' || x.userId === 'adm')).toBe(false);
    expect(r.audit).toHaveBeenCalledWith('email.monthly_digest', expect.objectContaining({ resource: 'pol:2026-12' }));
    expect(r.summary).toHaveBeenCalledWith('2026-12', ['Pol'], []);
  });

  it('cron: no l\'envia dues vegades el mateix mes', async () => {
    r.log = [{ resource: 'pol:2026-12', metadata: { ok: true } }];
    const run = await runMonthlyDigests('cron', jan6);
    expect(r.send).not.toHaveBeenCalled();
    expect(run.results.find(x => x.userId === 'pol')?.status).toBe('ja-enviat');
    expect(r.summary).not.toHaveBeenCalled();
  });

  it('cron: sense consentiment no s\'envia', async () => {
    r.consent = new Set();
    await runMonthlyDigests('cron', jan6);
    expect(r.send).not.toHaveBeenCalled();
  });

  it('cron: fora del 5-15 o apagat, no fa res', async () => {
    expect((await runMonthlyDigests('cron', new Date('2027-01-03T12:00:00Z'))).skipped).toBeTruthy();
    vi.stubEnv('MONTHLY_CLIENT_EMAIL', 'off');
    expect((await runMonthlyDigests('cron', jan6)).skipped).toBeTruthy();
    vi.unstubAllEnvs();
    expect(r.send).not.toHaveBeenCalled();
  });

  it('prova: tot a l\'admin, mai al client, i no queda com a enviat', async () => {
    await runMonthlyDigests('test', jan6);
    expect(r.send).not.toHaveBeenCalled();
    expect(r.test).toHaveBeenCalledTimes(1);
    expect(r.audit).not.toHaveBeenCalled();
  });

  it('vista prèvia: no envia res', async () => {
    const run = await runMonthlyDigests('preview', jan6);
    expect(run.results.find(x => x.userId === 'pol')?.digest?.value).toBe(1100);
    expect(r.send).not.toHaveBeenCalled();
    expect(r.test).not.toHaveBeenCalled();
  });
});
