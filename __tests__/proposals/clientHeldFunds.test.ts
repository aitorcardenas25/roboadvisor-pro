import { describe, it, expect } from 'vitest';
import { CLIENT_HELD_FUNDS, ADVISOR_FUNDS, lookupIsin, isValidIsin } from '@/lib/fundUniverse';
import { ADVISOR_CLASSIFICATION } from '@/lib/fundClassification';
import { MANUAL_ONLY, NAV_SOURCES } from '@/lib/navFeeds';
import { fundOptions } from '@/lib/proposalMath';

// Fons que ja tenen clients (p. ex. fons de CaixaBank): es reconeixen i es
// valoren, però no s'ofereixen a les propostes.
describe('CLIENT_HELD_FUNDS', () => {
  it('are valid, recognised on import and classified', () => {
    for (const f of CLIENT_HELD_FUNDS) {
      expect(isValidIsin(f.isin), f.isin).toBe(true);
      expect(lookupIsin(f.isin)?.source, f.isin).toBe('advisor');
      expect(ADVISOR_CLASSIFICATION[f.isin], f.isin).toBeDefined();
    }
  });

  it('are not selectable in proposals and not in the advisor list', () => {
    const options = new Set(fundOptions().map(o => o.isin));
    const advisor = new Set(ADVISOR_FUNDS.map(f => f.isin));
    for (const f of CLIENT_HELD_FUNDS) {
      expect(options.has(f.isin), f.isin).toBe(false);
      expect(advisor.has(f.isin), f.isin).toBe(false);
    }
  });

  it('have a price source: automatic feed or manual entry', () => {
    const fed = new Set(NAV_SOURCES.map(s => s.isin));
    for (const f of CLIENT_HELD_FUNDS) expect(fed.has(f.isin) || f.isin in MANUAL_ONLY, f.isin).toBe(true);
  });
});
