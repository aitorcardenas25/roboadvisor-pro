import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/supabase', () => ({ getDb: () => null }));

import {
  scheduledDates, navForOrder, createPlan, runRecurringContributions, listRuns, updatePlan,
  _resetRecurringMemory, RECURRING_TAG,
} from '@/lib/recurringContributions';
import { upsertNavs } from '@/lib/fundNavs';
import { createClientPortfolio, addHolding, getPortfolioById } from '@/lib/clientPortfolios';

const base = { months: [] as number[], endDate: undefined, active: true, broker: 'CaixaBank', assetName: 'Fons', notes: undefined };

describe('scheduledDates', () => {
  it('mensual: una ordre cada mes des de la data d\'inici', () => {
    const d = scheduledDates({ frequency: 'monthly', day: 1, months: [], startDate: '2027-01-01' }, '2027-04-15');
    expect(d.map(x => x.date)).toEqual(['2027-01-01', '2027-02-01', '2027-03-01', '2027-04-01']);
    expect(d[0].period).toBe('2027-01');
  });

  it('no inclou el mes d\'inici si el dia ja ha passat', () => {
    const d = scheduledDates({ frequency: 'monthly', day: 1, months: [], startDate: '2026-12-14' }, '2027-02-28');
    expect(d.map(x => x.date)).toEqual(['2027-01-01', '2027-02-01']);
  });

  it('trimestral: només els mesos triats, i para a la data final', () => {
    const d = scheduledDates({ frequency: 'quarterly', day: 1, months: [3, 6, 9, 12], startDate: '2027-01-01', endDate: '2027-10-01' }, '2028-12-31');
    expect(d.map(x => x.date)).toEqual(['2027-03-01', '2027-06-01', '2027-09-01']);
  });

  it('canvi d\'any', () => {
    const d = scheduledDates({ frequency: 'monthly', day: 10, months: [], startDate: '2026-11-01' }, '2027-01-31');
    expect(d.map(x => x.period)).toEqual(['2026-11', '2026-12', '2027-01']);
  });
});

describe('navForOrder', () => {
  const navs = [
    { isin: 'X', date: '2027-01-04', nav: 11, currency: 'EUR' },
    { isin: 'X', date: '2026-12-31', nav: 10, currency: 'EUR' },
    { isin: 'X', date: '2027-01-05', nav: 12, currency: 'EUR' },
  ];
  it('agafa el primer VL igual o posterior a l\'ordre (festiu → dia hàbil següent)', () => {
    expect(navForOrder(navs, '2027-01-01')?.nav).toBe(11);
    expect(navForOrder(navs, '2027-01-05')?.nav).toBe(12);
    expect(navForOrder(navs, '2027-01-06')).toBeNull();
  });
});

describe('runRecurringContributions', () => {
  beforeEach(() => _resetRecurringMemory());

  it('crea les compres vençudes amb el VL oficial, actualitza la posició i no duplica', async () => {
    const isin = 'ES0164853006';
    const p = await createClientPortfolio({ clientId: 'rc-1', clientName: 'Rc', name: 'C', description: '', recommendations: '' });
    const h = await addHolding(p.id, {
      assetIsin: isin, assetName: 'Tendencias', assetCategory: 'Mixt', broker: 'CaixaBank', quantity: 100, avgEntryPrice: 18,
      currentPrice: 19, priceLastUpdated: '2026-12-10', priceSource: 'manual', currency: 'EUR',
    });
    await upsertNavs([
      { isin, date: '2027-01-04', nav: 20, currency: 'EUR' },   // l'1/1 és festiu
      { isin, date: '2027-02-01', nav: 25, currency: 'EUR' },
    ]);
    const plan = await createPlan(p.id, { ...base, isin, amount: 600, frequency: 'monthly', day: 1, startDate: '2027-01-01' });

    const r = await runRecurringContributions('2027-03-02');
    expect(r.created.map(c => [c.period, c.navDate, c.units])).toEqual([['2027-01', '2027-01-04', 30], ['2027-02', '2027-02-01', 24]]);
    expect(r.pending.map(x => x.period)).toEqual(['2027-03']);   // encara no hi ha VL de març

    const after = await getPortfolioById(p.id);
    const hh = after!.holdings.find(x => x.id === h.id)!;
    expect(hh.quantity).toBe(154);
    expect(hh.avgEntryPrice).toBeCloseTo((100 * 18 + 1200) / 154, 6);
    expect(hh.currentPrice).toBe(25);
    const txs = after!.transactions.filter(t => t.notes?.startsWith(RECURRING_TAG));
    expect(txs).toHaveLength(2);
    expect(txs.every(t => t.holdingId === h.id && t.operationType === 'buy' && t.totalEur === 600)).toBe(true);

    // Segona execució el mateix dia: no torna a comprar
    const again = await runRecurringContributions('2027-03-02');
    expect(again.created).toHaveLength(0);
    expect((await getPortfolioById(p.id))!.holdings.find(x => x.id === h.id)!.quantity).toBe(154);
    expect(await listRuns([plan.id])).toHaveLength(2);

    // Arriba el preu de març: es fa la compra pendent
    await upsertNavs([{ isin, date: '2027-03-01', nav: 30, currency: 'EUR' }]);
    const march = await runRecurringContributions('2027-03-03');
    expect(march.created.map(c => c.units)).toEqual([20]);
  });

  it('no fa res amb un pla aturat, i crea la posició si el fons encara no hi és', async () => {
    const isin = 'LU0996179346';
    const p = await createClientPortfolio({ clientId: 'rc-2', clientName: 'Rc2', name: 'C', description: '', recommendations: '' });
    await upsertNavs([{ isin, date: '2027-03-01', nav: 600, currency: 'EUR' }]);
    const plan = await createPlan(p.id, { ...base, isin, amount: 600, frequency: 'quarterly', months: [3, 6, 9, 12], day: 1, startDate: '2027-01-01', active: false });
    expect((await runRecurringContributions('2027-03-05')).created).toHaveLength(0);

    await updatePlan(plan.id, { active: true });
    const r = await runRecurringContributions('2027-03-05');
    expect(r.created).toHaveLength(1);
    const h = (await getPortfolioById(p.id))!.holdings.find(x => x.assetIsin === isin)!;
    expect(h.quantity).toBe(1);
    expect((await getPortfolioById(p.id))!.transactions[0].holdingId).toBe(h.id);
  });

  it('no compra amb un VL posterior a avui', async () => {
    const isin = 'LU1775950980';
    const p = await createClientPortfolio({ clientId: 'rc-3', clientName: 'Rc3', name: 'C', description: '', recommendations: '' });
    await upsertNavs([{ isin, date: '2027-05-03', nav: 40, currency: 'EUR' }]);
    await createPlan(p.id, { ...base, isin, amount: 200, frequency: 'monthly', day: 1, startDate: '2027-05-01' });
    const r = await runRecurringContributions('2027-05-02');
    expect(r.created).toHaveLength(0);
    expect(r.pending).toHaveLength(1);
  });
});
