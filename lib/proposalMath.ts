// lib/proposalMath.ts — part pura (sense BD), usable també des del navegador.
// La persistència és a lib/proposals.ts.
// Cartera PROPOSADA d'un client (fase C). És el que l'assessor recomana
// comprar, separat de la cartera REAL (lib/clientPortfolios.ts), que és el que
// el client té. Cada proposta té versions: l'última pot ser un esborrany
// editable; quan s'aprova queda congelada i serveix per generar l'informe.
// Editar després d'aprovar crea una versió nova (reestructuració).

import { FINANCIAL_PRODUCTS } from './products';
import { ADVISOR_FUNDS, ALTERNATE_CLASSES } from './fundUniverse';
import type { ManualPortfolioInput } from './manualReport';
import { capmReturn, type NavPerformance } from './navMath';
import { allocationBreakdown } from './fundClassification';
import { projectScenarios, arithmeticFromGeometric } from './scenarioProjection';
import { monthlySpending } from './budget';

/** Rendiment calculat amb els preus entrats a mà, per ISIN (lib/fundNavs.ts → getNavPerformanceMap). */
export type NavPerformanceMap = Record<string, NavPerformance>;

export type ProposalStatus = 'draft' | 'approved';
export const PROFILES = ['conservador', 'moderat', 'dinamic', 'agressiu'] as const;
export type ProposalProfile = typeof PROFILES[number];

export interface ProposalItem {
  isin:                  string;
  name:                  string;
  category:              string;
  weight:                number;   // 0–100
  risk:                  number;   // SRRI 1–7
  ter:                   number;   // % anual
  platform:              string;
  justification:         string;
  historicalReturn5Y?:   number;   // % anual, de la fitxa del fons
  historicalVolatility?: number;   // % anual, de la fitxa del fons
  performanceSource?:    string;   // d'on surten (p. ex. "Morningstar, 30/09/2026")
  beta?:                 number;   // β respecte del MSCI World, dels valors liquidatius oficials (CAPM)
}

export interface ProposalParams {
  profile:       ProposalProfile;
  objective:     string;
  horizon:       number;   // anys
  initialAmount: number;   // €
  monthlyAmount: number;   // €
  adminNote:     string;
}

export interface ClientProposal extends ProposalParams {
  id:          string;
  clientId:    string;
  version:     number;
  status:      ProposalStatus;
  items:       ProposalItem[];
  createdAt:   string;
  updatedAt:   string;
  approvedAt?: string;
  approvedBy?: string;
  suitability?:         ProposalSuitability;  // resultat en el moment d'aprovar
  suitabilityOverride?: string;               // motiu si s'aprova tot i no ser idònia
  appliedAt?:           string;               // quan s'ha passat a la cartera activa
  appliedBy?:           string;
  appliedPortfolioId?:  string;
  sharedAt?:            string;               // quan s'ha enviat al client (abans no el veu)
  sharedBy?:            string;
}

// ─── Dades de rendiment ───────────────────────────────────────────────────────
// Decisió de l'assessor (2026-11-06): CAP rendiment estimat a partir del SRRI.
// Un fons sense rendibilitat i volatilitat reals (catàleg o fitxa Morningstar a
// lib/fundUniverse.ts) deixa la proposta sense projecció i no es pot aprovar.
// Les xifres de lib/products.ts són estimacions acadèmiques, no observacions:
// NO compten. Compten: (1) els preus entrats a mà per l'admin amb prou
// historial (lib/navMath.ts, preferents perquè són dades pròpies i
// actualitzades) i (2) les dades amb font (fitxa) de lib/fundUniverse.ts.
export const hasPerformanceData = (x: ProposalItem) =>
  Number.isFinite(x.historicalReturn5Y) && Number.isFinite(x.historicalVolatility) && !!x.performanceSource?.trim();

