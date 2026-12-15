import { describe, expect, it } from 'vitest';
import { OFFICIAL_TER, officialTer } from '../../lib/officialTer';
import { factsheetFunds } from '../../lib/fundFactsheetServer';

describe('TER oficials (lib/officialTer.ts)', () => {
  it('cada entrada té ISIN vàlid, xifra raonable i font amb data, sense «pendent»', () => {
    for (const [isin, o] of Object.entries(OFFICIAL_TER)) {
      expect(isin).toMatch(/^[A-Z]{2}[A-Z0-9]{9}\d$/);
      expect(o.ter).toBeGreaterThan(0);
      expect(o.ter).toBeLessThan(3.5);
      expect(o.source).toMatch(/\d{4}/);
      expect(o.source).not.toMatch(/pendent/i);
    }
  });

  it('el TER oficial substitueix el valor sense verificar (DWS Gold)', () => {
    const gold = factsheetFunds(new Set()).find(f => f.isin === 'LU0273159177');
    expect(gold?.ter).toBe(1.61);
    expect(gold?.terSource).toMatch(/KID oficial/);
    expect(officialTer(' lu0273159177 ')?.ter).toBe(1.61);
  });
});
