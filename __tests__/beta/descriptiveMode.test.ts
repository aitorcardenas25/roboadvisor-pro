// Mode descriptiu (opció A del dossier per a l'advocat): amb
// NEXT_PUBLIC_ENABLE_RECOMMENDATIONS=false cap proposta de fons arriba al client
// i el portal no queda bloquejat esperant l'informe inicial.
import { describe, it, expect, vi, afterEach } from 'vitest';

const approved = { id: 'p1', clientId: 'c1', version: 1, status: 'approved', sharedAt: '2026-11-20T10:00:00Z', profile: 'moderat',
  items: [{ isin: 'IE00B4L5Y983', name: 'iShares Core MSCI World', weight: 100, risk: 6, ter: 0.2, category: 'RV' }],
  horizon: 10, initialAmount: 1000, monthlyAmount: 100, createdAt: '2026-11-20T10:00:00Z' };

vi.mock('@/lib/clientTarget', () => ({
  getClientTarget: async () => ({ id: 'c1', role: 'client', email: 'c1@example.com', name: 'Client Prova' }),
  consentRequiredResponse: async () => null,
}));
vi.mock('@/lib/leads', () => ({ findLeadForUser: async () => ({ id: 'l1', questionnaireData: {} }) }));
vi.mock('@/lib/proposals', async (orig) => ({ ...(await orig<typeof import('@/lib/proposals')>()), getProposals: async () => [approved] }));
vi.mock('@/lib/clientPortfolios', () => ({ getPortfolioByClientId: async () => null }));
vi.mock('@/lib/betaActivity', () => ({ recordActivity: () => {} }));
vi.mock('@/lib/fundNavs', () => ({ getFundDrawdowns: async () => [] }));

import { GET as initialReport } from '@/app/api/client/initial-report/route';
import { GET as onboarding } from '@/app/api/client/onboarding/route';
import { personalProposalsEnabled } from '@/lib/featureFlags';

afterEach(() => vi.unstubAllEnvs());

describe('mode descriptiu', () => {
  it('per defecte les propostes estan activades', async () => {
    expect(personalProposalsEnabled()).toBe(true);
    const j = await (await initialReport(new Request('http://x/api/client/initial-report'))).json();
    expect(j.proposal?.version).toBe(1);
  });

  it('amb el flag a false el client no rep cap proposta', async () => {
    vi.stubEnv('NEXT_PUBLIC_ENABLE_RECOMMENDATIONS', 'false');
    const j = await (await initialReport(new Request('http://x/api/client/initial-report'))).json();
    expect(j.proposal).toBeNull();
    expect(j.history).toEqual([]);
    const s = await (await initialReport(new Request('http://x/api/client/initial-report?summary=1'))).json();
    expect(s.versions).toEqual([]);
  });

  it('amb el flag a false el portal no queda tancat esperant l\'informe', async () => {
    vi.stubEnv('NEXT_PUBLIC_ENABLE_RECOMMENDATIONS', 'false');
    const j = await (await onboarding()).json();
    expect(j.released).toBe(true);
  });
});
