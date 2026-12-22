// Extracte del banc → moviments → totals per mes. Dades inventades.
import { describe, it, expect } from 'vitest';
import {
  parseAmount, parseDate, parseCsv, detectColumns, rowsToTransactions, classify, cleanDescription,
  mergeTransactions, summarizeMonths, mergeMonths, BankTxSchema, BankUploadSchema, type BankTx,
} from '@/lib/bankStatement';
import { approvedSummary } from '@/lib/bankImports';

// Format tipus «Fecha;Concepto;Importe;Saldo» amb coma decimal (molts bancs espanyols).
const CSV_ES = `Movimientos de la cuenta ES12 3456 7890 1234 5678 9012
Titular: PERSONA INVENTADA

Fecha;Fecha valor;Concepto;Importe;Saldo
01/11/2026;01/11/2026;NOMINA EMPRESA FICTICIA SL;1.850,00;2.350,00
02/11/2026;02/11/2026;RECIBO ALQUILER PISO;-650,00;1.700,00
03/11/2026;03/11/2026;COMPRA TARJ. 5402XXXXXXXX1234 MERCADONA VIC;-54,30;1.645,70
05/11/2026;05/11/2026;ENDESA ENERGIA RECIBO;-62,15;1.583,55
07/11/2026;07/11/2026;GLOVO PEDIDO;-23,90;1.559,65
09/11/2026;09/11/2026;BIZUM ENVIADO A JOAN SOPAR;-15,00;1.544,65
12/11/2026;12/11/2026;REINTEGRO CAJERO;-40,00;1.504,65
14/11/2026;14/11/2026;NETFLIX.COM;-12,99;1.491,66
16/11/2026;16/11/2026;AMAZON EU MARKETPLACE;-39,99;1.451,67
18/11/2026;18/11/2026;DEVOLUCION AMAZON EU;19,99;1.471,66
20/11/2026;20/11/2026;TRASPASO A CUENTA AHORRO;-300,00;1.171,66
22/11/2026;22/11/2026;REPSOL ESTACION SERVICIO;-45,00;1.126,66
25/11/2026;25/11/2026;LIQUIDACION TARJETA CREDITO;-210,00;916,66
28/11/2026;28/11/2026;SUSCRIPCION FONDO INDEXADO;-200,00;716,66
29/11/2026;29/11/2026;TRANSFERENCIA DE MARIA CLASSES;80,00;796,66
30/11/2026;30/11/2026;CINESA DIAGONAL;-9,50;787,16
`;

// Format amb càrrec i abonament en columnes separades i dates ISO, separador coma.
const CSV_DEBIT_CREDIT = `"Data operació","Concepte","Càrrec","Abonament","Saldo"
"2026-12-01","Nòmina desembre","","1850.00","2000.00"
"2026-12-03","Bon Preu Manlleu","48.20","","1951.80"
"2026-12-10","Restaurant La Plaça","35.00","","1916.80"
`;

describe('parseAmount', () => {
  it('entén formats espanyols, anglesos i signes', () => {
    expect(parseAmount('1.234,56')).toBe(1234.56);
    expect(parseAmount('-12,50 €')).toBe(-12.5);
    expect(parseAmount('1,234.56')).toBe(1234.56);
    expect(parseAmount('12,50-')).toBe(-12.5);
    expect(parseAmount('(9,99)')).toBe(-9.99);
    expect(parseAmount('1.850')).toBe(1850);
    expect(parseAmount('−40,00')).toBe(-40);
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('')).toBeNull();
  });
});

describe('parseDate', () => {
  it('dd/mm/aaaa, aaaa-mm-dd, dd-mm-aa i sèrie d\'Excel', () => {
    expect(parseDate('31/12/2026')).toBe('2026-12-31');
    expect(parseDate('2026-12-31')).toBe('2026-12-31');
    expect(parseDate('01-02-26')).toBe('2026-02-01');
    expect(parseDate('46023')).toBe('2026-01-01');
    expect(parseDate('31/02/2026')).toBeNull();
    expect(parseDate('Fecha')).toBeNull();
  });
});

describe('cleanDescription', () => {
  it('treu IBAN i números de targeta o de compte', () => {
    const c = cleanDescription('TRANSF A ES12 3456 7890 1234 5678 9012 TARJ 5402 1234 5678 9012');
    expect(c).not.toMatch(/\d{4} \d{4}/);
    expect(c).not.toMatch(/ES12/);
    expect(cleanDescription('COMPRA 5402XXXXXXXX1234 MERCADONA')).toContain('MERCADONA');
  });
});