/** Dades de rendiment verificades per a un ISIN: preus entrats a mà o, si no n'hi ha prou, fitxa amb font. */
export function verifiedPerformance(rawIsin: string, navs: NavPerformanceMap = {}): Pick<ProposalItem, 'historicalReturn5Y' | 'historicalVolatility' | 'performanceSource' | 'beta'> {
  const isin = rawIsin.trim().toUpperCase();
  const n = navs[isin];
  if (n && Number.isFinite(n.return5Y) && Number.isFinite(n.volatility)) {
    return { historicalReturn5Y: n.return5Y, historicalVolatility: n.volatility, performanceSource: n.source, beta: n.beta };
  }
  const a = ADVISOR_FUNDS.find(f => f.isin === isin);
  if (a && Number.isFinite(a.return5Y) && Number.isFinite(a.volatility) && a.source?.trim()) {
    return { historicalReturn5Y: a.return5Y, historicalVolatility: a.volatility, performanceSource: a.source };
  }
  return { historicalReturn5Y: undefined, historicalVolatility: undefined, performanceSource: undefined, beta: undefined };
}

/**
 * Rendiment anual esperat d'una línia (%). Decisió de l'assessor (2026-11-18): les
 * projeccions fan servir el CAPM (beta dels valors liquidatius oficials), no la
 * rendibilitat dels últims 5 anys, que surt massa optimista (10,6 % en la prova).
 * Sense beta (fitxa sense preus), es fa servir la rendibilitat històrica.
 */
export function expectedReturn(x: ProposalItem): number | undefined {
  return Number.isFinite(x.beta) ? capmReturn(x.beta!) : x.historicalReturn5Y;
}

function guessSrri(category: string): number {
  if (/monetari|money/i.test(category)) return 1;
  if (/fixa|bond|\bRF\b/i.test(category)) return 3;
  if (/mixt/i.test(category)) return 4;
  return 6; // renda variable per defecte (tots els fons de la llista de l'assessor)
}

/** TER oficial (KID / fitxa amb font) de la llista de l'assessor, si el tenim. */
export function officialTer(rawIsin: string): number | undefined {
  const a = ADVISOR_FUNDS.find(f => f.isin === sameFundClass(rawIsin));
  return a && a.ter !== undefined && a.ter > 0 && a.terSource?.trim() ? a.ter : undefined;
}

/**
 * Omple el TER de les línies que no en tenen (0 = no se sabia quan es va fer la
 * proposta) amb el TER oficial d'avui. No toca cap TER que ja tingui valor:
 * pot ser un valor escrit a mà per l'assessor.
 */
export function withKnownTer<T extends Pick<ProposalItem, 'isin' | 'ter'>>(items: T[]): T[] {
  return items.map(x => (x.ter > 0 ? x : { ...x, ter: officialTer(x.isin) ?? x.ter ?? 0 }));
}

/** Converteix un ISIN conegut en una línia de proposta amb les dades del catàleg. */
export function fundToItem(rawIsin: string, weight = 0, navs: NavPerformanceMap = {}): ProposalItem | null {
  const isin = sameFundClass(rawIsin);
  const p = FINANCIAL_PRODUCTS.find(f => f.isin?.toUpperCase() === isin);
  if (p) {
    return {
      isin, name: p.name, category: p.category, weight,
      risk: p.mifidRiskIndicator ?? Math.min(7, Math.round(p.risk * 1.2)),
      ter: officialTer(isin) ?? p.ter, platform: '', justification: p.justification, // el TER amb font mana sobre el del catàleg
      ...verifiedPerformance(isin, navs), // les estimacions del catàleg no es fan servir
    };
  }
  const a = ADVISOR_FUNDS.find(f => f.isin === isin);
  if (a) {
    return {
      isin, name: a.name, category: a.category, weight,
      risk: a.srri ?? guessSrri(a.category), ter: a.ter ?? 0, platform: '', justification: '',
      ...verifiedPerformance(isin, navs),
    };
  }
  // Fons fora de la llista però amb preus entrats a mà: SRRI i TER a mà.
  const n = navs[isin];
  if (n) {
    return {
      isin, name: n.name ?? '', category: '', weight, risk: 5, ter: 0, platform: '', justification: '',
      ...verifiedPerformance(isin, navs),
    };
  }
  return null;
}

/**
 * Classes del catàleg antic sense preus que són el MATEIX fons que una classe
 * de la llista de l'assessor amb valors liquidatius oficials. Es fa servir la
 * classe amb preus (si no, la proposta surt "sense dades de rendiment").
 */
export const SAME_FUND_CLASS: Record<string, string> = {
  IE00B04GQQ17: 'IE0007472115', // Vanguard Euro Government Bond Index Fund: institucional → EUR Acc (Investor)
};

