import { describe, it, expect } from 'vitest';
import { transferOrigins } from '@/lib/transferOrigin';
import { TRANSFER_TAG } from '@/lib/taxReport';

// Fons A comprat a 10 € (100 part. = 1.000 €) i traspassat el 19/11 a 15 € (1.500 €) al fons B (100 part. a 15 €).
const h = (id: string, isin: string, name: string, quantity: number, avg: number) =>
  ({ id, assetIsin: isin, assetName: name, quantity, avgEntryPrice: avg, currentPrice: 16 }) as never;
const tx = (holdingId: string, operationType: string, date: string, quantity: number, totalEur: number, notes?: string) =>
  ({ id: `${holdingId}-${operationType}-${date}`, holdingId, operationType, date, quantity, totalEur, commission: 0, notes }) as never;

const base = {
  holdings: [h('a', 'ES000000000A', 'Fons A', 0, 10), h('b', 'IE000000000B', 'Fons B', 100, 15)],
  transactions: [
    tx('a', 'buy', '2025-01-10', 100, 1000),
    tx('a', 'sell', '2026-11-19', 100, 1500, `${TRANSFER_TAG} Reestructuració`),
    tx('b', 'buy', '2026-11-19', 100, 1500, `${TRANSFER_TAG} Reestructuració`),
  ],
};

describe('transferOrigins', () => {
  it('la posició nova hereta el cost del fons d\'origen', () => {
    const o = transferOrigins(base);
    expect(Object.keys(o)).toEqual(['b']);
    expect(o.b.date).toBe('2026-11-19');
    expect(o.b.from).toEqual(['Fons A']);
    expect(o.b.inheritedCost).toBe(1000);       // no 1.500: el guany de 500 € no es perd
    expect(o.b.gainSinceOrigin).toBe(600);      // 100 × 16 − 1.000
    expect(o.b.gainSinceOriginPct).toBe(60);
    expect(o.b.whole).toBe(true);
  });

  it('sense traspassos no hi ha res', () => {
    expect(transferOrigins({ ...base, transactions: base.transactions.map(t => ({ ...(t as object), notes: 'compra' })) as never })).toEqual({});
  });

  it('si les participacions no quadren amb els moviments, no es dona cap cost', () => {
    const o = transferOrigins({ ...base, holdings: [base.holdings[0], h('b', 'IE000000000B', 'Fons B', 140, 15)] });
    expect(o.b.inheritedCost).toBeNull();
    expect(o.b.gainSinceOrigin).toBeNull();
  });

  it('traspàs afegit a una posició que ja hi era: no és «sencera» (preu mitjà ponderat)', () => {
    const o = transferOrigins({
      holdings: [base.holdings[0], h('b', 'IE000000000B', 'Fons B', 150, 14)],
      transactions: [...base.transactions, tx('b', 'buy', '2026-06-01', 50, 600)],
    });
    expect(o.b.whole).toBe(false);
    expect(o.b.inheritedCost).toBe(1600);
  });
});
