// GET → cost estimat de la cartera del client (TER dia a dia + comissions puntuals)
import { NextResponse } from 'next/server';
import { getPortfolioByClientId } from '@/lib/clientPortfolios';
import { getClientTarget, consentRequiredResponse } from '@/lib/clientTarget';
import { loadCostReport } from '@/lib/fundCostsServer';

export async function GET() {
  const t = await getClientTarget();
  if (!t?.id) return NextResponse.json({ error: 'No autoritzat' }, { status: 401 });
  const noConsent = await consentRequiredResponse(t);
  if (noConsent) return noConsent;
  // Sempre per l'usuari de la sessió (o el client que l'admin mira en mode "veure com a client")
  const portfolio = await getPortfolioByClientId(t.id);
  if (!portfolio) return NextResponse.json({ report: null });
  try {
    return NextResponse.json({ report: await loadCostReport(portfolio) });
  } catch (err) {
    console.error('[client/portfolio/costs]', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'No s\'han pogut calcular els costos' }, { status: 500 });
  }
}
