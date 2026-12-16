// lib/fundOneOffFees.ts — comissions puntuals oficials per fons:
//   · subscripció (quan compres)  → «Costes de entrada» del KID
//   · reemborsament (quan vens)   → «Costes de salida» del KID
// No són el TER: el TER es descompta cada dia del valor liquidatiu i no surt a
// l'extracte; aquestes es cobren una sola vegada, en el moment de l'operació.
//
// Dues menes de xifra:
//   · 'fixa'   → la cobra el fons sempre que es compleix la condició (p. ex. 4 %
//                si vens participacions amb menys d'1 any). Es pot estimar en €.
//   · 'maxima' → el KID diu «fins a X %»: és el màxim que pot cobrar qui et ven
//                el fons (banc o plataforma). Molts no la cobren. No s'estima en €:
//                el que es compta és la comissió registrada a l'operació.
// Cada xifra té la font i la data de consulta. Si un fons no hi és, surt
// «Pendent»: no s'inventa cap xifra (consultat 16/12/2026).

export type FeeKind = 'fixa' | 'maxima';

export interface OneOffFee {
  pct:   number;          // % sobre l'import de l'operació (0 = no en té)
  kind:  FeeKind;
  /** Només s'aplica a participacions amb menys d'aquests dies (reemborsament). */
  withinDays?: number;
  /** Excepcions oficials (p. ex. traspassos a fons de la mateixa gestora). */
  exception?: string;
}

export interface OneOffFees {
  entry:  OneOffFee;
  exit:   OneOffFee;
  source: string;
}

const NONE: OneOffFee = { pct: 0, kind: 'fixa' };
const fees = (entry: OneOffFee, exit: OneOffFee, source: string): OneOffFees => ({ entry, exit, source });
const zero = (source: string) => fees(NONE, NONE, source);

const VANGUARD = (date: string) =>
  zero(`Vanguard, KID oficial (${date}) consultat 16/12/2026: «The Fund does not charge an entry fee / exit fee»`);
const ISHARES = (date: string) =>
  zero(`iShares (BlackRock), KID oficial (${date}) consultat 16/12/2026: «We do not charge an entry fee / exit fee» (en borsa, el bròquer cobra la seva comissió a part)`);

const COBAS_EXIT: OneOffFee = {
  pct: 4, kind: 'fixa', withinDays: 365,
  exception: 'No s\'aplica als traspassos dins del fons o a fons de renda variable o mixta de Cobas AM',
};
const cobas = (fund: string) => fees(NONE, COBAS_EXIT,
  `Cobas AM, KID oficial de ${fund} (31/12/2025) consultat 16/12/2026: sense comissió d'entrada; 4 % de sortida per participacions amb menys d'1 any`);

const AZVALOR_EXIT: OneOffFee = {
  pct: 3, kind: 'fixa', withinDays: 365,
  exception: 'No s\'aplica als traspassos a altres fons d\'Azvalor (excepte a Azvalor Capital)',
};
const azvalor = (fund: string, date: string) => fees(NONE, AZVALOR_EXIT,
  `Azvalor, KID oficial de ${fund} (${date}) consultat 16/12/2026: sense comissió d'entrada; 3 % de sortida per participacions amb menys d'1 any`);

const CAIXABANK_EXIT: OneOffFee = {
  pct: 4, kind: 'fixa', withinDays: 30,
  exception: '0 % en traspassos a altres fons de CaixaBank AM',
};

const DWS_MAX = (pct: number, date: string) => fees({ pct, kind: 'maxima' }, NONE,
  `DWS, KID oficial (exacte a ${date}) consultat 16/12/2026: entrada fins a ${pct.toLocaleString('ca-ES')} % (màxim; pot ser menys), sense comissió de sortida`);

