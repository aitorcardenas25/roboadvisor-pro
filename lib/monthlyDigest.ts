// lib/monthlyDigest.ts
// Correu automàtic de cada mes al client: com ha anat la seva cartera el mes
// passat (valor, aportacions, guany). Només descriu dades seves: no recomana res.
//
// Quan s'envia: el cron diari dels preus (/api/cron/fund-navs) el prova cada dia
// del 5 al 15 del mes. Per a cada client s'envia un sol cop per mes, quan ja hi
// ha el valor liquidatiu de final de mes de tots els seus fons (els índexs
// d'iShares arriben ~2 dies hàbils tard). Si un dia no es pot, es torna a provar
// l'endemà. Es pot apagar amb MONTHLY_CLIENT_EMAIL=off a Vercel.
import { holdingAt, type ValuationHolding, type ValuationPoint, type ValuationTx } from './portfolioValuation';
import type { NavPoint } from './navMath';

export interface MonthlyDigest {
  month:        string;          // aaaa-mm
  monthLabel:   string;          // "desembre del 2026"
  monthName:    string;          // "desembre"
  date:         string;          // últim dia del mes (aaaa-mm-dd)
  value:        number;          // valor a final de mes
  flow:         number;          // aportacions netes del mes (+ posar, − treure)
  gain:         number;          // guany o pèrdua del mes sense comptar aportacions
  monthReturn:  number | null;   // % del mes (Modified Dietz); null si la cartera va començar aquest mes
  invested:     number;          // capital net aportat acumulat
  totalGain:    number;          // valor − aportat
  totalReturn:  number | null;   // % acumulat sobre l'aportat
}

const MONTHS = ['gener', 'febrer', 'març', 'abril', 'maig', 'juny', 'juliol', 'agost', 'setembre', 'octubre', 'novembre', 'desembre'];
const round2 = (n: number) => Math.round(n * 100) / 100;

/** "desembre del 2026" / "abril del 2027" → amb "d'" davant de vocal: "d'abril". */
export function monthName(month: string): string { return MONTHS[Number(month.slice(5, 7)) - 1]; }
export function monthLabel(month: string): string { return `${monthName(month)} del ${month.slice(0, 4)}`; }
/** "de desembre" / "d'abril" / "d'octubre" */
export function deMonth(month: string): string {
  const n = monthName(month);
  return /^[aeiouàèéíòóú]/i.test(n) ? `d'${n}` : `de ${n}`;
}

/** "al desembre" / "a l'abril" */
export function alMonth(month: string): string {
  const n = monthName(month);
  return /^[aeiouàèéíòóú]/i.test(n) ? `a l'${n}` : `al ${n}`;
}

/** Mes anterior a la data donada (aaaa-mm). */
export function previousMonth(today: string): string {
  let y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7)) - 1;
  if (m === 0) { m = 12; y--; }
  return `${y}-${String(m).padStart(2, '0')}`;
}

export function lastDayOf(month: string): string {
  const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7));
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/**
 * Resum del mes a partir de la sèrie de valoració amb VL oficials.
 * Cal el punt de final de mes i, si la cartera ja existia abans, el de final del
 * mes anterior (si falta, el resultat cobriria més d'un mes: no es dona).
 * Si la cartera va començar aquest mes, l'aportació del mes és tot el que s'hi ha
 * posat i no hi ha % del mes. Retorna null si no es pot calcular bé.
 */
export function buildMonthlyDigest(points: ValuationPoint[], month: string): MonthlyDigest | null {
  const end = lastDayOf(month);
  const prevEnd = lastDayOf(previousMonth(`${month}-01`));
  const e = points.find(p => p.date === end);
  if (!e || (e.value <= 0 && e.invested <= 0)) return null;
  const s = points.find(p => p.date === prevEnd);
  const startedThisMonth = !points.some(p => p.date <= prevEnd);
  if (!s && !startedThisMonth) return null;
  const flow = s ? e.invested - s.invested : e.invested;
  const gain = s ? e.value - s.value - flow : e.value - e.invested;
  // Modified Dietz (Dietz, 1968): aportacions a mig mes
  const base = s ? s.value + flow / 2 : 0;
  return {
    month, monthLabel: monthLabel(month), monthName: monthName(month), date: end,
    value: round2(e.value), flow: round2(flow), gain: round2(gain),
    monthReturn: s && base > 0 ? round2(gain / base * 100) : null,
    invested: round2(e.invested), totalGain: round2(e.value - e.invested),
    totalReturn: e.invested > 0 ? round2((e.value / e.invested - 1) * 100) : null,
  };
}

/** Dies màxims entre el final de mes i l'últim VL d'aquell mes (caps de setmana i festius). */
export const MONTH_END_MAX_GAP_DAYS = 5;

/**
 * Tots els fons que es tenien a final de mes tenen un VL dels últims dies del mes?
 * (La valoració accepta preus de fins a 45 dies; per al correu es vol el tancament.)
 */
export function monthEndPricesReady(holdings: ValuationHolding[], txs: ValuationTx[], navs: NavPoint[], month: string): boolean {
  const end = lastDayOf(month);
  const minDate = new Date(Date.parse(end + 'T00:00:00Z') - MONTH_END_MAX_GAP_DAYS * 86_400_000).toISOString().slice(0, 10);
  return holdings.filter(h => holdingAt(h, txs, end).quantity > 0).every(h => {
    const isin = h.assetIsin.toUpperCase();
    return navs.some(n => n.isin.toUpperCase() === isin && n.date <= end && n.date >= minDate);
  });
}

/** El correu està encès? (per defecte sí; MONTHLY_CLIENT_EMAIL=off l'apaga) */
export function monthlyDigestEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return !/^(off|false|0|no)$/i.test((env.MONTHLY_CLIENT_EMAIL ?? '').trim());
}

/** Dies del mes (hora de Madrid) en què el cron prova d'enviar-lo. */
export const DIGEST_FIRST_DAY = 5;
export const DIGEST_LAST_DAY  = 15;
export function inDigestWindow(madridDay: string): boolean {
  const d = Number(madridDay.slice(8, 10));
  return d >= DIGEST_FIRST_DAY && d <= DIGEST_LAST_DAY;
}

/** Clau única per client i mes (per no enviar-lo dues vegades). */
export const digestKey = (userId: string, month: string) => `${userId}:${month}`;
