// lib/transferOrigin.ts
// Posicions que vénen d'un traspàs entre fons (art. 94.1.a LIRPF).
// Després d'un traspàs, el fons nou té "preu d'entrada = preu del dia del traspàs"
// i el seu guany torna a començar de 0. El client pot pensar que ha perdut el que
// havia guanyat. Aquí es calcula, per a cada posició que ve d'un traspàs:
//   · la data i els fons d'origen
//   · el cost heretat dels fons d'origen (el mateix càlcul FIFO de lib/taxReport.ts)
//     per poder dir "comptant el que havies guanyat abans: +X €".
import type { ClientPortfolio } from './clientPortfolios';
import { buildTaxReport, isTransferNote } from './taxReport';
import { taxTxsOf } from './taxReportServer';

export interface TransferOrigin {
  date:          string;        // dia del (darrer) traspàs cap a aquesta posició
  from:          string[];      // noms dels fons d'on venien els diners
  /** Cost d'origen de les participacions que queden (heretat); null si no quadra */
  inheritedCost: number | null;
  /** Valor actual − cost heretat (guany comptant el d'abans del traspàs) i en % */
  gainSinceOrigin:    number | null;
  gainSinceOriginPct: number | null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function transferOrigins(p: Pick<ClientPortfolio, 'holdings' | 'transactions'>): Record<string, TransferOrigin> {
  const out: Record<string, TransferOrigin> = {};
  const transferBuys = p.transactions.filter(t => t.operationType === 'buy' && t.holdingId && isTransferNote(t.notes));
  if (!transferBuys.length) return out;

  const byId = new Map(p.holdings.map(h => [h.id, h]));
  const open = buildTaxReport(taxTxsOf(p as ClientPortfolio)).open;

  for (const h of p.holdings) {
    if (h.quantity <= 0) continue;
    const buys = transferBuys.filter(t => t.holdingId === h.id).sort((a, b) => a.date.localeCompare(b.date));
    if (!buys.length) continue;
    const date = buys.at(-1)!.date.slice(0, 10);
    const from = [...new Set(p.transactions
      .filter(t => t.operationType === 'sell' && isTransferNote(t.notes) && t.date.slice(0, 10) === date && t.holdingId !== h.id)
      .map(t => byId.get(t.holdingId ?? '')?.assetName ?? t.assetName ?? '')
      .filter(Boolean))];
    // Lots oberts d'aquest fons: si les participacions quadren amb la posició, el cost és fiable
    const lots = open.filter(l => l.isin === (h.assetIsin ?? '').toUpperCase());
    const qty = lots.reduce((s, l) => s + l.quantity, 0);
    const cost = lots.reduce((s, l) => s + l.cost, 0);
    const ok = lots.length > 0 && Math.abs(qty - h.quantity) <= Math.max(1e-6, h.quantity * 0.001);
    const inheritedCost = ok ? r2(cost) : null;
    const gain = inheritedCost !== null ? r2(h.quantity * h.currentPrice - inheritedCost) : null;
    out[h.id] = {
      date, from, inheritedCost, gainSinceOrigin: gain,
      gainSinceOriginPct: gain !== null && inheritedCost! > 0 ? r2(gain / inheritedCost! * 100) : null,
    };
  }
  return out;
}