/** ISIN normalitzat; si és una classe sense preus d'un fons que ja tenim, la classe amb preus. */
export function sameFundClass(rawIsin: string): string {
  const isin = rawIsin.trim().toUpperCase();
  return SAME_FUND_CLASS[isin] ?? isin;
}

export interface FundOption { isin: string; name: string; category: string; source: 'advisor' | 'catalog'; hasData: boolean }

/**
 * Llista de fons que l'assessor pot triar: primer els seus (tots tenen preus
 * oficials; els que encara no arriben a 3 anys surten marcats sense dades) i,
 * del catàleg antic, NOMÉS els que tenen dades de rendiment verificades. La
 * resta del catàleg no té preus i omplia la proposta de "Falten dades".
 * Un ISIN fora de la llista es pot continuar escrivint a mà.
 */
export function fundOptions(navs: NavPerformanceMap = {}): FundOption[] {
  const seen = new Set<string>(Object.keys(SAME_FUND_CLASS));
  const out: FundOption[] = [];
  const hasData = (isin: string) => Number.isFinite(verifiedPerformance(isin, navs).historicalReturn5Y);
  for (const f of ALTERNATE_CLASSES) seen.add(f.isin); // es tria la classe principal del fons
  for (const f of ADVISOR_FUNDS) {
    seen.add(f.isin);
    out.push({ isin: f.isin, name: f.name, category: f.category, source: 'advisor', hasData: hasData(f.isin) });
  }
  for (const p of FINANCIAL_PRODUCTS) {
    const isin = p.isin?.toUpperCase();
    if (!isin || seen.has(isin)) continue;
    seen.add(isin);
    if (hasData(isin)) out.push({ isin, name: p.name, category: p.category, source: 'catalog', hasData: true });
  }
  return out;
}

// ─── Mètriques de la proposta ─────────────────────────────────────────────────

export interface ProposalStats {
  totalWeight:      number;
  weightOk:         boolean;   // suma 100 % (±0,01)
  grossReturn:      number;   // % anual ponderat esperat (CAPM; històric si un fons no té beta)
  historicReturn:   number;   // % anual ponderat dels últims anys (informatiu, no es projecta)
  returnBasis:      'capm' | 'historic' | 'mixed';   // d'on surt grossReturn
  ter:              number;   // % anual ponderat
  netReturn:        number;   // brut − TER (pot ser negatiu: p. ex. monetari amb TER alt)
  volatility:       number;   // % anual ponderat (sense diversificació: conservador)
  risk:             number;   // SRRI ponderat
  complete:         boolean;  // tots els fons tenen rendiment i volatilitat reals
  missing:          { isin: string; name: string }[];  // fons sense aquestes dades
  terMissing:       { isin: string; name: string }[];  // fons sense TER (0 = no se sap; cap fons cobra 0 %)
  totalInvested:    number;   // aportat al final de l'horitzó
  // Percentils reals d'una simulació Monte Carlo (lib/scenarioProjection.ts):
  // 1 de cada 10 casos acaba per sota de p10; la meitat per sota de p50.
  p10: number; p50: number; p90: number;
  rate10: number; rate50: number; rate90: number;  // rendiment anual equivalent de cada escenari (pot ser negatiu)
  probabilityOfLoss: number;  // % de casos que acaben amb menys diners dels aportats
  badYearReturn:     number;  // % d'un mal any (1 de cada 20)
  yearly: { year: number; invested: number; p10: number; p50: number; p90: number }[];
}

/** Valor futur d'una aportació inicial + mensual a interès compost mensual. */
export function projection(initial: number, monthly: number, annualRatePct: number, years: number): number {
  const r = annualRatePct / 100 / 12;
  const n = years * 12;
  const fi = initial * Math.pow(1 + r, n);
  const fm = r > 0 ? monthly * ((Math.pow(1 + r, n) - 1) / r) : monthly * n;
  return fi + fm;
}

/**
 * Mètriques ponderades de la proposta. Escenaris P10/P50/P90 = percentils d'una
 * simulació Monte Carlo determinista (lib/scenarioProjection.ts), la mateixa que
 * fa servir l'informe PDF, perquè els números de pantalla i d'informe coincideixin.
 * Sense mínims artificials: l'escenari desfavorable pot perdre diners.
 */