describe('detectColumns', () => {
  it('troba la capçalera encara que hi hagi files de títol a dalt, i ignora el saldo', () => {
    const m = detectColumns(parseCsv(CSV_ES))!;
    expect(m.headerRow).toBe(2);           // la fila buida no compta
    expect(m.date).toBe(0);
    expect(m.description).toEqual([2]);
    expect(m.amount).toBe(3);
  });
  it('càrrec i abonament separats', () => {
    const m = detectColumns(parseCsv(CSV_DEBIT_CREDIT))!;
    expect(m.debit).toBe(2);
    expect(m.credit).toBe(3);
  });
  it('null si no hi ha columnes reconeixibles', () => {
    expect(detectColumns([['a', 'b'], ['1', '2']])).toBeNull();
  });
});

describe('classify', () => {
  it('categories habituals', () => {
    expect(classify('MERCADONA VIC', -50)).toMatchObject({ kind: 'despesa', category: 'supermercat' });
    expect(classify('GLOVO PEDIDO', -20)).toMatchObject({ kind: 'despesa', category: 'restaurants' });
    expect(classify('NOMINA EMPRESA', 1800)).toMatchObject({ kind: 'ingres', category: 'sou' });
    expect(classify('BIZUM ENVIADO', -10)).toMatchObject({ kind: 'despesa', category: 'bizum', review: true });
    expect(classify('REINTEGRO CAJERO', -40)).toMatchObject({ kind: 'despesa', category: 'efectiu', review: true });
    expect(classify('COSA ESTRANYA SL', -12)).toMatchObject({ kind: 'despesa', category: 'altres', review: true });
  });
  it('no compten: rebut de la targeta, traspassos propis i aportacions a fons', () => {
    expect(classify('LIQUIDACION TARJETA CREDITO', -210)).toMatchObject({ kind: 'excloure', category: 'targeta' });
    expect(classify('TRASPASO A CUENTA AHORRO', -300)).toMatchObject({ kind: 'excloure', category: 'traspas' });
    expect(classify('SUSCRIPCION FONDO INDEXADO', -200)).toMatchObject({ kind: 'excloure', category: 'inversio' });
  });
  it('una compra amb targeta NO és el rebut de la targeta', () => {
    expect(classify('COMPRA TARJETA CREDITO MERCADONA', -30)).toMatchObject({ kind: 'despesa', category: 'supermercat' });
  });
  it('una devolució resta de la categoria del comerç', () => {
    expect(classify('DEVOLUCION AMAZON EU', 19.99)).toMatchObject({ kind: 'despesa', category: 'compres' });
  });
});

describe('rowsToTransactions + summarizeMonths', () => {
  const { transactions, error } = rowsToTransactions(parseCsv(CSV_ES));
  const [nov] = summarizeMonths(transactions);

  it('llegeix tots els moviments', () => {
    expect(error).toBeUndefined();
    expect(transactions).toHaveLength(16);
  });

  it('ingressos per origen', () => {
    expect(nov.income).toEqual({ sou: 1850, transferencies: 80 });
  });

  it('despesa per categoria, amb la devolució restada', () => {
    expect(nov.spending.habitatge).toBe(650);
    expect(nov.spending.supermercat).toBe(54.3);
    expect(nov.spending.compres).toBe(20);          // 39,99 - 19,99
    expect(nov.spending.efectiu).toBe(40);
    expect(nov.spending.bizum).toBe(15);
  });

  it('no compta dues vegades el rebut de la targeta, el traspàs ni el fons', () => {
    expect(nov.excluded).toBe(710);                  // 300 + 210 + 200
    const total = Object.values(nov.spending).reduce((s, v) => s + (v ?? 0), 0);
    expect(Math.round(total * 100) / 100).toBe(932.84);
  });

  it('el mes és complet (de l\'1 al 30)', () => {
    expect(nov.partial).toBe(false);
  });

  it('càrrec/abonament: el càrrec és negatiu', () => {
    const r = rowsToTransactions(parseCsv(CSV_DEBIT_CREDIT));
    expect(r.transactions.map(t => t.amount)).toEqual([1850, -48.2, -35]);
    const [dec] = summarizeMonths(r.transactions);
    expect(dec.partial).toBe(true);                  // acaba el dia 10
  });

  it('error clar si el fitxer no té les columnes', () => {
    expect(rowsToTransactions([['hola'], ['adeu']]).error).toMatch(/columnes/);
  });
});