export const ONE_OFF_FEES: Record<string, OneOffFees> = {
  // ── Vanguard (fons indexats irlandesos i ETF) ──
  IE00B03HD191: VANGUARD('29/09/2026'),
  IE00B03HCZ61: VANGUARD('29/09/2026'),
  IE0031786696: VANGUARD('29/09/2026'),
  IE0031786142: VANGUARD('29/09/2026'),
  IE0032126645: VANGUARD('29/09/2026'),
  IE0007987708: VANGUARD('29/09/2026'),
  IE0008248803: VANGUARD('29/09/2026'),
  IE0007472115: VANGUARD('29/09/2026'),
  IE00B18GC888: VANGUARD('29/09/2026'),
  IE00BH65QP47: VANGUARD('29/09/2026'),
  IE00B42W4L06: VANGUARD('19/11/2026'),
  IE00B42W3S00: VANGUARD('19/11/2026'),
  IE00BK5BQT80: VANGUARD('29/09/2026'),
  // ── iShares ──
  IE00B4L5Y983: ISHARES('03/09/2026'),
  IE00B5BMR087: ISHARES('15/12/2026'),
  IE00BD0NCM55: ISHARES('15/04/2026'),
  IE00BYWYCC39: ISHARES('15/04/2026'),
  // ── Xtrackers / DWS ──
  LU0292109690: zero('Xtrackers (DWS), KIID oficial (exacte a 01/12/2026) consultat 16/12/2026: «Entry charge None / Exit charge None»'),
  DE000DWS1U90: DWS_MAX(5, '07/12/2026'),
  DE0009848119: DWS_MAX(5, '07/12/2026'),
  LU0273159177: DWS_MAX(5, '01/12/2026'),
  LU0034353002: DWS_MAX(1, '01/12/2026'),
  // ── Amundi ──
  LU0996179346: fees({ pct: 4.5, kind: 'maxima' }, NONE,
    'Amundi, KID oficial (05/12/2025) consultat 16/12/2026: entrada fins a 4,5 % («és el màxim que se us cobrarà»), sense comissió de sortida'),
  // ── DNCA ──
  LU1694789709: fees({ pct: 1, kind: 'maxima' }, NONE,
    'DNCA, KID oficial (05/08/2024) consultat 16/12/2026: entrada fins a 1 % (màxim), sense comissió de sortida; a part hi ha comissió d\'èxit'),
  // ── Invesco ── (la web de la gestora no era accessible: dada de Finect)
  LU1775950980: fees({ pct: 5, kind: 'maxima' }, NONE,
    'Finect (no és document de la gestora) consultat 16/12/2026: comissió de subscripció 5 % (màxim del fullet), reemborsament 0 %'),
  // ── CaixaBank AM ──
  ES0164853006: fees(NONE, CAIXABANK_EXIT,
    'CaixaBank AM, fitxa oficial del fons (dades a 07/12/2026) consultada 16/12/2026: sense comissió de subscripció; reemborsament 4 % els 30 dies posteriors a la subscripció'),
  ES0113693032: fees(NONE, CAIXABANK_EXIT,
    'CaixaBank AM, fitxa oficial del fons (dades a 08/12/2026) consultada 16/12/2026: sense comissió de subscripció; reemborsament 4 % els 30 dies posteriors a la subscripció'),
  // ── Cobas AM ──
  ES0119199000: cobas('Cobas Internacional C'),
  ES0124037005: cobas('Cobas Selección C'),
  ES0113728002: cobas('Cobas Grandes Compañías C'),
  ES0119184002: cobas('Cobas Iberia C'),
  ES0119207001: zero('Cobas AM, KID oficial de Cobas Renta (31/12/2025) consultat 16/12/2026: «No hay comisión de entrada / de salida»'),
  // ── Azvalor ──
  ES0112611001: azvalor('Azvalor Internacional', '09/01/2026'),
  ES0112616000: azvalor('Azvalor Iberia', '09/01/2026'),
  ES0112609005: azvalor('Azvalor Blue Chips', '09/01/2026'),
  ES0112602000: azvalor('Azvalor Managers', '31/12/2025'),
  ES0112601002: zero('Azvalor, KID oficial d\'Azvalor Capital (31/12/2025) i fullet (08/06/2026) consultats 16/12/2026: sense comissió d\'entrada ni de sortida'),
  // ── Horos ──
  ES0146309002: zero('Horos AM, KID oficial (febrer 2026) consultat 16/12/2026: «No cobramos una comisión de entrada / de salida»'),
  ES0146311008: zero('Horos AM, web oficial del fons consultada 16/12/2026: subscripció 0 %, reemborsament 0 %'),
};

export const oneOffFees = (isin: string): OneOffFees | undefined => ONE_OFF_FEES[isin.trim().toUpperCase()];

const pctText = (n: number) => `${n.toLocaleString('ca-ES', { maximumFractionDigits: 2 })} %`;

/** Text curt per a una comissió: «No en té», «4 % (menys de 30 dies)», «Fins a 5 %». */
export function feeLabel(f: OneOffFee): string {
  if (!(f.pct > 0)) return 'No en té';
  if (f.kind === 'maxima') return `Fins a ${pctText(f.pct)}`;
  if (f.withinDays) {
    const when = f.withinDays % 365 === 0 ? `${f.withinDays / 365} any${f.withinDays > 365 ? 's' : ''}` : `${f.withinDays} dies`;
    return `${pctText(f.pct)} si vens abans de ${when}`;
  }
  return pctText(f.pct);
}
