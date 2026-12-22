// Dashboard de «Les meves finances» (lib/spending.ts) i desglossament declarat (lib/clientData.ts).
import { describe, it, expect } from 'vitest';
import { declaredView, bankView, monthlyTotals, variableGap, sumDeclared, formTotals, type BankSummary } from '@/lib/spending';
import { FinanceUpdateSchema, applyFinanceUpdate } from '@/lib/clientData';

describe('declaredView', () => {
  it('sense desglossament: fixes, variables i quotes; % sobre la despesa', () => {
    const v = declaredView({ monthlyNetIncome: 2000, monthlyFixedExpenses: 900, monthlyVariableExpenses: 300, monthlyDebtPayments: 0 })!;
    expect(v.totalIncome).toBe(2000);
    expect(v.totalSpending).toBe(1200);
    expect(v.saved).toBe(800);
    expect(v.savedPct).toBe(40);
    expect(v.coarse).toBe(true);
    expect(v.spending.map(b => [b.key, b.pct])).toEqual([['fixes', 75], ['variables', 25]]);
  });

  it('amb categories: cada categoria en € i %, ordenades de més a menys', () => {
    const v = declaredView({
      monthlyNetIncome: 1800, monthlyOtherIncome: 200,
      otherIncomeSources: [{ label: 'Extra futbol', amount: 200 }],
      spendingByCategory: { habitatge: 600, supermercat: 250, restaurants: 100, oci: 50 },
      monthlyFixedExpenses: 850, monthlyVariableExpenses: 150, monthlyDebtPayments: 100,
    })!;
    expect(v.coarse).toBe(false);
    expect(v.income.map(b => [b.label, b.amount, b.pct])).toEqual([['Sou net', 1800, 90], ['Extra futbol', 200, 10]]);
    expect(v.spending[0]).toMatchObject({ key: 'habitatge', amount: 600, pct: 54.5 });
    expect(v.spending.find(b => b.key === 'deutes')?.amount).toBe(100);
    expect(v.totalSpending).toBe(1100);
  });

  it('si el total declarat és més gran que les categories, la resta surt «sense detallar» (no s\'inventa)', () => {
    const v = declaredView({ monthlyNetIncome: 2000, spendingByCategory: { habitatge: 600 }, monthlyFixedExpenses: 800, monthlyVariableExpenses: 0 })!;
    expect(v.spending.find(b => b.key === 'fixes-resta')?.amount).toBe(200);
  });

  it('null si no hi ha res', () => {
    expect(declaredView({})).toBeNull();
  });
});

const summary: BankSummary = {
  approvedAt: '2026-12-22T00:00:00Z',
  months: [
    { month: '2026-09', income: { sou: 1000 }, spending: { oci: 999 }, excluded: 0, txCount: 3, partial: true },
    { month: '2026-10', income: { sou: 1800 }, spending: { supermercat: 300, restaurants: 200 }, excluded: 300, txCount: 30, partial: false },
    { month: '2026-11', income: { sou: 1800, bizum: 50 }, spending: { supermercat: 260, restaurants: 100, oci: 40 }, excluded: 0, txCount: 28, partial: false },
  ],
};

