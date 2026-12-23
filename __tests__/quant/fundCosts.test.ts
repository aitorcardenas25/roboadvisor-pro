import { describe, expect, it } from 'vitest';
import { buildCostReport, indexTerAverages, terFor, type CostHolding, type CostTx } from '../../lib/fundCosts';
import { ONE_OFF_FEES, feeLabel, oneOffFees } from '../../lib/fundOneOffFees';
import { isValidIsin } from '../../lib/fundUniverse';
import { TRANSFER_TAG } from '../../lib/taxReport';
import type { NavPoint } from '../../lib/navMath';

// Fons de prova amb dades oficials reals:
const CAIXA = 'ES0164853006';   // TER 2,61 %; reemborsament 4 % abans de 30 dies
const AMUNDI = 'LU0996179346';  // TER 0,25 %; subscripció «fins a 4,5 %» (màxim)
const COBAS = 'ES0119199000';   // reemborsament 4 % abans d'1 any

/** Un preu cada dia (també caps de setmana) entre dues dates. */
function flatNavs(isin: string, from: string, to: string, nav: number): NavPoint[] {
  const out: NavPoint[] = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 86_400_000) {
    out.push({ isin, date: new Date(t).toISOString().slice(0, 10), nav, currency: 'EUR' });
  }
  return out;
}
const holding = (id: string, isin: string, quantity: number, category = 'Renda variable', createdAt = '2025-01-01'): CostHolding =>
  ({ id, assetIsin: isin, assetName: `Fons ${id}`, assetCategory: category, quantity, avgEntryPrice: 10, createdAt });
const tx = (holdingId: string, operationType: 'buy' | 'sell', date: string, quantity: number, price: number, commission = 0, notes?: string): CostTx =>
  ({ holdingId, operationType, date, quantity, priceEur: price, totalEur: quantity * price, commission, notes });

describe('Cost continu (TER × saldo diari / 365)', () => {
  it('1.000 participacions a 10 € tot el 2025 amb un TER del 2,61 % costen 261 €', () => {
    const r = buildCostReport([holding('a', CAIXA, 1000)], [tx('a', 'buy', '2025-01-01', 1000, 10)],
      flatNavs(CAIXA, '2024-12-01', '2026-03-31', 10), '2026-03-31');
    const row = r.rows[0];
    expect(row.ter).toBe(2.61);
    expect(row.byYear['2025']).toBeCloseTo(261, 1);            // 365 dies × 10.000 € × 2,61 % / 365
    expect(row.ytdCost).toBeCloseTo(10_000 * 0.0261 * 90 / 365, 1); // 1 gen – 31 mar 2026 = 90 dies
    expect(row.annualCost).toBe(261);
    expect(r.totals.weightedTer).toBe(2.61);
    expect(r.totals.tenYears).toBe(2610);
    expect(r.totals.totalCost).toBeCloseTo(row.byYear['2025'] + row.byYear['2026'], 1);
  });

  it('només compta els dies que es tenen participacions (compra a meitat d\'any)', () => {
    const r = buildCostReport([holding('a', AMUNDI, 100)], [tx('a', 'buy', '2025-07-02', 100, 100)],
      flatNavs(AMUNDI, '2025-01-01', '2025-12-31', 100), '2025-12-31');
    // 2 jul – 31 des = 183 dies × 10.000 € × 0,25 % / 365
    expect(r.rows[0].byYear['2025']).toBeCloseTo(10_000 * 0.0025 * 183 / 365, 2);
  });

  it('un fons sense TER oficial queda fora del total i es diu; les accions no tenen TER', () => {
    const navs = [...flatNavs(CAIXA, '2025-01-01', '2025-06-30', 10), ...flatNavs('XX0000000000', '2025-01-01', '2025-06-30', 5), ...flatNavs('US0378331005', '2025-01-01', '2025-06-30', 200)];
    const r = buildCostReport(
      [holding('a', CAIXA, 10), holding('b', 'XX0000000000', 10), holding('c', 'US0378331005', 2, 'Acció')],
      [tx('a', 'buy', '2025-01-01', 10, 10), tx('b', 'buy', '2025-01-01', 10, 5), tx('c', 'buy', '2025-01-01', 2, 200, 1)],
      navs, '2025-06-30');
    expect(r.missingTer).toEqual(['Fons b']);
    expect(r.totals.value).toBe(100);                // només el fons amb TER
    expect(r.stocks).toEqual([{ name: 'Fons c', value: 400, recordedCommissions: 1 }]);
    expect(r.rows.find(x => x.isin === 'XX0000000000')?.annualCost).toBeNull();
    expect(r.totals.recordedCommissions).toBe(1);   // la comissió del bròquer de l'acció sí que compta
  });
});