export function proposalStats(p: Pick<ClientProposal, 'items' | 'horizon' | 'initialAmount' | 'monthlyAmount'>): ProposalStats {
  const w = (x: ProposalItem) => (x.weight || 0) / 100;
  // Rendiment i volatilitat només dels fons amb dades: si en falta algun,
  // complete = false i la UI / l'aprovació no fan servir aquestes xifres.
  const ret = (x: ProposalItem) => expectedReturn(x) ?? 0;
  const hist = (x: ProposalItem) => x.historicalReturn5Y ?? 0;
  const vol = (x: ProposalItem) => x.historicalVolatility ?? 0;
  const missing = p.items.filter(x => !hasPerformanceData(x)).map(x => ({ isin: x.isin, name: x.name || x.isin }));
  // La llista de fons de l'assessor encara no porta el TER de la majoria: es desava com a 0 i
  // el rendiment net sortia inflat sense cap avís.
  const terMissing = p.items.filter(x => (x.weight || 0) > 0 && !(x.ter > 0)).map(x => ({ isin: x.isin, name: x.name || x.isin }));

  const totalWeight = p.items.reduce((s, x) => s + (x.weight || 0), 0);
  const grossReturn = p.items.reduce((s, x) => s + w(x) * ret(x), 0);
  const historicReturn = p.items.reduce((s, x) => s + w(x) * hist(x), 0);
  const withBeta = p.items.filter(x => Number.isFinite(x.beta)).length;
  const returnBasis: ProposalStats['returnBasis'] = withBeta === p.items.length && withBeta > 0 ? 'capm' : withBeta === 0 ? 'historic' : 'mixed';
  const ter         = p.items.reduce((s, x) => s + w(x) * (x.ter || 0), 0);
  const volatility  = p.items.reduce((s, x) => s + w(x) * vol(x), 0);
  const risk        = p.items.reduce((s, x) => s + w(x) * x.risk, 0);
  const netReturn   = grossReturn - ter;

  // Per projectar cal el rendiment esperat ARITMÈTIC: el CAPM ja ho és; la
  // rendibilitat històrica (CAGR) es converteix perquè no es descompti dues
  // vegades l'efecte de la volatilitat.
  const projReturn = p.items.reduce((s, x) => s + w(x) * (Number.isFinite(x.beta) ? ret(x) : arithmeticFromGeometric(ret(x), vol(x))), 0) - ter;
  const sc = projectScenarios({
    initial: p.initialAmount, monthly: p.monthlyAmount, years: p.horizon,
    expectedReturnPct: projReturn, volatilityPct: volatility,
  });

  return {
    totalWeight, weightOk: Math.abs(totalWeight - 100) < 0.01,
    grossReturn, historicReturn, returnBasis, ter, netReturn, volatility, risk,
    complete: missing.length === 0, missing, terMissing,
    totalInvested: sc.invested, p10: sc.p10, p50: sc.p50, p90: sc.p90,
    rate10: sc.rate10, rate50: sc.rate50, rate90: sc.rate90,
    probabilityOfLoss: sc.probabilityOfLoss, badYearReturn: sc.badYearReturn,
    yearly: sc.yearly,
  };
}

/** Pesos actuals de la cartera real (per valor de mercat), per partir-ne. */
export function itemsFromHoldings(holdings: { assetIsin: string; assetName: string; assetCategory: string; broker: string; quantity: number; currentPrice: number }[], navs: NavPerformanceMap = {}): ProposalItem[] {
  const total = holdings.reduce((s, h) => s + h.quantity * h.currentPrice, 0);
  if (total <= 0) return [];
  const byIsin = new Map<string, ProposalItem>();
  for (const h of holdings) {
    const value = h.quantity * h.currentPrice;
    const prev = byIsin.get(h.assetIsin);
    if (prev) { prev.weight += value / total * 100; continue; }
    const base = fundToItem(h.assetIsin, 0, navs) ?? {
      isin: h.assetIsin, name: h.assetName, category: h.assetCategory, weight: 0,
      risk: guessSrri(h.assetCategory), ter: 0, platform: '', justification: '',
    };
    byIsin.set(h.assetIsin, { ...base, name: h.assetName || base.name, platform: h.broker, weight: value / total * 100 });
  }
  return roundWeights([...byIsin.values()]);
}

