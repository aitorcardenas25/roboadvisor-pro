// lib/fundFactsheet.ts — fitxa de cada fons (part pura, sense BD).
// Petició de l'Aitor (2026-12-15): de cada fons que es pot triar, saber
// comissions, rendibilitat, volatilitat, Sharpe i caiguda màxima amb dades
// 100 % verificables, amb la font i la data de cada xifra.
//
// Regles:
// - Rendibilitats, volatilitat, Sharpe i caiguda surten NOMÉS dels valors
//   liquidatius oficials desats a fund_navs (últim preu de cada mes).
// - Tots els fons es mesuren sobre els MATEIXOS mesos: fins al final de l'últim
//   mes tancat (p. ex. el 15/12 → fins al 30/11). Si un fons no té preu d'aquell
//   mes, no surt cap xifra (es diu que els preus no estan al dia), perquè no
//   seria comparable amb la resta.
// - Si falta un preu mensual dins d'un període, aquella xifra queda buida. Mai
//   s'interpola ni s'estima.
// - El TER només surt si té font (KID, fitxa oficial o web de la gestora amb
//   data). Si no en té, es diu «pendent de verificar»: no es mostra la xifra
//   del catàleg antic, que no té font.

import { monthEndSeries, fmtDate, CAPM_ASSUMPTIONS, type NavPoint } from './navMath';

/** Tipus sense risc per al Sharpe: el mateix 2 % de tota l'app (tipus de dipòsit del BCE). */
export const FACTSHEET_RISK_FREE = CAPM_ASSUMPTIONS.riskFree;
/** Període de la volatilitat i del Sharpe (mesos). */
export const RISK_WINDOW_MONTHS = 36;
/** Període de la caiguda màxima (mesos). */
export const DRAWDOWN_WINDOW_MONTHS = 60;

export const FACTSHEET_METHOD =
  'Rendibilitats: variació del valor liquidatiu oficial entre finals de mes (1 any) i anualitzada (3 i 5 anys). ' +
  'Volatilitat: desviació estàndard dels 36 rendiments mensuals dels últims 3 anys, anualitzada (× √12). ' +
  `Ràtio de Sharpe (Sharpe, 1966): (rendibilitat anualitzada a 3 anys − ${FACTSHEET_RISK_FREE.toLocaleString('ca-ES', { minimumFractionDigits: 2 })} % sense risc) ÷ volatilitat a 3 anys. ` +
  'Caiguda màxima: la pitjor baixada des d\'un màxim previ amb els preus de final de mes dels últims 5 anys (dins d\'un mes pot haver estat més gran). ' +
  'Tots els fons es calculen fins al mateix final de mes. Rendibilitats passades no garanteixen resultats futurs.';

export interface FactsheetTerInput { ter?: number | null; terSource?: string | null }

export interface FundFactsheet {
  isin:          string;
  name:          string;
  category:      string;
  currency:      string | null;
  /** Mes tancat comú per a tots els fons (aaaa-mm) i data del preu fet servir. */
  refMonth:      string;
  asOfDate:      string | null;
  lastNavDate:   string | null;   // últim preu desat (pot ser d'aquest mes)
  firstNavDate:  string | null;
  return1Y:      number | null;   // %, no anualitzada
  return3Y:      number | null;   // % anual
  return5Y:      number | null;   // % anual
  volatility3Y:  number | null;   // % anual
  sharpe3Y:      number | null;
  maxDrawdown:   number | null;   // %, negatiu (0 = no ha baixat mai)
  drawdownFrom:  string | null;   // primer preu de la finestra de la caiguda
  drawdownYears: number | null;
  ter:           number | null;
  terSource:     string | null;
  /** Classe de distribució: el preu baixa quan paga dividend i les xifres no l'inclouen. */
  distribution:  boolean;
  /** D'on surten les xifres de rendiment, en paraules. */
  navSource:     string;
  warnings:      string[];
}

const r2 = (x: number) => Math.round(x * 100) / 100;
function mIndex(ym: string): number { const [y, m] = ym.split('-').map(Number); return y * 12 + (m - 1); }
function addMonths(ym: string, n: number): string {
  const t = mIndex(ym) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}

/** Últim mes natural tancat abans de `asOf` (aaaa-mm). El 15/12/2026 → 2026-11. */
export function lastClosedMonth(asOf: Date = new Date()): string {
  return addMonths(asOf.toISOString().slice(0, 7), -1);
}

/**
 * Xifres d'un fons fins a `refMonth` (inclòs), amb els preus de final de mes.
 * `points` pot ser diari o mensual: es queda l'últim preu de cada mes.
 */
