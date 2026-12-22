// lib/spending.ts
// Dashboard de «Les meves finances»: d'on venen els ingressos i en què se'n va
// la despesa, en euros i en %. Dues fonts:
//  - Declarat: el que el client diu que gasta de mitjana (formulari o Excel),
//    opcionalment desglossat per categories.
//  - Banc: totals per mes i categoria d'un extracte que l'Aitor ha revisat i
//    aprovat (lib/bankStatement.ts). Només es desen aquests totals.
// Lògica pura i descriptiva: no recomana cap producte.

export const SPENDING_CATEGORIES = {
  habitatge:        { label: 'Habitatge (lloguer o hipoteca)',      kind: 'fixa' },
  subministraments: { label: 'Llum, aigua, gas, internet i mòbil',  kind: 'fixa' },
  supermercat:      { label: 'Supermercat i menjar a casa',         kind: 'fixa' },
  transport:        { label: 'Transport i cotxe',                   kind: 'fixa' },
  assegurances:     { label: 'Assegurances',                        kind: 'fixa' },
  subscripcions:    { label: 'Subscripcions i gimnàs',              kind: 'fixa' },
  educacio:         { label: 'Formació',                            kind: 'fixa' },
  restaurants:      { label: 'Restaurants, bars i menjar a domicili', kind: 'variable' },
  oci:              { label: 'Oci i cultura',                       kind: 'variable' },
  compres:          { label: 'Roba, tecnologia i compres',          kind: 'variable' },
  viatges:          { label: 'Viatges',                             kind: 'variable' },
  salut:            { label: 'Salut i farmàcia',                    kind: 'variable' },
  altres:           { label: 'Altres',                              kind: 'variable' },
  // Només surten en extractes del banc (no tenen sentit al formulari):
  efectiu:          { label: 'Retirades d\'efectiu',                kind: 'variable', bankOnly: true },
  bizum:            { label: 'Bizums enviats',                      kind: 'variable', bankOnly: true },
  deutes:           { label: 'Quotes de préstecs',                  kind: 'deute',    bankOnly: true },
} as const satisfies Record<string, { label: string; kind: 'fixa' | 'variable' | 'deute'; bankOnly?: boolean }>;

export type SpendingCategory = keyof typeof SPENDING_CATEGORIES;
export const SPENDING_KEYS = Object.keys(SPENDING_CATEGORIES) as SpendingCategory[];
/** Categories que el client pot omplir al formulari (sense efectiu, bizum ni deutes). */
export const DECLARABLE_KEYS = SPENDING_KEYS.filter(k => !('bankOnly' in SPENDING_CATEGORIES[k]));
export type DeclarableCategory = Exclude<SpendingCategory, 'efectiu' | 'bizum' | 'deutes'>;

export const INCOME_SOURCES = {
  sou:            'Sou (nòmina)',
  altres:         'Altres ingressos',
  bizum:          'Bizums rebuts',
  transferencies: 'Transferències rebudes',
} as const;
export type IncomeSource = keyof typeof INCOME_SOURCES;
export const INCOME_KEYS = Object.keys(INCOME_SOURCES) as IncomeSource[];

export interface OtherIncomeSource { label: string; amount: number }

/** Mes de l'extracte, ja agregat. Cap descripció ni moviment individual. */
export interface BankMonth {
  month:    string;                                     // AAAA-MM
  income:   Partial<Record<IncomeSource, number>>;
  spending: Partial<Record<SpendingCategory, number>>;
  /** Moviments que no compten (traspassos entre comptes propis, rebut de la targeta, aportacions a fons) */
  excluded: number;
  txCount:  number;
  /** L'extracte no cobreix el mes sencer: no entra a la mitjana si hi ha mesos complets */
  partial:  boolean;
}

export interface BankSummary {
  approvedAt: string;
  months:     BankMonth[];
}

export interface Bar { key: string; label: string; amount: number; pct: number }

export interface DashboardView {
  source:        'declarat' | 'banc';
  /** Etiqueta del període: «Mitjana declarada», «Mitjana de 3 mesos», «Novembre 2026» */
  period:        string;
  income:        Bar[];                   // % sobre el total d'ingressos
  spending:      Bar[];                   // % sobre el total de despesa
  totalIncome:   number;
  totalSpending: number;
  saved:         number;                  // ingressos - despesa (pot ser negatiu)
  savedPct:      number | null;           // % dels ingressos
  /** El client no ha desglossat la despesa per categories */
  coarse:        boolean;
  /** Categories amb saldo negatiu (devolucions de compres d'un altre mes): ja restades del total */
  credits:       number;
}

const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const MONTHS_CA = ['gener', 'febrer', 'març', 'abril', 'maig', 'juny', 'juliol', 'agost', 'setembre', 'octubre', 'novembre', 'desembre'];

