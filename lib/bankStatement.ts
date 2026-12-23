// lib/bankStatement.ts
// Extracte del banc (CSV o Excel que el client descarrega del seu banc) →
// moviments classificats per categoria → totals per mes.
//
// Flux (decidit amb l'Aitor, 2026-12-22): el client, o l'Aitor amb el fitxer
// que li ha enviat el client, el puja a l'app. El fitxer es llegeix al
// navegador; al servidor només arriben data, concepte (sense números de compte
// ni de targeta), import i categoria. L'Aitor revisa les categories i ho
// aprova; aleshores es desen només els totals per mes i categoria i els
// moviments s'esborren. El saldo del compte no es llegeix mai.
//
// Per no comptar res dues vegades:
//  - el rebut mensual de la targeta de crèdit (les compres ja surten una a una),
//  - els traspassos entre comptes propis (un +X i un -X el mateix dia o gairebé),
//  - les aportacions a fons o plans (és estalvi, no despesa),
//  - el mateix moviment repetit en dos fitxers que se solapen,
// no compten com a despesa ni com a ingrés.
// Lògica pura: tant el navegador com el servidor la fan servir.
import { z } from 'zod';
import { SPENDING_KEYS, INCOME_KEYS, monthLabel, type SpendingCategory, type IncomeSource, type BankMonth } from './spending';

export type TxKind = 'despesa' | 'ingres' | 'excloure';

export interface BankTx {
  id:          string;
  date:        string;         // AAAA-MM-DD
  description: string;
  /** Negatiu = surt diners; positiu = entren */
  amount:      number;
  kind:        TxKind;
  /** Categoria de despesa (kind despesa), origen de l'ingrés (kind ingres) o motiu (kind excloure) */
  category:    string;
  /** Moviment que convé mirar (Bizum, efectiu, sense categoria clara) */
  review?:     boolean;
}

export const EXCLUDE_REASONS = {
  traspas:  'Traspàs entre comptes propis',
  targeta:  'Rebut de la targeta de crèdit',
  inversio: 'Aportació a estalvi o inversió',
  duplicat: 'Repetit en un altre fitxer',
  altre:    'No és despesa ni ingrés',
} as const;
export type ExcludeReason = keyof typeof EXCLUDE_REASONS;

export const MAX_TX = 2000;
export const MAX_MONTHS = 24;

// ── Lectura de números i dates ──────────────────────────────────────────────

/** «1.234,56», «-12,50 €», «1,234.56», «12,50-», «(12,50)» → número. null si no ho és. */
export function parseAmount(raw: string | number | undefined | null): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (raw == null) return null;
  let s = String(raw).trim().replace(/[€$£\s\u00a0]|EUR/gi, '').replace(/[−–]/g, '-');
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.endsWith('-')) { neg = true; s = s.slice(0, -1); }
  if (s.startsWith('+')) s = s.slice(1);
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1); }
  if (!/^[\d.,]+$/.test(s)) return null;
  const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    const dec = lastDot > lastComma ? '.' : ',';
    s = s.split(dec === '.' ? ',' : '.').join('').replace(dec, '.');
  } else if (lastComma >= 0) {
    s = /^\d{1,3}(,\d{3})+$/.test(s) && s.split(',').length > 2 ? s.replace(/,/g, '') : s.replace(/,/g, '.');
  } else if (lastDot >= 0 && /^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return Math.round((neg ? -n : n) * 100) / 100;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** «31/12/2026», «31-12-26», «2026-12-31», número de sèrie d'Excel → AAAA-MM-DD. */
export function parseDate(raw: string | number | undefined | null): string | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  let y: number, m: number, d: number;
  let r = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (r) { y = +r[1]; m = +r[2]; d = +r[3]; }
  else if ((r = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/))) {
    d = +r[1]; m = +r[2]; y = +r[3]; if (y < 100) y += 2000;
  } else if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Math.floor(Number(s));
    if (serial < 30000 || serial > 80000) return null;
    const dt = new Date(Date.UTC(1899, 11, 30) + serial * 86_400_000);
    y = dt.getUTCFullYear(); m = dt.getUTCMonth() + 1; d = dt.getUTCDate();
  } else return null;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Normalitza per buscar paraules: majúscules i sense accents. */
export function norm(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
}