describe('Comissions puntuals (subscripció i reemborsament)', () => {
  const navs = flatNavs(CAIXA, '2025-01-01', '2025-12-31', 10);

  it('CaixaBank: vendre abans de 30 dies paga un 4 %; després, res', () => {
    const r = buildCostReport([holding('a', CAIXA, 50)], [
      tx('a', 'buy', '2025-01-01', 100, 10),
      tx('a', 'buy', '2025-03-01', 100, 10),
      tx('a', 'sell', '2025-03-10', 150, 10),   // FIFO: 100 de gener (sense comissió) + 50 de març (9 dies → 4 %)
    ], navs, '2025-12-31');
    expect(r.rows[0].exitEstimated).toBe(20);   // 50 × 10 € × 4 %
    expect(r.totals.exitEstimated).toBe(20);
    expect(r.rows[0].pendingExit).toBeNull();
  });

  it('un traspàs no compta comissió de reemborsament (pot estar exempt) però s\'avisa', () => {
    const r = buildCostReport([holding('a', CAIXA, 0)], [
      tx('a', 'buy', '2025-03-01', 100, 10),
      tx('a', 'sell', '2025-03-05', 100, 10, 0, `${TRANSFER_TAG} cap a un altre fons`),
    ], navs, '2025-12-31');
    expect(r.rows[0].exitEstimated).toBe(0);
    expect(r.rows[0].transferSells).toBe(1);
  });

  it('avisa de les participacions que encara pagarien comissió si es venguessin avui', () => {
    const r = buildCostReport([holding('a', CAIXA, 30)], [
      tx('a', 'buy', '2025-11-01', 10, 10),
      tx('a', 'buy', '2025-12-20', 20, 10),
    ], navs, '2025-12-31');
    expect(r.rows[0].pendingExit).toEqual({ quantity: 20, value: 200, fee: 8, until: '2026-01-19' });
    expect(r.totals.pendingExitFee).toBe(8);
  });

  it('Cobas: el límit és d\'1 any', () => {
    const n = flatNavs(COBAS, '2024-01-01', '2025-12-31', 100);
    const r = buildCostReport([holding('a', COBAS, 0)], [
      tx('a', 'buy', '2024-01-10', 10, 100),
      tx('a', 'buy', '2025-06-01', 10, 100),
      tx('a', 'sell', '2025-07-01', 20, 100),  // 10 amb més d'1 any (0 %) + 10 amb 30 dies (4 %)
    ], n, '2025-12-31');
    expect(r.rows[0].exitEstimated).toBe(40);
  });

  it('una subscripció «fins a X %» no s\'estima: es compta la comissió registrada', () => {
    const r = buildCostReport([holding('a', AMUNDI, 10)], [tx('a', 'buy', '2025-02-01', 10, 100, 3)],
      flatNavs(AMUNDI, '2025-01-01', '2025-12-31', 100), '2025-12-31');
    expect(r.rows[0].entryEstimated).toBe(0);
    expect(r.rows[0].recordedCommissions).toBe(3);
    expect(feeLabel(r.rows[0].fees!.entry)).toBe('Fins a 4,5 %');
  });
});

