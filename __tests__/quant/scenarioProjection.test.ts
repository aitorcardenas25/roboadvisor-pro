import { describe, it, expect } from 'vitest';
import { projectScenarios, lognormalParams, equivalentRate, arithmeticFromGeometric } from '@/lib/scenarioProjection';
import { proposalStats, type ProposalItem } from '@/lib/proposalMath';

// Regressió (revisió externa 2026-11-30): l'escenari desfavorable tenia un mínim
// del +0,5 % anual i el rendiment net un mínim del 0 %. Mai no podia sortir una
// pèrdua, i s'anomenava "P10" sense ser un percentil.

const equity: ProposalItem = {
  isin: 'LU0996182563', name: 'MSCI World', category: 'RV Global', weight: 100, risk: 6, ter: 0.2,
  platform: '', justification: '', historicalReturn5Y: 10, historicalVolatility: 15, performanceSource: 'VL oficials', beta: 1,
};

describe('Escenaris Monte Carlo (moviment brownià geomètric)', () => {
  it('P50 d\'una aportació única ≈ solució analítica d\'Itô, I·e^(μ_log·t) (±5 %)', () => {
    for (const [r, v, t] of [[6, 15, 10], [3, 5, 5], [8, 20, 20]]) {
      const { muLog } = lognormalParams(r, v);
      const s = projectScenarios({ initial: 10000, monthly: 0, years: t, expectedReturnPct: r, volatilityPct: v });
      const analytic = 10000 * Math.exp(muLog * t);
      expect(Math.abs(s.p50 / analytic - 1)).toBeLessThan(0.05);
    }
  });

  it('P10 i P90 d\'una aportació única ≈ quantils analítics de la lognormal (±5 %)', () => {
    const { muLog, sigmaLog } = lognormalParams(6, 15);
    const s = projectScenarios({ initial: 10000, monthly: 0, years: 10, expectedReturnPct: 6, volatilityPct: 15 });
    const z = 1.2815515655446004;
    expect(Math.abs(s.p10 / (10000 * Math.exp(muLog * 10 - z * sigmaLog * Math.sqrt(10))) - 1)).toBeLessThan(0.05);
    expect(Math.abs(s.p90 / (10000 * Math.exp(muLog * 10 + z * sigmaLog * Math.sqrt(10))) - 1)).toBeLessThan(0.05);
  });

  it('l\'escenari desfavorable pot perdre diners (renda variable, 5 anys)', () => {
    const s = projectScenarios({ initial: 10000, monthly: 0, years: 5, expectedReturnPct: 6.5, volatilityPct: 15 });
    expect(s.p10).toBeLessThan(10000);
    expect(s.rate10).toBeLessThan(0);
    expect(s.probabilityOfLoss).toBeGreaterThan(5);
    expect(s.badYearReturn).toBeLessThan(-15);
  });

  it('determinista: mateixes dades, mateixes xifres (pantalla = PDF = Excel)', () => {
    const a = projectScenarios({ initial: 5000, monthly: 200, years: 12, expectedReturnPct: 5.1, volatilityPct: 11 });
    const b = projectScenarios({ initial: 5000, monthly: 200, years: 12, expectedReturnPct: 5.1, volatilityPct: 11 + 1e-12 });
    expect(b.p10).toBeCloseTo(a.p10, 0);
    expect(b.p50).toBeCloseTo(a.p50, 0);
  });

  it('ordre P10 < P50 < P90 cada any, i any 0 = capital inicial', () => {
    const s = projectScenarios({ initial: 10000, monthly: 300, years: 15, expectedReturnPct: 5, volatilityPct: 12 });
    expect(s.yearly).toHaveLength(16);
    expect(s.yearly[0]).toMatchObject({ year: 0, invested: 10000, p10: 10000, p50: 10000, p90: 10000 });
    for (const y of s.yearly.slice(1)) {
      expect(y.p10).toBeLessThan(y.p50);
      expect(y.p50).toBeLessThan(y.p90);
    }
  });

  it('volatilitat 0 = interès compost exacte', () => {
    const s = projectScenarios({ initial: 1000, monthly: 0, years: 10, expectedReturnPct: 4, volatilityPct: 0 });
    expect(s.p10).toBeCloseTo(1000 * 1.04 ** 10, 6);
    expect(s.p90).toBeCloseTo(s.p10, 6);
    expect(s.probabilityOfLoss).toBe(0);
  });

  it('la taxa equivalent recupera la taxa d\'una projecció coneguda', () => {
    const r = 0.05 / 12, n = 120;
    const fv = 1000 * (1 + r) ** n + 100 * (((1 + r) ** n - 1) / r);
    expect(equivalentRate(1000, 100, 10, fv)).toBeCloseTo(5, 4);
    expect(equivalentRate(1000, 0, 10, 800)).toBeLessThan(0);
  });
});

describe('proposalStats fa servir els escenaris reals', () => {
  it('cartera 100 % renda variable a 3 anys: el desfavorable perd diners', () => {
    const s = proposalStats({ items: [equity], horizon: 3, initialAmount: 10000, monthlyAmount: 0 });
    expect(s.p10).toBeLessThan(s.totalInvested);
    expect(s.rate10).toBeLessThan(0);
    expect(s.p50).toBeLessThan(10000 * (1 + s.netReturn / 100) ** 3); // mediana < mitjana (volatility drag)
  });

  it('el rendiment net pot ser negatiu (TER més alt que el rendiment)', () => {
    const mm: ProposalItem = { ...equity, beta: undefined, historicalReturn5Y: 0.2, historicalVolatility: 0.3, ter: 0.6 };
    const s = proposalStats({ items: [mm], horizon: 5, initialAmount: 10000, monthlyAmount: 0 });
    expect(s.netReturn).toBeCloseTo(-0.4, 10);
    expect(s.p50).toBeLessThan(10000);
  });

  it('fons sense beta: la rendibilitat històrica (CAGR) es converteix i la mediana la respecta', () => {
    // Revisió PR #68: un CAGR del 10 % amb 25 % de volatilitat donava una mediana del ~7,3 % anual.
    expect(arithmeticFromGeometric(10, 0)).toBeCloseTo(10, 10);
    const hist: ProposalItem = { ...equity, beta: undefined, historicalReturn5Y: 10, historicalVolatility: 25, ter: 0 };
    const s = proposalStats({ items: [hist], horizon: 10, initialAmount: 10000, monthlyAmount: 0 });
    expect(s.netReturn).toBeCloseTo(10, 10); // el que es mostra continua sent l'històric
    expect(Math.abs(s.rate50 - 10)).toBeLessThan(0.6);
  });
});
