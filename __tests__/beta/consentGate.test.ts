// Regressió: el consentiment només el tapava la pantalla; el servidor servia
// cartera, informes i finances a un client que no l'havia acceptat.
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ getDb: () => null }));
vi.mock('next-auth', () => ({ getServerSession: async () => null }));
vi.mock('@/lib/authOptions', () => ({ authOptions: {} }));

import { consentRequiredResponse } from '@/lib/clientTarget';
import { saveConsent, __resetConsentsForTests, CONSENT_VERSION } from '@/lib/betaConsent';

describe('consentRequiredResponse', () => {
  beforeEach(() => __resetConsentsForTests());

  it('client sense consentiment → 403 consent_required', async () => {
    const r = await consentRequiredResponse({ id: 'c1', role: 'client' });
    expect(r?.status).toBe(403);
    expect((await r!.json()).code).toBe('consent_required');
  });

  it('client amb el consentiment vigent → passa', async () => {
    await saveConsent({ userId: 'c1', version: CONSENT_VERSION, acceptedAt: new Date().toISOString(), surveyOptIn: false });
    expect(await consentRequiredResponse({ id: 'c1', role: 'client' })).toBeNull();
  });

  it('consentiment d\'una versió antiga → torna a bloquejar', async () => {
    await saveConsent({ userId: 'c1', version: 'beta-antiga', acceptedAt: new Date().toISOString(), surveyOptIn: false });
    expect((await consentRequiredResponse({ id: 'c1', role: 'client' }))?.status).toBe(403);
  });

  it('l\'admin (també a la vista del client) no hi passa', async () => {
    expect(await consentRequiredResponse({ id: 'c1', role: 'admin' })).toBeNull();
  });
});