/** Arrodoneix a enters mantenint la suma exactament a 100 (mètode del residu més gran). */
export function roundWeights(items: ProposalItem[]): ProposalItem[] {
  const total = items.reduce((s, x) => s + x.weight, 0);
  if (total <= 0) return items;
  const scaled = items.map(x => x.weight / total * 100);
  const floors = scaled.map(Math.floor);
  let rest = 100 - floors.reduce((s, x) => s + x, 0);
  const order = scaled.map((v, i) => ({ i, frac: v - floors[i] })).sort((a, b) => b.frac - a.frac);
  for (const { i } of order) { if (rest <= 0) break; floors[i]++; rest--; }
  return items.map((x, i) => ({ ...x, weight: floors[i] }));
}

/** Dades per a l'informe PDF existent (ManualReportPDF). */
export function proposalToReportInput(
  p: ClientProposal,
  client: { name: string; email: string },
  personal: Record<string, unknown> = {},
): ManualPortfolioInput {
  const num = (k: string) => (typeof personal[k] === 'number' ? personal[k] as number : undefined);
  // Ingressos nets al mes: el que diu el client, o el sou net anual / 12 (amb les pagues
  // extres prorratejades). Mai el camp antic annualIncome: era el sou BRUT i dividir-lo
  // per 12 mostrava uns "ingressos nets" inflats a l'informe.
  const annualNet = num('annualNetIncome');
  const salaryNet = num('monthlyNetIncome') ?? (annualNet != null ? Math.round(annualNet / 12) : undefined);
  // + altres ingressos mensuals que no són el sou (Excel v5: extres, lloguers…).
  const other = num('monthlyOtherIncome');
  const monthlyNet = salaryNet === undefined && other === undefined ? undefined : (salaryNet ?? 0) + (other ?? 0);
  // Des de «Les meves finances» es desen ingressos nets mensuals i despeses fixes + variables
  // (sense annualIncome ni monthlyExpenses): sense això el PDF amagava tot el perfil financer.
  // Mateixa definició de despeses que «Les meves finances» i el fons d'emergència (lib/budget.ts):
  // fixes + variables + quotes de deutes, o la despesa total + quotes.
  const expenses = monthlySpending({
    monthlyFixedExpenses: num('monthlyFixedExpenses'), monthlyVariableExpenses: num('monthlyVariableExpenses'),
    monthlyDebtPayments: num('monthlyDebtPayments'), monthlyExpenses: num('monthlyExpenses'),
  }) ?? undefined;
  return {
    clientName: client.name, clientEmail: client.email,
    investorProfile: p.profile, objective: p.objective, horizon: p.horizon,
    initialAmount: p.initialAmount, monthlyAmount: p.monthlyAmount,
    adminNote: p.adminNote,
    assets: p.items.map(x => ({
      name: x.name, isin: x.isin, ticker: x.isin, weight: x.weight, category: x.category,
      risk: x.risk, ter: x.ter, platform: x.platform, justification: x.justification,
      historicalReturn5Y: x.historicalReturn5Y, historicalVolatility: x.historicalVolatility,
      expectedReturn: expectedReturn(x), beta: x.beta,
    })),
    monthlyIncome:   monthlyNet,
    monthlyExpenses: expenses,
    deutes:          num('totalDebt'),
    patrimoni:       num('netWorth'),
    fondEmergencia:  num('currentSavings'),
    employmentType:  typeof personal.employmentType === 'string' ? personal.employmentType : undefined,
    goals:           Array.isArray(personal.goals)
      ? (personal.goals as Record<string, unknown>[])
          .filter(g => typeof g?.description === 'string' && (g.description as string).trim())
          .map(g => ({
            description: String(g.description).trim(),
            horizon:     typeof g.horizon === 'string' ? g.horizon : undefined,
            amount:      typeof g.amount === 'number' && g.amount > 0 ? g.amount : undefined,
            targetYear:  typeof g.targetYear === 'number' ? g.targetYear : undefined,
          }))
      : undefined,
  };
}

