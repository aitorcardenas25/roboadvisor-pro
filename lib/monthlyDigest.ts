// lib/monthlyDigest.ts
// Correu automàtic de cada mes al client: com ha anat la seva cartera el mes
// passat (valor, aportacions, guany). Només descriu dades seves: no recomana res.
//
// Quan s'envia: el cron diari dels preus (/api/cron/fund-navs) el prova cada dia
// del 5 al 15 del mes. Per a cada client s'envia un sol cop per mes, quan ja hi
// ha el valor liquidatiu de final de mes de tots els seus fons (els índexs
// d'iShares arriben ~2 dies hàbils tard). Si un dia no es pot, es torna a provar
// l'endemà. Es pot apagar amb MONTHLY_CLIENT_EMAIL=off a Vercel.
import { aggregatePeriods, type ValuationPoint } from './portfolioValuation';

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
 * Retorna null si encara no hi ha el punt de final de mes (falten preus) o si
 * la cartera no existia aquell mes.
 */
export function buildMonthlyDigest(points: ValuationPoint[], month: string): MonthlyDigest | null {
  const end = lastDayOf(month);
  const rows = aggregatePeriods(points, 'month');
  const i = rows.findIndex(r => r.date === end);
  if (i < 0) return null;
  const r = rows[i];
  if (r.value <= 0 && r.invested <= 0) return null;
  // Primer punt de la sèrie: la cartera va començar aquest mes, no hi ha "mes anterior"
  const first = i === 0;
  const flow = first ? r.invested : r.flow;
  const gain = first ? r.value - r.invested : r.gain;
  return {
    month, monthLabel: monthLabel(month), monthName: monthName(month), date: end,
    value: round2(r.value), flow: round2(flow), gain: round2(gain),
    monthReturn: first ? null : r.periodReturn,
    invested: round2(r.invested), totalGain: round2(r.value - r.invested), totalReturn: r.totalReturn,
  };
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