describe('mergeTransactions', () => {
  const tx = (o: Partial<BankTx>): BankTx => ({ id: Math.random().toString(36).slice(2), date: '2026-11-10', description: 'X', amount: -10, kind: 'despesa', category: 'altres', ...o });

  it('el mateix moviment en dos fitxers solapats només compta una vegada', () => {
    const a = [tx({ description: 'MERCADONA', amount: -54.3, category: 'supermercat' })];
    const b = [tx({ description: 'MERCADONA', amount: -54.3, category: 'supermercat' })];
    const m = mergeTransactions([a, b]);
    expect(m.filter(t => t.kind !== 'excloure')).toHaveLength(1);
    expect(m.find(t => t.kind === 'excloure')?.category).toBe('duplicat');
  });

  it('dos moviments iguals dins del MATEIX fitxer (dos cafès) compten tots dos', () => {
    const a = [tx({ description: 'CAFE', amount: -1.5 }), tx({ description: 'CAFE', amount: -1.5 })];
    expect(mergeTransactions([a]).filter(t => t.kind !== 'excloure')).toHaveLength(2);
  });

  it('traspàs entre comptes propis (-X en un, +X en l\'altre) no compta', () => {
    const a = [tx({ description: 'TRANSFERENCIA A ESTALVI', amount: -500, date: '2026-11-05' })];
    const b = [tx({ description: 'TRANSFERENCIA RECIBIDA', amount: 500, date: '2026-11-06', kind: 'ingres', category: 'transferencies' })];
    const m = mergeTransactions([a, b]);
    expect(m.every(t => t.kind === 'excloure' && t.category === 'traspas')).toBe(true);
    expect(m.every(t => t.review)).toBe(true);           // l'Aitor ho confirma
  });

  it('una compra i un Bizum rebut del mateix import NO es tracten com a traspàs', () => {
    const a = [tx({ description: 'MERCADONA', amount: -50, category: 'supermercat', date: '2026-11-05' }),
               tx({ description: 'BIZUM RECIBIDO', amount: 50, kind: 'ingres', category: 'bizum', date: '2026-11-06' })];
    const b = [tx({ description: 'BIZUM ENVIADO', amount: -50, category: 'bizum', date: '2026-11-06' })];
    const m = mergeTransactions([a, b]);
    expect(m.filter(t => t.kind === 'excloure')).toHaveLength(0);
  });

  it('dues transferències del MATEIX fitxer no es tracten com a traspàs propi', () => {
    const a = [tx({ description: 'TRANSFERENCIA A JOAN', amount: -80, date: '2026-11-05' }),
               tx({ description: 'TRANSFERENCIA DE MARIA', amount: 80, kind: 'ingres', category: 'transferencies', date: '2026-11-06' })];
    const m = mergeTransactions([a, [tx({ description: 'ALTRE', amount: -1 })]]);
    expect(m.filter(t => t.kind === 'excloure')).toHaveLength(0);
  });
});

describe('mergeMonths i approvedSummary', () => {
  it('un mes que torna a sortir se substitueix; màxim 24 mesos', () => {
    const m = (month: string, v: number) => ({ month, income: {}, spending: { oci: v }, excluded: 0, txCount: 1, partial: false });
    const merged = mergeMonths([m('2026-10', 1), m('2026-11', 2)], [m('2026-11', 5), m('2026-12', 3)]);
    expect(merged.map(x => [x.month, x.spending.oci])).toEqual([['2026-10', 1], ['2026-11', 5], ['2026-12', 3]]);
    const many = Array.from({ length: 30 }, (_, i) => m(`20${24 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`, i));
    expect(mergeMonths([], many)).toHaveLength(24);
  });

  it('en aprovar només es guarden totals: cap concepte ni import individual', () => {
    const { transactions } = rowsToTransactions(parseCsv(CSV_ES));
    const s = approvedSummary(undefined, transactions, new Date('2026-12-22T10:00:00Z'));
    const json = JSON.stringify(s);
    expect(json).not.toMatch(/MERCADONA|NOMINA|GLOVO|description/);
    expect(s.months).toHaveLength(1);
    expect(s.approvedAt).toBe('2026-12-22T10:00:00.000Z');
  });
});

describe('validació de l\'API', () => {
  const ok: BankTx = { id: 'tx1', date: '2026-11-03', description: 'MERCADONA 5402123412341234', amount: -54.3, kind: 'despesa', category: 'supermercat' };
  it('neteja números de targeta també al servidor', () => {
    const r = BankTxSchema.parse(ok);
    expect(r.description).not.toMatch(/5402123412341234/);
  });
  it('rebutja categories que no corresponen al tipus', () => {
    expect(BankTxSchema.safeParse({ ...ok, kind: 'ingres', category: 'supermercat' }).success).toBe(false);
    expect(BankTxSchema.safeParse({ ...ok, category: 'inventada' }).success).toBe(false);
    expect(BankTxSchema.safeParse({ ...ok, amount: 0 }).success).toBe(false);
  });
  it('sense consentiment no es pot pujar', () => {
    expect(BankUploadSchema.safeParse({ transactions: [ok] }).success).toBe(false);
    expect(BankUploadSchema.safeParse({ transactions: [ok], consent: false }).success).toBe(false);
    expect(BankUploadSchema.safeParse({ transactions: [ok], consent: true }).success).toBe(true);
  });
});