export function validateForApproval(p: Pick<ClientProposal, 'items' | 'initialAmount' | 'monthlyAmount' | 'horizon'>): string | null {
  if (!p.items.length) return 'La proposta no té cap fons';
  const s = proposalStats(p);
  if (!s.complete) return `Falten rendibilitat i volatilitat reals de: ${s.missing.map(m => m.name).join(', ')}. Cal entrar-ne els preus (Admin → Preus dels fons) o la fitxa.`;
  if (!s.weightOk) return `Els pesos sumen ${s.totalWeight.toFixed(2)} %, han de sumar 100 %`;
  if (p.items.some(x => x.weight <= 0)) return 'Hi ha fons amb pes 0: treu-los o dona\'ls pes';
  if (new Set(p.items.map(x => x.isin)).size !== p.items.length) return 'Hi ha fons repetits';
  if (p.initialAmount <= 0 && p.monthlyAmount <= 0) return 'Cal un import inicial o una aportació mensual';
  if (p.horizon < 1) return 'L\'horitzó ha de ser d\'almenys 1 any';
  return null;
}


// ─── Idoneïtat (MiFID II, simplificada per a propostes en escala SRRI 1–7) ────
// Equivalent a lib/suitability.ts (que treballa amb productes del catàleg en
// escala 1–5) però aplicat a les línies de la proposta, que poden ser fons de
// fora del catàleg. Es comprova al servidor abans d'aprovar.

export type SuitabilityLevel = 'adequate' | 'borderline' | 'inadequate';
export interface ProposalSuitability {
  status: SuitabilityLevel;
  issues: { level: Exclude<SuitabilityLevel, 'adequate'>; message: string }[];
}

/** SRRI mitjà ponderat màxim per perfil. */
export const MAX_AVG_SRRI: Record<ProposalProfile, number> = { conservador: 3, moderat: 4.5, dinamic: 5.5, agressiu: 7 };
/** SRRI màxim d'un sol fons per perfil. */
// Conservador: abans 5. Tots els fons indexats de borsa mundial tenen SRRI 6 a
// les dades (l'Amundi MSCI World sortia 5 per una estimació del catàleg antic),
// i amb 5 un conservador no podia tenir ni un 1 % de borsa tot i que la franja
// en permet fins al 30 %. El risc el limiten la franja de renda variable i
// l'SRRI mitjà (≤ 3). Decisió pendent de confirmar per l'Aitor (2026-12-01).
export const MAX_FUND_SRRI: Record<ProposalProfile, number> = { conservador: 6, moderat: 6, dinamic: 7, agressiu: 7 };
/**
 * Franja de renda variable (% de la cartera) per perfil. És la mateixa que surt a
 * l'IPS de l'informe (restriccions d'assignació). Abans només es mirava l'SRRI
 * mitjà, i com que molts indexats de RV tenen SRRI 4, una cartera 100 % RV
 * podia sortir «adequada» per a un moderat.
 */
export const EQUITY_LIMITS: Record<ProposalProfile, { rvMin: number; rvMax: number; rfMin: number; rfMax: number }> = {
  conservador: { rvMin: 0,  rvMax: 30,  rfMin: 50, rfMax: 100 },
  moderat:     { rvMin: 20, rvMax: 60,  rfMin: 30, rfMax: 70  },
  dinamic:     { rvMin: 50, rvMax: 85,  rfMin: 10, rfMax: 50  },
  agressiu:    { rvMin: 70, rvMax: 100, rfMin: 0,  rfMax: 30  },
};

/** Problema de la franja de renda variable, o null si la cartera hi cap. */
export function equityLimitIssue(profile: string, equityPct: number): { level: 'inadequate' | 'borderline'; message: string } | null {
  const lim = EQUITY_LIMITS[profile as ProposalProfile];
  if (!lim) return null;
  const label = PROFILE_LABEL[profile] ?? profile;
  const pctTxt = equityPct.toFixed(1).replace('.', ',');
  if (equityPct > lim.rvMax + 0.05) {
    return { level: 'inadequate', message: `Renda variable ${pctTxt} %: supera el màxim del ${lim.rvMax} % per a perfil ${label}` };
  }
  if (equityPct < lim.rvMin - 0.05) {
    return { level: 'borderline', message: `Renda variable ${pctTxt} %: per sota del mínim del ${lim.rvMin} % per a perfil ${label}` };
  }
  return null;
}

