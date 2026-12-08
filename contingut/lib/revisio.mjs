// Revisió automàtica de línies vermelles abans de publicar (no substitueix la revisió humana).
// Basat en la guia de la CNMV per a finfluencers (maig 2026): res de recomanacions personalitzades
// ni de crides a comprar o vendre productes concrets.
const PATRONS = [
  [/\b(compra|compreu|compra't|ven|veneu|ven-ho)\b/i, 'Sembla una crida a comprar o vendre. Reformula-ho com a explicació.'],
  [/\b(et recomano|us recomano|recomanació:|el millor fons|el millor etf|has d'invertir|heu d'invertir)\b/i, 'Sembla una recomanació. Explica criteris, no productes.'],
  [/\b(garantit|garantida|sense risc de pèrdua|segur que puja|duplicar els diners|rendiment assegurat)\b/i, 'Promesa de rendiment o de seguretat. Treu-la.'],
  [/\b(escriu-me|envia'm un dm|per privat t'explico|dm per)\b/i, 'Convida a consultes privades: risc d\'assessorament personalitzat.'],
  [/\b(codi de descompte|enllaç de referit|afiliat)\b/i, 'Enllaç comercial: cal identificar-lo com a publicitat i declarar l\'interès.'],
  [/\b(cripto|bitcoin|forex|cfd|apalanca)/i, 'Producte d\'alt risc: FACTOR OTC no en parla com a recomanació.'],
];

export function revisarText(text) {
  const problemes = [];
  for (const [re, msg] of PATRONS) {
    const m = text.match(re);
    if (m) problemes.push(`"${m[0]}": ${msg}`);
  }
  if (!/no és una recomanació d'inversió/i.test(text)) problemes.push('Falta l\'avís "Contingut educatiu. No és una recomanació d\'inversió."');
  return problemes;
}