describe('Dades oficials de les comissions puntuals', () => {
  it('cada fons té ISIN vàlid, font amb data i xifres coherents', () => {
    for (const [isin, f] of Object.entries(ONE_OFF_FEES)) {
      expect(isValidIsin(isin), isin).toBe(true);
      expect(f.source).toMatch(/\d{4}/);
      expect(f.source).toMatch(/16\/12\/2026/);    // data de consulta
      for (const fee of [f.entry, f.exit]) {
        expect(fee.pct).toBeGreaterThanOrEqual(0);
        expect(fee.pct).toBeLessThanOrEqual(5);     // límit legal de subscripció/reemborsament (RD 1082/2012, art. 5)
        if (fee.withinDays) expect(fee.kind).toBe('fixa');
      }
    }
  });

  it('el reemborsament de CaixaBank i Cobas té el període oficial', () => {
    expect(oneOffFees('es0164853006')?.exit).toMatchObject({ pct: 4, withinDays: 30 });
    expect(oneOffFees('ES0119199000')?.exit).toMatchObject({ pct: 4, withinDays: 365 });
    expect(feeLabel(oneOffFees('ES0113693032')!.exit)).toBe('4 % si vens abans de 30 dies');
    expect(feeLabel(oneOffFees('ES0112611001')!.exit)).toBe('3 % si vens abans de 1 any');
    expect(feeLabel(oneOffFees('IE00B03HD191')!.entry)).toBe('No en té');
  });

  it('el TER surt de la llista oficial i, si no, del catàleg amb font', () => {
    expect(terFor('LU0292109690')?.ter).toBe(0.85);
    expect(terFor('IE0007472115')?.ter).toBe(0.12);   // del catàleg (fitxa de Vanguard)
    expect(terFor('XX0000000000')).toBeNull();
  });

  it('referència: el TER mitjà dels indexats del catàleg és baix i positiu', () => {
    const a = indexTerAverages();
    expect(a.count).toBeGreaterThan(10);
    expect(a.equityTer).toBeGreaterThan(0);
    expect(a.equityTer).toBeLessThan(0.5);
    expect(a.bondTer).toBeGreaterThan(0);
    expect(a.bondTer).toBeLessThan(0.5);
  });
});

describe('Revisió: casos límit', () => {
  it('un fons obert sense cap preu no surt com a 0 €: queda fora del total i es diu', () => {
    const r = buildCostReport([holding('a', CAIXA, 10)], [tx('a', 'buy', '2025-01-01', 10, 10)], [], '2025-06-30');
    expect(r.rows[0].noPrices).toBe(true);
    expect(r.rows[0].annualCost).toBeNull();
    expect(r.rows[0].ytdCost).toBeNull();
    expect(r.missingPrices).toEqual(['Fons a']);
    expect(r.totals.weightedTer).toBeNull();
  });

  it('compta les comissions d\'operacions sense posició assignada', () => {
    const r = buildCostReport([holding('a', AMUNDI, 10)], [
      tx('a', 'buy', '2025-02-01', 10, 100, 2),
      { operationType: 'buy', date: '2025-03-01', quantity: 1, priceEur: 100, totalEur: 100, commission: 25 },
    ], flatNavs(AMUNDI, '2025-01-01', '2025-12-31', 100), '2025-12-31');
    expect(r.totals.recordedCommissions).toBe(27);
    expect(r.totals.unallocatedCommissions).toBe(25);
  });

  it('si la comissió de reemborsament ja està registrada, no s\'estima un altre cop', () => {
    const r = buildCostReport([holding('a', CAIXA, 0)], [
      tx('a', 'buy', '2025-03-01', 100, 10),
      tx('a', 'sell', '2025-03-10', 100, 10, 40),
    ], flatNavs(CAIXA, '2025-01-01', '2025-12-31', 10), '2025-12-31');
    expect(r.rows[0].exitEstimated).toBe(0);
    expect(r.totals.recordedCommissions).toBe(40);
  });
});