export function monthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  const name = MONTHS_CA[(m || 1) - 1] ?? ym;
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${y}`;
}

export function categoryLabel(k: string): string {
  return (SPENDING_CATEGORIES as Record<string, { label: string }>)[k]?.label ?? k;
}

function bars(entries: [string, string, number][], total: number): Bar[] {
  return entries
    .filter(([, , a]) => a > 0.004)
    .map(([key, label, amount]) => ({ key, label, amount: round(amount, 2), pct: total > 0 ? round((amount / total) * 100) : 0 }))
    .sort((a, b) => b.amount - a.amount);
}

/** Suma de les categories del desglossament, separades en fixes i variables. */
export function sumDeclared(cats: Partial<Record<string, number>> | undefined): { fixed: number; variable: number; any: boolean } {
  let fixed = 0, variable = 0, any = false;
  for (const k of DECLARABLE_KEYS) {
    const v = num(cats?.[k]);
    if (v === undefined) continue;
    any = true;
    if (SPENDING_CATEGORIES[k].kind === 'fixa') fixed += v; else variable += v;
  }
  return { fixed: round(fixed, 2), variable: round(variable, 2), any };
}

/** Text d'un camp del formulari → número (coma o punt decimal); null si és buit. */
export function parseFormNumber(v: string): number | null {
  const t = v.trim().replace(',', '.');
  return t === '' ? null : Number(t);
}

/**
 * Totals que el formulari mostra mentre s'omple i que el servidor desa:
 * les mateixes funcions (sumDeclared i sumIncomeSources) a tots dos llocs.
 */
export function formTotals(cats: Record<string, string>, incomes: { amount: string }[]): { fixed: number; variable: number; anyCategory: boolean; otherIncome: number } {
  const parsed: Record<string, number> = {};
  for (const [k, v] of Object.entries(cats)) { const n = parseFormNumber(v); if (n !== null && Number.isFinite(n)) parsed[k] = n; }
  const d = sumDeclared(parsed);
  return { fixed: d.fixed, variable: d.variable, anyCategory: d.any,
    otherIncome: sumIncomeSources(incomes.map(r => ({ amount: parseFormNumber(r.amount) ?? 0 }))) };
}

/** Suma dels altres ingressos amb nom (2 decimals). */
export function sumIncomeSources(rows: { amount: number }[]): number {
  return round(rows.reduce((s, r) => s + (Number.isFinite(r.amount) ? r.amount : 0), 0), 2);
}

/**
 * Vista amb les dades declarades. null si no hi ha ingressos ni despesa.
 * Si el desglossament no arriba als totals declarats (p. ex. l'assessor ha
 * canviat el total), la diferència surt com «sense detallar»: mai s'inventa.
 */
export function declaredView(q: Record<string, unknown>): DashboardView | null {
  const salary = num(q.monthlyNetIncome) ?? 0;
  const otherTotal = num(q.monthlyOtherIncome) ?? 0;
  const sources = Array.isArray(q.otherIncomeSources) ? (q.otherIncomeSources as OtherIncomeSource[]).filter(s => num(s?.amount) !== undefined && s.amount > 0) : [];

  const inc: [string, string, number][] = [];
  if (salary > 0) inc.push(['sou', 'Sou net', salary]);
  const named = sources.reduce((s, x) => s + x.amount, 0);
  sources.forEach((s, i) => inc.push([`altres-${i}`, s.label || 'Altres ingressos', s.amount]));
  if (otherTotal - named > 0.5) inc.push(['altres', sources.length ? 'Altres ingressos (sense detallar)' : 'Altres ingressos', otherTotal - named]);
  const totalIncome = inc.reduce((s, [, , a]) => s + a, 0);

  const cats = (q.spendingByCategory && typeof q.spendingByCategory === 'object') ? q.spendingByCategory as Record<string, number> : undefined;
  const d = sumDeclared(cats);
  const fixedTotal = num(q.monthlyFixedExpenses);
  const variableTotal = num(q.monthlyVariableExpenses);
  const debt = num(q.monthlyDebtPayments) ?? 0;
  const oldTotal = num(q.monthlyExpenses);

  const sp: [string, string, number][] = [];
  if (d.any) {
    for (const k of DECLARABLE_KEYS) {
      const v = num(cats?.[k]);
      if (v) sp.push([k, SPENDING_CATEGORIES[k].label, v]);
    }
    if (fixedTotal !== undefined && fixedTotal - d.fixed > 0.5) sp.push(['fixes-resta', 'Despeses fixes sense detallar', fixedTotal - d.fixed]);
    if (variableTotal !== undefined && variableTotal - d.variable > 0.5) sp.push(['variables-resta', 'Despeses variables sense detallar', variableTotal - d.variable]);
  } else if (fixedTotal !== undefined || variableTotal !== undefined) {
    if (fixedTotal) sp.push(['fixes', 'Despeses fixes', fixedTotal]);
    if (variableTotal) sp.push(['variables', 'Despeses variables', variableTotal]);
  } else if (oldTotal) {
    sp.push(['total', 'Despeses (total)', oldTotal]);
  }
  if (debt > 0) sp.push(['deutes', 'Quotes de préstecs', debt]);
  const totalSpending = sp.reduce((s, [, , a]) => s + a, 0);

  if (totalIncome <= 0 && totalSpending <= 0) return null;
  const saved = round(totalIncome - totalSpending, 2);
  return {
    source: 'declarat', period: 'Mes típic (el que has declarat)',
    income: bars(inc, totalIncome), spending: bars(sp, totalSpending),
    totalIncome: round(totalIncome, 2), totalSpending: round(totalSpending, 2),
    saved, savedPct: totalIncome > 0 ? round((saved / totalIncome) * 100) : null,
    coarse: !d.any, credits: 0,
  };
}

/** Mesos que entren a la mitjana: els complets, o tots si cap no ho és. */
export function averageMonths(months: BankMonth[]): BankMonth[] {
  const full = months.filter(m => !m.partial);
  return full.length ? full : months;
}

/** Vista d'un mes concret de l'extracte, o de la mitjana (month = 'mitjana'). */
export function bankView(summary: BankSummary | undefined | null, month: string = 'mitjana'): DashboardView | null {
  const months = summary?.months ?? [];
  if (!months.length) return null;
  const pick = month === 'mitjana' ? averageMonths(months) : months.filter(m => m.month === month);
  if (!pick.length) return null;
  const n = pick.length;

  const inc = new Map<string, number>();
  const sp = new Map<string, number>();
  for (const m of pick) {
    for (const [k, v] of Object.entries(m.income)) inc.set(k, (inc.get(k) ?? 0) + (v ?? 0) / n);
    for (const [k, v] of Object.entries(m.spending)) sp.set(k, (sp.get(k) ?? 0) + (v ?? 0) / n);
  }
  const incEntries: [string, string, number][] = [...inc].map(([k, v]) => [k, (INCOME_SOURCES as Record<string, string>)[k] ?? k, v]);
  const spEntries: [string, string, number][] = [...sp].map(([k, v]) => [k, categoryLabel(k), v]);
  // Totals amb signe: una categoria negativa (devolució d'una compra d'un altre
  // mes) resta de la despesa. Les barres només mostren les positives i els %
  // es calculen sobre aquestes; la resta surt a «credits».
  const totalIncome = incEntries.reduce((s, [, , a]) => s + a, 0);
  const totalSpending = spEntries.reduce((s, [, , a]) => s + a, 0);
  const grossSpending = spEntries.reduce((s, [, , a]) => s + Math.max(0, a), 0);
  const credits = round(grossSpending - totalSpending, 2);
  const saved = round(totalIncome - totalSpending, 2);
  return {
    source: 'banc',
    period: month === 'mitjana' ? (n === 1 ? monthLabel(pick[0].month) : `Mitjana de ${n} mesos`) : monthLabel(month),
    income: bars(incEntries, totalIncome), spending: bars(spEntries, grossSpending),
    totalIncome: round(totalIncome, 2), totalSpending: round(totalSpending, 2),
    saved, savedPct: totalIncome > 0 ? round((saved / totalIncome) * 100) : null,
    coarse: false, credits,
  };
}

/** Ingressos i despesa de cada mes, per al gràfic d'evolució. */
export function monthlyTotals(summary: BankSummary | undefined | null): { month: string; label: string; income: number; spending: number; partial: boolean }[] {
  return (summary?.months ?? []).map(m => ({
    month: m.month,
    label: monthLabel(m.month),
    income: round(Object.values(m.income).reduce<number>((s, v) => s + (v ?? 0), 0), 2),
    spending: round(Object.values(m.spending).reduce<number>((s, v) => s + (v ?? 0), 0), 2),
    partial: m.partial,
  }));
}

/**
 * Declarat vs real: despesa variable (restaurants, oci, compres, viatges,
 * salut, altres, efectiu i bizums) que el client diu que té i la que surt de
 * l'extracte (mitjana). null si falta alguna de les dues.
 */
export function variableGap(q: Record<string, unknown>, summary: BankSummary | undefined | null): { declared: number; real: number; diff: number; diffPct: number } | null {
  const declared = num(q.monthlyVariableExpenses);
  const months = summary?.months?.length ? averageMonths(summary.months) : [];
  if (declared === undefined || !months.length) return null;
  let real = 0;
  for (const m of months) {
    for (const [k, v] of Object.entries(m.spending)) {
      const cat = (SPENDING_CATEGORIES as Record<string, { kind: string }>)[k];
      if (cat?.kind === 'variable') real += (v ?? 0) / months.length;
    }
  }
  real = round(real, 2);
  return { declared, real, diff: round(real - declared, 2), diffPct: declared > 0 ? round(((real - declared) / declared) * 100, 0) : 0 };
}
