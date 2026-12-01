// lib/featureFlags.ts
// Interruptors de funcionalitats sensibles des del punt de vista regulatori.
//
// FACTOR OTC opera sense llicència d'assessorament (ESI/EAF). Qualsevol funció
// que recomani instruments concrets (fons per ISIN, imports, senyals de compra/
// venda, ratings COMPRAR/VENDRE) pot constituir assessorament en matèria
// d'inversió (MiFID II art. 4.1.4) o recomanació d'inversió (MAR art. 3.1.35).
//
// Decisió 2026-11-06: per prioritzar el producte, les recomanacions estan
// ACTIVADES per defecte. Abans d'obrir l'app a clients fora del cercle de
// confiança (o de cobrar), cal revisar-ho amb l'advocat i, si cal, desactivar-les
// amb NEXT_PUBLIC_ENABLE_RECOMMENDATIONS=false (un sol canvi a Vercel).

/** Recomanacions personalitzades: cartera amb fons concrets, senyals i ratings. */
export const RECOMMENDATIONS_ENABLED =
  process.env.NEXT_PUBLIC_ENABLE_RECOMMENDATIONS !== 'false';

/**
 * Propostes personals de fons al client (proposta, informe inicial, comparació
 * cartera vs proposta). Amb NEXT_PUBLIC_ENABLE_RECOMMENDATIONS=false l'app passa
 * a l'opció A del dossier per a l'advocat (només descriptiva): el client no veu
 * cap proposta ni informe inicial, el portal no queda bloquejat esperant-lo i
 * l'admin no en pot enviar. Es llegeix a cada crida perquè els tests (i el
 * servidor) vegin el valor actual; al navegador Next.js el substitueix en compilar.
 */
export function personalProposalsEnabled(): boolean {
  return process.env.NEXT_PUBLIC_ENABLE_RECOMMENDATIONS !== 'false';
}

// ── Beta tancada (decisió 2026-11-18) ─────────────────────────────────────────
// Durant la beta només es veu el flux principal: Excel del client → proposta →
// cartera amb preus oficials → informes. L'1/12/2026 es va ESBORRAR el codi de
// notícies, newsletter, senyals d'accions, informes borsaris, carteres model,
// comparador, Stripe i el fons 3D (decisió d'Aitor, auditoria pre-beta). El que
// queda amagat (qüestionari públic, catàleg antic) torna a aparèixer amb
// NEXT_PUBLIC_SHOW_NON_BETA_FEATURES=true.

/** Mostra les funcionalitats que no formen part de la beta tancada. */
export const SHOW_NON_BETA_FEATURES =
  process.env.NEXT_PUBLIC_SHOW_NON_BETA_FEATURES === 'true';

/**
 * Informe fiscal (IRPF) al portal del client. Decisió d'Aitor 2026-12-01: AMAGAT
 * als clients fins que un expert fiscal el revisi (un client jove el podria
 * portar literalment a la declaració). L'admin el continua veient a la fitxa
 * del client. Es torna a mostrar amb NEXT_PUBLIC_ENABLE_CLIENT_TAX_REPORT=true.
 */
export const CLIENT_TAX_REPORT_ENABLED =
  process.env.NEXT_PUBLIC_ENABLE_CLIENT_TAX_REPORT === 'true';

/** Pàgines que no formen part de la beta tancada (prefixos de ruta). */
export const NON_BETA_PAGES = [
  '/client/roboadvisor',
] as const;

/** true si la ruta és d'una pàgina amagada durant la beta. */
export function isNonBetaPage(pathname: string): boolean {
  return NON_BETA_PAGES.some(p => pathname === p || pathname.startsWith(`${p}/`));
}
