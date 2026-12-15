import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildMonthlyDigest, previousMonth, lastDayOf, inDigestWindow, monthlyDigestEnabled, alMonth, deMonth,
} from '@/lib/monthlyDigest';
import { monthlyDigestEmail } from '@/lib/emails';

// Sèrie mensual: 1.000 € el 15/10, +200 € el novembre, valor final de novembre 1.250 €
const pts = [
  { date: '2026-10-15', value: 1000, invested: 1000 },
  { date: '2026-10-31', value: 1020, invested: 1000 },
  { date: '2026-11-30', value: 1250, invested: 1200 },
  { date: '2026-12-11', value: 1240, invested: 1200 },
];

describe('buildMonthlyDigest', () => {
  it('mes complet: valor, aportacions i guany sense comptar aportacions (Modified Dietz)', () => {
    const d = buildMonthlyDigest(pts, '2026-11')!;
    expect(d.date).toBe('2026-11-30');
    expect(d.value).toBe(1250);
    expect(d.flow).toBe(200);
    expect(d.gain).toBe(30);                      // 1250 − 1020 − 200
    expect(d.monthReturn).toBeCloseTo(30 / (1020 + 100) * 100, 2);
    expect(d.totalGain).toBe(50);
    expect(d.totalReturn).toBeCloseTo(4.17, 2);
  });

  it('primer mes de la cartera: sense % del mes, aportació = tot el que s\'hi ha posat', () => {
    const d = buildMonthlyDigest(pts.slice(0, 2), '2026-10')!;
    // El primer punt és el 15/10; el de final de mes és el segon: ja hi ha base
    expect(d.flow).toBe(0);
    expect(d.gain).toBe(20);
    const only = buildMonthlyDigest([{ date: '2026-10-31', value: 1010, invested: 1000 }], '2026-10')!;
    expect(only.monthReturn).toBeNull();
    expect(only.flow).toBe(1000);
    expect(only.gain).toBe(10);
  });

  it('sense el preu de final de mes (o mes sense cartera) no hi ha resum', () => {
    expect(buildMonthlyDigest(pts, '2026-12')).toBeNull();     // l'11/12 no és final de mes
    expect(buildMonthlyDigest(pts, '2026-09')).toBeNull();
    expect(buildMonthlyDigest([], '2026-11')).toBeNull();
  });
});

describe('dates i interruptor', () => {
  it('mes anterior i últim dia', () => {
    expect(previousMonth('2027-01-05')).toBe('2026-12');
    expect(previousMonth('2026-12-15')).toBe('2026-11');
    expect(lastDayOf('2027-02')).toBe('2027-02-28');
  });
  it('només del 5 al 15', () => {
    expect(inDigestWindow('2027-01-04')).toBe(false);
    expect(inDigestWindow('2027-01-05')).toBe(true);
    expect(inDigestWindow('2027-01-15')).toBe(true);
    expect(inDigestWindow('2027-01-16')).toBe(false);
  });
  it('encès per defecte; MONTHLY_CLIENT_EMAIL=off l\'apaga', () => {
    expect(monthlyDigestEnabled({})).toBe(true);
    expect(monthlyDigestEnabled({ MONTHLY_CLIENT_EMAIL: 'off' })).toBe(false);
    expect(monthlyDigestEnabled({ MONTHLY_CLIENT_EMAIL: 'false' })).toBe(false);
  });
  it('preposicions dels mesos en català', () => {
    expect(alMonth('2026-12')).toBe('al desembre');
    expect(alMonth('2027-04')).toBe('a l\'abril');
    expect(deMonth('2026-10')).toBe('d\'octubre');
    expect(deMonth('2026-11')).toBe('de novembre');
  });
});

describe('monthlyDigestEmail', () => {
  it('xifres en format català, enllaç al portal i avís de no recomanació', () => {
    const d = buildMonthlyDigest(pts, '2026-11')!;
    const { subject, html } = monthlyDigestEmail('Pol Pous', d, 'polpous');
    expect(subject).toBe('Com ha anat la teva cartera al novembre');
    expect(html).toContain('Hola, Pol');
    expect(html).toContain('1.250,00 €');
    expect(html).toContain('+30,00 €');
    expect(html).toContain('callbackUrl=%2Fclient%2Fpatrimoni');
    expect(html).toContain('no una recomanació');
    expect(html).not.toContain('Un mes en negatiu');
  });
  it('mes en negatiu: frase de calma, sense consell', () => {
    const neg = buildMonthlyDigest([
      { date: '2026-10-31', value: 1000, invested: 1000 }, { date: '2026-11-30', value: 950, invested: 1000 },
    ], '2026-11')!;
    const { html } = monthlyDigestEmail('Marc', neg);
    expect(html).toContain('−50,00 €');
    expect(html).toContain('Un mes en negatiu és normal');
  });
});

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
vi.mock('@/lib/portfolioExcel', () => ({ loadValuation: async (p: { pts: unknown }) => ({ points: p.pts, missing: [], source: 'navs' }) }));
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
      marc: { holdings: [{}], pts: [decPts[0]] },       // falta el VL de final de desembre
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