/**
 * Treu del concepte el que no cal guardar: IBAN, números de targeta o de
 * compte (8 xifres o més seguides) i espais sobrers. Màxim 120 caràcters.
 */
export function cleanDescription(s: string): string {
  return s
    .replace(/\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}\b/gi, '•••')   // IBAN
    .replace(/(?:\d[ -]?){8,}/g, '••• ')                              // targetes, comptes, referències llargues
    .replace(/\s+/g, ' ').trim().slice(0, 120);
}

// ── CSV ──────────────────────────────────────────────────────────────────────

/** Files d'un CSV (separador ; , o tabulador, amb cometes). */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, '');
  const sample = t.split(/\r?\n/).slice(0, 30).join('\n');
  const count = (c: string) => (sample.match(new RegExp(c === '\t' ? '\\t' : `\\${c}`, 'g')) ?? []).length;
  const sep = [';', '\t', ','].reduce((best, c) => (count(c) > count(best) ? c : best), ';');
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"' && cell === '') q = true;
    else if (ch === sep) { row.push(cell.trim()); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      row.push(cell.trim()); cell = '';
      if (row.some(c => c !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some(c => c !== '')) rows.push(row);
  return rows;
}

// ── Columnes ─────────────────────────────────────────────────────────────────

export interface ColumnMap {
  headerRow:    number;
  date:         number;
  description:  number[];
  amount?:      number;
  debit?:       number;
  credit?:      number;
}

const H = {
  date:   /^(F(ECHA)?\.? ?(DE )?(OPERACION|OPER\.?|MOVIMIENTO)|DATA (D'?)?OPERACIO|FECHA|DATA|DATE|BOOKING DATE|TRANSACTION DATE)$/,
  dateValue: /VALOR|VALUE/,
  desc:   /(CONCEPTO|CONCEPTE|DESCRIPCION|DESCRIPCIO|DESCRIPTION|MOVIMIENTO|MOVIMENT|DETALLE|DETALL|MAS DATOS|MES DADES|BENEFICIARIO|COMERCIO|OBSERVACIONES|REFERENCIA|PAYEE|MERCHANT)/,
  amount: /^(IMPORTE|IMPORT|AMOUNT|CANTIDAD|QUANTITAT|IMPORTE \(?EUR\)?|IMPORT \(?EUR\)?|IMPORTE EUR)$/,
  debit:  /^(CARGO|CARGOS|DEBE|CARREC|CARRECS|GASTOS?|DEBITO|DEBIT|SALIDAS?)$/,
  credit: /^(ABONO|ABONOS|HABER|ABONAMENT|ABONAMENTS|INGRESOS?|CREDITO|CREDIT|ENTRADAS?)$/,
  balance: /SALDO|BALANCE/,
};

/** Busca la fila de capçalera i quines columnes són data, concepte i import. */
export function detectColumns(rows: string[][]): ColumnMap | null {
  for (let r = 0; r < Math.min(rows.length, 40); r++) {
    const cells = rows[r].map(c => norm(c ?? '').replace(/[:*]/g, '').trim());
    let date = -1, dateValue = -1, amount = -1, debit = -1, credit = -1;
    const desc: number[] = [];
    cells.forEach((c, i) => {
      if (!c || H.balance.test(c)) return;
      if (H.date.test(c)) { if (date < 0) date = i; }
      else if (/^(F\.?|FECHA|DATA) ?(DE )?VALOR$|VALUE DATE/.test(c)) dateValue = i;
      else if (H.amount.test(c)) amount = i;
      else if (H.debit.test(c)) debit = i;
      else if (H.credit.test(c)) credit = i;
      else if (H.desc.test(c)) desc.push(i);
    });
    if (date < 0) date = dateValue;
    if (date >= 0 && desc.length && (amount >= 0 || debit >= 0 || credit >= 0)) {
      return { headerRow: r, date, description: desc.slice(0, 2),
        amount: amount >= 0 ? amount : undefined, debit: debit >= 0 ? debit : undefined, credit: credit >= 0 ? credit : undefined };
    }
  }
  return null;
}

// ── Classificació ────────────────────────────────────────────────────────────

type Rule = [RegExp, string];

const EXCLUDE_RULES: [RegExp, ExcludeReason][] = [
  [/LIQUIDACION.*TARJ|LIQ\.? ?TARJ|RECIBO.*TARJETA|LIQUIDACIO TARGETA|REBUT TARGETA|PAGO (DE )?TARJETA (DE )?CREDITO|CARGO TARJETA CREDITO|AMORTIZACION TARJETA|TARJETA (DE )?CREDITO.*(LIQUID|RECIBO|MENSUAL)/, 'targeta'],
  [/TRASPAS|TRASPASO|ENTRE CUENTAS|ENTRE COMPTES|CUENTA PROPIA|COMPTE PROPI|MISMO TITULAR|MATEIX TITULAR|TRANSFERENCIA INTERNA|AHORRO AUTOMATICO|HUCHA|GUARDIOLA/, 'traspas'],
  [/SUSCRIPCION FONDO|SUSCRIPCION DE FONDO|FONDO DE INVERSION|FONS D'INVERSIO|APORTACION PLAN|PLAN DE PENSIONES|PLA DE PENSIONS|COMPRA (DE )?VALORES|TRADE REPUBLIC|MYINVESTOR|INDEXA|DEGIRO|INTERACTIVE BROKERS|FINIZENS|INBESTME/, 'inversio'],
];

const SPENDING_RULES: Rule[] = [
  [/PRESTAMO|PRESTEC|HIPOTECA.*CUOTA|CUOTA.*PRESTAMO|FINANCIACION|CETELEM|COFIDIS|SANTANDER CONSUMER|FINANCIERA/, 'deutes'],
  [/ALQUILER|LLOGUER|HIPOTECA|COMUNIDAD (DE )?PROPIETARIOS|COMUNITAT DE VEINS|IBI\b/, 'habitatge'],
  [/ENDESA|IBERDROLA|NATURGY|HOLALUZ|REPSOL LUZ|TOTALENERGIES|OCTOPUS|SOM ENERGIA|AIGUES|AGUAS|SOREA|CANAL DE ISABEL|MOVISTAR|TELEFONICA|VODAFONE|ORANGE|DIGI\b|LOWI|SIMYO|JAZZTEL|MASMOVIL|YOIGO|PEPEPHONE|O2\b|FINETWORK|PARLEM|BUTANO/, 'subministraments'],
  [/MERCADONA|CONDIS|BON ?PREU|ESCLAT|CAPRABO|LIDL|ALDI|CARREFOUR|SUPERMERCADOS DIA|DIA RETAIL|\bDIA %|SUPERMERCADO|SUPERMERCAT|CONSUM\b|EROSKI|ALCAMPO|AHORRAMAS|SPAR\b|SUPERCOR|PLUSFRESC|AREA DE GUISSONA|GUISSONA|FRUITERIA|FRUTERIA|CARNISSERIA|CARNICERIA|FORN |PANADERIA|PEIXATERIA|MERCAT/, 'supermercat'],
  [/REPSOL|CEPSA|GALP|\bBP\b|PETRONOR|SHELL|PLENOIL|BALLENOIL|PETROCAT|GASOLINERA|ESTACION DE SERVICIO|RENFE|FGC|TMB|SAGALES|MOVENTIS|UBER|CABIFY|BOLT|BLABLACAR|PARKING|APARCAMENT|AUTOPISTA|PEATGE|PEAJE|VIA-T|ITV|TALLER|NEUMATICOS|T-MOBILITAT|METRO/, 'transport'],
  [/SEGURO|ASSEGURANCA|MAPFRE|MUTUA|ALLIANZ|AXA\b|GENERALI|LINEA DIRECTA|ZURICH|SANITAS|ASISA|ADESLAS|DKV|OCASO|SANTALUCIA|CASER/, 'assegurances'],
  [/NETFLIX|SPOTIFY|HBO|MAX\.COM|DISNEY|PRIME VIDEO|AMAZON PRIME|APPLE\.COM|ICLOUD|GOOGLE (STORAGE|ONE|PLAY)|YOUTUBE|DAZN|FILMIN|MOVISTAR PLUS|CHATGPT|OPENAI|PATREON|GIMNAS|GYM|FITNESS|BASIC ?FIT|DIR\b|ALTAFIT|VIVAGYM|MCFIT|ANYTIME/, 'subscripcions'],
  [/UNIVERSITAT|UNIVERSIDAD|UVIC|ACADEMIA|ESCOLA|ESCUELA|MATRICULA|LLIBRERIA|LIBRERIA|UDEMY|COURSERA/, 'educacio'],
  [/RESTAUR|\bBAR\b|CAFE|CAFETERIA|GLOVO|JUST ?EAT|UBER ?EATS|DELIVEROO|TELEPIZZA|DOMINO|BURGER|MCDONALD|KFC|FOSTER|TAPAS|PIZZ|KEBAB|SUSHI|BRASERIA|CERVECERIA|VIPS|GOIKO|STARBUCKS|TAGLIATELLA|100 MONTADITOS|FRANKFURT/, 'restaurants'],
  [/CINE|CINESA|YELMO|OCINE|TEATR|TICKETMASTER|ENTRADAS|ATRAPALO|FNAC|CONCERT|FESTIVAL|MUSEU|MUSEO|BOWLING|DISCOTECA|STEAM|PLAYSTATION|NINTENDO|XBOX|LOTERIA|APUESTAS|BET365|CODERE/, 'oci'],
  [/RYANAIR|VUELING|IBERIA|EASYJET|BOOKING|AIRBNB|HOTEL|HOSTAL|EXPEDIA|EDREAMS|TRIVAGO|AEROPUERTO|AEROPORT/, 'viatges'],
  [/FARMACIA|DENTAL|DENTIST|CLINICA|OPTICA|FISIOTERAP|HOSPITAL|METGE|MEDICO|PSICOLOG/, 'salut'],
  [/AMAZON|AMZN|ZARA|BERSHKA|PULL ?&? ?BEAR|STRADIVARIUS|MANGO|PRIMARK|H ?& ?M|DECATHLON|MEDIA ?MARKT|PC ?COMPONENTES|EL CORTE INGLES|IKEA|LEROY MERLIN|ALIEXPRESS|SHEIN|ZALANDO|APPLE STORE|CORTEFIEL|SPRINGFIELD|NIKE|ADIDAS|FOOT ?LOCKER|SPRINTER|DRUNI|PRIMOR|SEPHORA|ACTION\b|TEMU|WALLAPOP|VINTED/, 'compres'],
  [/CAJERO|REINTEGRO|RETIRADA (DE )?EFECTIVO|DISPOSICION EFECTIVO|CAIXER|ATM\b/, 'efectiu'],
  [/BIZUM/, 'bizum'],
];

const INCOME_RULES: [RegExp, IncomeSource][] = [
  [/NOMINA|SALARIO|SUELDO|PAYROLL|HABERES|SALARI\b|PAGA EXTRA/, 'sou'],
  [/BIZUM/, 'bizum'],
  [/TRANSFERENCIA|TRANSF\.?|TRANSFER/, 'transferencies'],
];

const REFUND = /DEVOLUCION|DEVOLUCIO|REEMBOLSO|ABONO COMPRA|ANULACION|REFUND/;

/** Categoria de despesa pel concepte, o null si no se sap. */
export function spendingCategoryFor(description: string): SpendingCategory | null {
  const d = norm(description);
  for (const [re, cat] of SPENDING_RULES) if (re.test(d)) return cat as SpendingCategory;
  return null;
}

/** Classifica un moviment pel concepte i el signe. */
export function classify(description: string, amount: number): Pick<BankTx, 'kind' | 'category' | 'review'> {
  const d = norm(description);
  for (const [re, reason] of EXCLUDE_RULES) if (re.test(d)) return { kind: 'excloure', category: reason };
  if (amount < 0) {
    const cat = spendingCategoryFor(description);
    if (!cat) return { kind: 'despesa', category: 'altres', review: true };
    return { kind: 'despesa', category: cat, review: cat === 'efectiu' || cat === 'bizum' ? true : undefined };
  }
  // Entra diners: una devolució resta de la despesa de la seva categoria.
  if (REFUND.test(d)) return { kind: 'despesa', category: spendingCategoryFor(description) ?? 'compres' };
  for (const [re, src] of INCOME_RULES) if (re.test(d)) return { kind: 'ingres', category: src, review: src === 'bizum' ? true : undefined };
  const merchant = spendingCategoryFor(description);
  if (merchant && merchant !== 'bizum' && merchant !== 'efectiu') return { kind: 'despesa', category: merchant };
  return { kind: 'ingres', category: 'altres', review: true };
}

// ── Files → moviments ────────────────────────────────────────────────────────

export interface ParseResult {
  transactions: BankTx[];
  /** Files que semblaven moviments però no s'han pogut llegir */
  skipped:      number;
  error?:       string;
}

let _seq = 0;
const newId = () => `tx${Date.now().toString(36)}${(_seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** Converteix les files d'un full (CSV o Excel) en moviments classificats. */
export function rowsToTransactions(rows: string[][]): ParseResult {
  const map = detectColumns(rows);
  if (!map) {
    return { transactions: [], skipped: 0, error: 'No trobem les columnes de data, concepte i import. Descarrega l\'extracte en CSV o Excel des del web del banc, sense canviar-lo.' };
  }
  const out: BankTx[] = [];
  let skipped = 0;
  for (const row of rows.slice(map.headerRow + 1)) {
    if (!row.some(c => c && c.trim())) continue;
    const date = parseDate(row[map.date]);
    const description = cleanDescription(map.description.map(i => row[i] ?? '').filter(Boolean).join(' · '));
    let amount: number | null = null;
    if (map.amount !== undefined) amount = parseAmount(row[map.amount]);
    else {
      const debit = map.debit !== undefined ? parseAmount(row[map.debit]) : null;
      const credit = map.credit !== undefined ? parseAmount(row[map.credit]) : null;
      if (debit) amount = -Math.abs(debit);
      else if (credit) amount = Math.abs(credit);
    }
    if (!date || amount === null || amount === 0) {
      if (date || amount) skipped++;
      continue;
    }
    out.push({ id: newId(), date, description: description || 'Sense concepte', amount, ...classify(description, amount) });
    if (out.length > MAX_TX) return { transactions: [], skipped, error: `L'extracte té més de ${MAX_TX} moviments. Puja'n un de menys mesos.` };
  }
  if (!out.length) return { transactions: [], skipped, error: 'No hi ha cap moviment amb data i import al fitxer.' };
  return { transactions: out, skipped };
}

/**
 * Ajunta moviments de diversos fitxers i evita comptar-los dues vegades:
 *  - el mateix moviment (data, import i concepte) que surt a dos fitxers;
 *  - un traspàs entre comptes propis que surt com a -X en un compte i +X en
 *    l'altre (dins de 3 dies, i almenys un dels dos diu «transferència»).
 */
export function mergeTransactions(lists: BankTx[][]): BankTx[] {
  const seen = new Set<string>();
  const all: BankTx[] = [];
  const origin = new Map<string, number>();       // id → fitxer d'on ve
  lists.forEach((list, file) => {
    const inThisFile = new Set<string>();
    for (const t of list) {
      const key = `${t.date}|${t.amount}|${norm(t.description)}`;
      if (seen.has(key) && !inThisFile.has(key)) { all.push({ ...t, kind: 'excloure', category: 'duplicat', review: undefined }); continue; }
      seen.add(key); inThisFile.add(key);
      const copy = { ...t };
      origin.set(copy.id, file);
      all.push(copy);
    }
  });
  if (lists.length > 1) {
    // Només es fa parella si: fitxers diferents (comptes diferents), mateix import
    // amb signe contrari, ≤ 3 dies, i TOTS DOS conceptes diuen transferència o
    // traspàs (un Bizum o una compra amb el mateix import no és un traspàs propi).
    // Es deixen marcats «per revisar» perquè l'Aitor ho confirmi.
    const isTransfer = (t: BankTx) => /TRANSF|TRASP/.test(norm(t.description));
    const used = new Set<string>();
    for (const out of all) {
      if (out.amount >= 0 || out.kind === 'excloure' || used.has(out.id) || !isTransfer(out)) continue;
      const day = Date.parse(out.date);
      const pair = all.find(t => !used.has(t.id) && t.id !== out.id && t.kind !== 'excloure' && t.amount === -out.amount
        && origin.get(t.id) !== origin.get(out.id) && isTransfer(t)
        && Math.abs(Date.parse(t.date) - day) <= 3 * 86_400_000);
      if (pair) {
        for (const t of [out, pair]) { t.kind = 'excloure'; t.category = 'traspas'; t.review = true; used.add(t.id); }
      }
    }
  }
  return all.sort((a, b) => a.date.localeCompare(b.date));
}

// ── Totals per mes ───────────────────────────────────────────────────────────

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Totals per mes i categoria. Una despesa positiva (devolució) resta de la
 * seva categoria. Un mes és «parcial» si l'extracte comença després del dia 3
 * o acaba abans dels 3 últims dies del mes.
 */
export function summarizeMonths(txs: BankTx[]): BankMonth[] {
  if (!txs.length) return [];
  const dates = txs.map(t => t.date).sort();
  const first = dates[0], last = dates[dates.length - 1];
  const byMonth = new Map<string, BankMonth>();
  for (const t of txs) {
    const month = t.date.slice(0, 7);
    let m = byMonth.get(month);
    if (!m) { m = { month, income: {}, spending: {}, excluded: 0, txCount: 0, partial: false }; byMonth.set(month, m); }
    m.txCount++;
    if (t.kind === 'excloure') m.excluded = r2(m.excluded + Math.abs(t.amount));
    else if (t.kind === 'ingres') {
      const k = t.category as IncomeSource;
      m.income[k] = r2((m.income[k] ?? 0) + t.amount);
    } else {
      const k = t.category as SpendingCategory;
      m.spending[k] = r2((m.spending[k] ?? 0) - t.amount);
    }
  }
  for (const m of byMonth.values()) {
    const [y, mo] = m.month.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const startsLate = first.startsWith(m.month) && Number(first.slice(8, 10)) > 3;
    const endsEarly = last.startsWith(m.month) && Number(last.slice(8, 10)) < lastDay - 3;
    m.partial = startsLate || endsEarly;
    for (const [k, v] of Object.entries(m.spending)) if (Math.abs(v ?? 0) < 0.005) delete m.spending[k as SpendingCategory];
  }
  return [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/** Afegeix mesos nous als ja aprovats: un mes que torna a sortir se substitueix. Màxim 24 mesos. */
export function mergeMonths(existing: BankMonth[] | undefined, incoming: BankMonth[]): BankMonth[] {
  const map = new Map((existing ?? []).map(m => [m.month, m]));
  for (const m of incoming) map.set(m.month, m);
  return [...map.values()].sort((a, b) => a.month.localeCompare(b.month)).slice(-MAX_MONTHS);
}

/** «Novembre 2026» o «Octubre 2026 – Desembre 2026». */
export function periodOf(txs: { date: string }[]): string {
  if (!txs.length) return '';
  const ds = txs.map(t => t.date).sort();
  const a = monthLabel(ds[0].slice(0, 7)), b = monthLabel(ds[ds.length - 1].slice(0, 7));
  return a === b ? a : `${a} – ${b}`;
}

// ── Validació (API) ──────────────────────────────────────────────────────────

const CATEGORY_VALUES = new Set<string>([...SPENDING_KEYS, ...INCOME_KEYS, ...Object.keys(EXCLUDE_REASONS)]);

export const BankTxSchema = z.object({
  id:          z.string().min(1).max(40),
  date:        z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().max(200).transform(cleanDescription),
  amount:      z.number().finite().refine(n => n !== 0 && Math.abs(n) <= 1_000_000, 'Import no vàlid'),
  kind:        z.enum(['despesa', 'ingres', 'excloure']),
  category:    z.string().refine(c => CATEGORY_VALUES.has(c), 'Categoria desconeguda'),
  review:      z.boolean().optional(),
}).strict().superRefine((t, ctx) => {
  const ok = t.kind === 'despesa' ? (SPENDING_KEYS as string[]).includes(t.category)
    : t.kind === 'ingres' ? (INCOME_KEYS as string[]).includes(t.category)
    : t.category in EXCLUDE_REASONS;
  if (!ok) ctx.addIssue({ code: 'custom', message: 'La categoria no correspon al tipus de moviment' });
});

export const BankUploadSchema = z.object({
  transactions: z.array(BankTxSchema).min(1, 'No hi ha moviments').max(MAX_TX, `Màxim ${MAX_TX} moviments`),
  fileCount:    z.number().int().min(1).max(10).optional(),
  /** El client accepta que l'Aitor vegi els moviments per revisar-los */
  consent:      z.literal(true, { message: 'Cal acceptar com es tractaran els moviments' }),
}).strict();

export const BankReviewSchema = z.object({
  transactions: z.array(BankTxSchema).min(1).max(MAX_TX),
}).strict();