describe('bankView', () => {
  it('la mitjana només fa servir els mesos complets', () => {
    const v = bankView(summary, 'mitjana')!;
    expect(v.period).toBe('Mitjana de 2 mesos');
    expect(v.totalIncome).toBe(1825);
    expect(v.spending.find(b => b.key === 'supermercat')?.amount).toBe(280);
    expect(v.spending.find(b => b.key === 'oci')?.amount).toBe(20);
  });

  it('un mes concret', () => {
    const v = bankView(summary, '2026-11')!;
    expect(v.period).toBe('Novembre 2026');
    expect(v.totalSpending).toBe(400);
    expect(v.spending[0]).toMatchObject({ key: 'supermercat', pct: 65 });
    expect(v.income.find(b => b.key === 'bizum')?.label).toBe('Bizums rebuts');
  });

  it('totals mes a mes per al gràfic', () => {
    expect(monthlyTotals(summary).map(m => [m.month, m.income, m.spending])).toEqual([
      ['2026-09', 1000, 999], ['2026-10', 1800, 500], ['2026-11', 1850, 400],
    ]);
  });

  it('una devolució més gran que la despesa del mes resta del total (no es perd)', () => {
    const s: BankSummary = { approvedAt: '', months: [
      { month: '2026-12', income: { sou: 1000 }, spending: { supermercat: 200, compres: -100 }, excluded: 0, txCount: 3, partial: false },
    ] };
    const v = bankView(s, '2026-12')!;
    expect(v.totalSpending).toBe(100);
    expect(v.saved).toBe(900);
    expect(v.credits).toBe(100);
    expect(v.spending.map(b => [b.key, b.pct])).toEqual([['supermercat', 100]]);
    expect(monthlyTotals(s)[0].spending).toBe(100);
  });

  it('declarat vs real (despesa variable)', () => {
    const g = variableGap({ monthlyVariableExpenses: 100 }, summary)!;
    expect(g.real).toBe(170);    // (200 + 100 + 40) / 2
    expect(g.diff).toBe(70);
    expect(g.diffPct).toBe(70);
  });
});

describe('desglossament declarat al formulari', () => {
  it('sumDeclared separa fixes i variables', () => {
    expect(sumDeclared({ habitatge: 600, supermercat: 200, oci: 80, restaurants: 50 })).toEqual({ fixed: 800, variable: 130, any: true });
  });

  it('en desar categories, les fixes i variables en són la suma', () => {
    const upd = FinanceUpdateSchema.parse({ spendingByCategory: { habitatge: 600, oci: 80 }, monthlyFixedExpenses: 1, monthlyVariableExpenses: 1 });
    const out = applyFinanceUpdate({ monthlyExpenses: 999 }, upd);
    expect(out.monthlyFixedExpenses).toBe(600);
    expect(out.monthlyVariableExpenses).toBe(80);
    expect(out.monthlyExpenses).toBeUndefined();
  });

  it('un desglossament buit el treu i deixa els totals', () => {
    const out = applyFinanceUpdate({ spendingByCategory: { oci: 1 }, monthlyFixedExpenses: 500, monthlyVariableExpenses: 100 }, FinanceUpdateSchema.parse({ spendingByCategory: {} }));
    expect(out.spendingByCategory).toBeUndefined();
    expect(out.monthlyFixedExpenses).toBe(500);
  });

  it('el formulari i el servidor fan servir els mateixos totals', () => {
    const t = formTotals({ habitatge: '600', oci: '80,5', restaurants: '' }, [{ amount: '150' }, { amount: '60,25' }]);
    expect(t).toEqual({ fixed: 600, variable: 80.5, anyCategory: true, otherIncome: 210.25 });
    const out = applyFinanceUpdate({}, FinanceUpdateSchema.parse({ spendingByCategory: { habitatge: 600, oci: 80.5 }, otherIncomeSources: [{ label: 'a', amount: 150 }, { label: 'b', amount: 60.25 }] }));
    expect([out.monthlyFixedExpenses, out.monthlyVariableExpenses, out.monthlyOtherIncome]).toEqual([t.fixed, t.variable, t.otherIncome]);
  });

  it('altres ingressos amb nom: el total n\'és la suma', () => {
    const out = applyFinanceUpdate({}, FinanceUpdateSchema.parse({ otherIncomeSources: [{ label: 'Futbol', amount: 150 }, { label: 'Classes', amount: 60 }] }));
    expect(out.monthlyOtherIncome).toBe(210);
  });

  it('rebutja categories inventades, imports negatius i ingressos sense nom', () => {
    expect(FinanceUpdateSchema.safeParse({ spendingByCategory: { tabac: 50 } }).success).toBe(false);
    expect(FinanceUpdateSchema.safeParse({ spendingByCategory: { oci: -5 } }).success).toBe(false);
    expect(FinanceUpdateSchema.safeParse({ spendingByCategory: { efectiu: 5 } }).success).toBe(false);
    expect(FinanceUpdateSchema.safeParse({ otherIncomeSources: [{ label: ' ', amount: 5 }] }).success).toBe(false);
  });
});