const KNOWLEDGE: Record<string, number> = { cap: 0, basic: 1, intermedi: 2, 'avançat': 3, expert: 4 };
const PROFILE_LABEL: Record<string, string> = { conservador: 'conservador', moderat: 'moderat', dinamic: 'dinàmic', agressiu: 'agressiu' };

export function checkProposalSuitability(
  p: Pick<ClientProposal, 'items' | 'profile' | 'horizon'> & { monthlyAmount?: number },
  questionnaire: Record<string, unknown> = {},
  leadProfile?: string,
): ProposalSuitability {
  const issues: ProposalSuitability['issues'] = [];
  const weighted = p.items.reduce((s, x) => s + (x.weight || 0) / 100 * x.risk, 0);
  const label = PROFILE_LABEL[p.profile] ?? p.profile;

  if (weighted > MAX_AVG_SRRI[p.profile] + 1e-9) {
    issues.push({ level: 'inadequate', message: `Risc mitjà SRRI ${weighted.toFixed(2)} supera el màxim ${MAX_AVG_SRRI[p.profile]} per a perfil ${label}` });
  }
  for (const x of p.items) {
    if (x.weight > 0 && x.risk > MAX_FUND_SRRI[p.profile]) {
      issues.push({ level: 'inadequate', message: `${x.name || x.isin}: SRRI ${x.risk} massa alt per a perfil ${label} (màx. ${MAX_FUND_SRRI[p.profile]})` });
    }
  }
  const rvIssue = equityLimitIssue(p.profile, allocationBreakdown(p.items).equity);
  if (rvIssue) issues.push(rvIssue);

  const equityWeight = p.items.filter(x => x.risk >= 5).reduce((s, x) => s + (x.weight || 0), 0);
  if (p.horizon < 3 && equityWeight > 30) {
    issues.push({ level: 'inadequate', message: `Horitzó de ${p.horizon} anys massa curt per a un ${equityWeight.toFixed(0)} % en fons de risc alt (SRRI ≥ 5)` });
  }

  const hasQ = Object.keys(questionnaire).some(k => ['financialKnowledge', 'liquidityNeed', 'investmentHorizon'].includes(k));
  if (!hasQ) {
    issues.push({ level: 'borderline', message: 'El client no té qüestionari: no es pot comprovar coneixement ni necessitat de liquiditat' });
  } else {
    const k = KNOWLEDGE[String(questionnaire.financialKnowledge)] ?? 0;
    if (k < 2 && p.items.some(x => x.weight > 0 && x.risk >= 5)) {
      issues.push({ level: 'borderline', message: `Coneixement financer "${questionnaire.financialKnowledge ?? 'desconegut'}": cal explicar bé els fons de risc alt (SRRI ≥ 5)` });
    }
    const liq = String(questionnaire.liquidityNeed ?? '');
    if ((liq === 'necessito-ja' || liq === 'potser-6-mesos') && weighted >= 4) {
      issues.push({ level: 'inadequate', message: 'El client necessita liquiditat a curt termini i la cartera té risc mitjà o alt' });
    }
  }
  // Capacitat i tolerància que el client declara a l'Excel (v3). Són avisos, no bloquegen:
  // l'assessor decideix, però queda escrit que se n'ha adonat.
  const comfy = typeof questionnaire.monthlyInvestable === 'number' ? questionnaire.monthlyInvestable : undefined;
  if (comfy !== undefined && (p.monthlyAmount ?? 0) > comfy) {
    issues.push({ level: 'borderline', message: `L'aportació mensual (${Math.round(p.monthlyAmount!)} €) supera el que el client diu que pot invertir sense patir (${Math.round(comfy)} €)` });
  }
  if (questionnaire.drawdownReaction === 'vendre-tot' && weighted >= 4) {
    issues.push({ level: 'borderline', message: 'El client diu que ho vendria tot si la cartera baixés un 20 %, i la cartera té risc mitjà o alt' });
  }
  if (leadProfile && (PROFILES as readonly string[]).includes(leadProfile) && leadProfile !== p.profile) {
    issues.push({ level: 'borderline', message: `El perfil del qüestionari és ${PROFILE_LABEL[leadProfile]}, però la proposta és per a ${label}` });
  }

  const status: SuitabilityLevel = issues.some(i => i.level === 'inadequate') ? 'inadequate' : issues.length ? 'borderline' : 'adequate';
  return { status, issues };
}