export function computeFactsheet(
  fund: { isin: string; name: string; category?: string; currency?: string | null } & FactsheetTerInput,
  points: Pick<NavPoint, 'date' | 'nav'>[],
  refMonth: string,
  opts: { distribution?: boolean } = {},
): FundFactsheet {
  const sorted = [...points].filter(p => p.nav > 0).sort((a, b) => a.date.localeCompare(b.date));
  const monthly = monthEndSeries(sorted).filter(p => p.month <= refMonth);
  const byMonth = new Map(monthly.map(p => [p.month, p]));
  const ref = byMonth.get(refMonth) ?? null;
  // Una font marcada «pendent de verificar» no compta: el TER surt com a pendent.
  const terOk = typeof fund.ter === 'number' && fund.ter > 0 && !!fund.terSource?.trim() && !/pendent/i.test(fund.terSource);
  const warnings: string[] = [];

  const out: FundFactsheet = {
    isin: fund.isin, name: fund.name, category: fund.category ?? '', currency: fund.currency ?? null,
    refMonth, asOfDate: ref?.date ?? null,
    lastNavDate: sorted.at(-1)?.date ?? null, firstNavDate: sorted[0]?.date ?? null,
    return1Y: null, return3Y: null, return5Y: null, volatility3Y: null, sharpe3Y: null,
    maxDrawdown: null, drawdownFrom: null, drawdownYears: null,
    ter: terOk ? fund.ter! : null, terSource: terOk ? fund.terSource!.trim() : null,
    distribution: !!opts.distribution,
    navSource: 'Valors liquidatius oficials desats a Factor OTC',
    warnings,
  };
  if (!terOk) warnings.push('Comissions (TER) pendents de verificar al document oficial del fons.');
  if (opts.distribution) warnings.push('Classe de distribució: el preu baixa quan el fons paga dividends i aquestes xifres no els inclouen.');

  if (!sorted.length) { warnings.unshift('Encara no hi ha preus oficials d\'aquest fons.'); return out; }
  if (!ref) {
    warnings.unshift(`No hi ha preu de final de ${monthLabel(refMonth)}: les xifres no es poden comparar amb la resta de fons fins que s'actualitzi.`);
    return out;
  }
  out.navSource = `Valors liquidatius oficials desats a Factor OTC, fins al ${fmtDate(ref.date)}`;

  // Rendibilitats: cal el preu exacte del mes d'inici. Si no hi és, no s'estima.
  const ret = (months: number): number | null => {
    const start = byMonth.get(addMonths(refMonth, -months));
    if (!start) return null;
    const total = ref.nav / start.nav;
    return r2((months <= 12 ? total - 1 : Math.pow(total, 12 / months) - 1) * 100);
  };
  out.return1Y = ret(12);
  out.return3Y = ret(36);
  out.return5Y = ret(60);

  // Volatilitat a 3 anys: els 36 rendiments mensuals seguits han d'existir.
  const rets: number[] = [];
  for (let i = RISK_WINDOW_MONTHS - 1; i >= 0; i--) {
    const a = byMonth.get(addMonths(refMonth, -i - 1)), b = byMonth.get(addMonths(refMonth, -i));
    if (!a || !b) { rets.length = 0; break; }
    rets.push(b.nav / a.nav - 1);
  }
  if (rets.length === RISK_WINDOW_MONTHS) {
    const mean = rets.reduce((s, x) => s + x, 0) / rets.length;
    const variance = rets.reduce((s, x) => s + (x - mean) ** 2, 0) / (rets.length - 1);
    out.volatility3Y = r2(Math.sqrt(variance) * Math.sqrt(12) * 100);
  }
  if (out.return3Y !== null && out.volatility3Y !== null && out.volatility3Y > 0) {
    out.sharpe3Y = r2((out.return3Y - FACTSHEET_RISK_FREE) / out.volatility3Y);
  }

  // Caiguda màxima: últims 5 anys (o tot l'historial si és més curt), preus de final de mes.
  const ddStart = addMonths(refMonth, -DRAWDOWN_WINDOW_MONTHS);
  const win = monthly.filter(p => p.month >= ddStart);
  if (win.length >= 2) {
    let peak = -Infinity, mdd = 0;
    for (const p of win) { peak = Math.max(peak, p.nav); mdd = Math.min(mdd, p.nav / peak - 1); }
    out.maxDrawdown = r2(mdd * 100);
    out.drawdownFrom = win[0].date;
    out.drawdownYears = r2((mIndex(refMonth) - mIndex(win[0].month)) / 12);
  }

  const histYears = (mIndex(refMonth) - mIndex(monthly[0].month)) / 12;
  if (out.return5Y === null && histYears < 5) {
    warnings.push(`Historial de ${histYears.toLocaleString('ca-ES', { maximumFractionDigits: 1 })} anys: no hi ha xifres a 5 anys${histYears < 3 ? ' ni a 3' : ''}.`);
  } else if (out.return3Y === null || out.volatility3Y === null || out.return5Y === null) {
    warnings.push('Falten preus d\'algun mes dins del període: les xifres afectades es deixen en blanc.');
  }
  return out;
}

const MONTHS = ['gener', 'febrer', 'març', 'abril', 'maig', 'juny', 'juliol', 'agost', 'setembre', 'octubre', 'novembre', 'desembre'];
/** «novembre de 2026» */
export function monthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTHS[m - 1]} de ${y}`;
}
