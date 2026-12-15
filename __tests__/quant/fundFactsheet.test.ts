import { describe, it, expect } from 'vitest';
import { computeFactsheet, lastClosedMonth, FACTSHEET_RISK_FREE } from '@/lib/fundFactsheet';

/** Preu de final de mes (dia 28) des de `start` durant `n` mesos amb rendiment mensual `r(i)`. */
function series(start: string, n: number, r: (i: number) => number, nav0 = 100) {
  const [y0, m0] = start.split('-').map(Number);
  const out: { date: string; nav: number }[] = [];
  let nav = nav0;
  for (let i = 0; i < n; i++) {
    const t = y0 * 12 + (m0 - 1) + i;
    if (i > 0) nav *= 1 + r(i);
    out.push({ date: `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}-28`, nav });
  }
  return out;
}
const fund = { isin: 'IE00B4L5Y983', name: 'Fons de prova Acc', ter: 0.2, terSource: 'KID 01/12/2026' };

describe('lastClosedMonth', () => {
  it('és el mes anterior al de la data', () => {
    expect(lastClosedMonth(new Date('2026-12-15T10:00:00Z'))).toBe('2026-11');
    expect(lastClosedMonth(new Date('2027-01-03T10:00:00Z'))).toBe('2026-12');
  });
});

describe('computeFactsheet', () => {
  it('rendiment constant de l\'1 % mensual: rendibilitats exactes, volatilitat 0 i sense Sharpe', () => {
    const pts = series('2020-11', 73, () => 0.01);           // de 2020-11 a 2026-11
    const f = computeFactsheet(fund, pts, '2026-11');
    const annual = (Math.pow(1.01, 12) - 1) * 100;
    expect(f.return1Y).toBeCloseTo(annual, 1);
    expect(f.return3Y).toBeCloseTo(annual, 1);
    expect(f.return5Y).toBeCloseTo(annual, 1);
    expect(f.volatility3Y).toBe(0);
    expect(f.sharpe3Y).toBeNull();                            // no es divideix per zero
    expect(f.maxDrawdown).toBe(0);
    expect(f.ter).toBe(0.2);
    expect(f.asOfDate).toBe('2026-11-28');
  });

  it('Sharpe = (rendibilitat 3 anys − 2 %) ÷ volatilitat 3 anys', () => {
    const pts = series('2020-11', 73, i => (i % 2 ? 0.03 : -0.01));
    const f = computeFactsheet(fund, pts, '2026-11');
    expect(f.volatility3Y).toBeGreaterThan(0);
    expect(f.sharpe3Y).toBeCloseTo((f.return3Y! - FACTSHEET_RISK_FREE) / f.volatility3Y!, 1);
    // volatilitat: desviació mostral de ±2 % al voltant de l'1 % → ~2,03 % mensual × √12
    expect(f.volatility3Y).toBeCloseTo(0.02 * Math.sqrt(36 / 35) * Math.sqrt(12) * 100, 1);
  });

  it('caiguda màxima dels últims 5 anys amb preus de final de mes', () => {
    const pts = series('2020-11', 73, i => (i === 30 ? -0.25 : i === 31 ? -0.2 : 0.005));
    const f = computeFactsheet(fund, pts, '2026-11');
    expect(f.maxDrawdown).toBeCloseTo(-40, 0);                // 0,75 × 0,8 = 0,6
    expect(f.drawdownYears).toBe(5);
  });

  it('tots els fons es mesuren fins al mateix mes: els preus posteriors no compten', () => {
    const pts = [...series('2020-11', 73, () => 0.01), { date: '2026-12-10', nav: 1 }];
    const f = computeFactsheet(fund, pts, '2026-11');
    expect(f.return1Y).toBeGreaterThan(0);
    expect(f.lastNavDate).toBe('2026-12-10');
  });

  it('sense preu del mes de referència no surt cap xifra', () => {
    const pts = series('2020-01', 70, () => 0.01);           // acaba el 2025-10
    const f = computeFactsheet(fund, pts, '2026-11');
    expect([f.return1Y, f.return3Y, f.volatility3Y, f.sharpe3Y, f.maxDrawdown]).toEqual([null, null, null, null, null]);
    expect(f.warnings[0]).toMatch(/novembre de 2026/);
  });

  it('historial curt: hi ha 1 any però no 3 ni 5', () => {
    const f = computeFactsheet(fund, series('2025-01', 23, () => 0.01), '2026-11');
    expect(f.return1Y).not.toBeNull();
    expect(f.return3Y).toBeNull();
    expect(f.return5Y).toBeNull();
    expect(f.volatility3Y).toBeNull();
    expect(f.warnings.join(' ')).toMatch(/ni a 3/);
  });

  it('si falta un mes dins dels 3 anys, no hi ha volatilitat (no s\'interpola)', () => {
    const pts = series('2020-11', 73, () => 0.01).filter(p => !p.date.startsWith('2025-06'));
    const f = computeFactsheet(fund, pts, '2026-11');
    expect(f.volatility3Y).toBeNull();
    expect(f.sharpe3Y).toBeNull();
    expect(f.return3Y).not.toBeNull();
  });

  it('TER sense font: no es mostra', () => {
    const f = computeFactsheet({ isin: 'X', name: 'Y', ter: 1.5 }, [], '2026-11');
    expect(f.ter).toBeNull();
    expect(f.warnings.join(' ')).toMatch(/TER/);
  });

  it('TER amb font «pendent de verificar»: surt com a pendent', () => {
    const f = computeFactsheet({ isin: 'LU0273159177', name: 'DWS', ter: 1.61, terSource: 'Finect 18/11/2026 (pendent de verificar al KID de DWS)' }, [], '2026-11');
    expect(f.ter).toBeNull();
    expect(f.terSource).toBeNull();
    expect(f.warnings.join(' ')).toMatch(/TER/);
  });
});
