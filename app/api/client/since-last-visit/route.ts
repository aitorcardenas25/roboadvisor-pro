// GET → "Des de la teva última visita": què ha canviat a la cartera del client
// de la sessió des de l'últim dia que va entrar. Només llegeix les seves dades.
import { NextResponse } from 'next/server';
import { getClientTarget, consentRequiredResponse } from '@/lib/clientTarget';
import { getLastVisitBefore, madridDay } from '@/lib/betaActivity';
import { getPortfolioByClientId } from '@/lib/clientPortfolios';
import { getMonthlyReportsByPortfolio, periodLabel } from '@/lib/monthlyReports';
import { getProposals } from '@/lib/proposals';
import { loadPortfolioNavs } from '@/lib/portfolioExcel';
import { valuationAt, valuationSeries } from '@/lib/portfolioValuation';
import { buildSinceLastVisit } from '@/lib/sinceLastVisit';
import { personalProposalsEnabled } from '@/lib/featureFlags';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
  const t = await getClientTarget();
  if (!t) return NextResponse.json({ error: 'No autoritzat' }, { status: 401 });
  const noConsent = await consentRequiredResponse(t);
  if (noConsent) return noConsent;

  try {
    const lastVisit = await getLastVisitBefore(t.id);
    const sinceDay = lastVisit ? madridDay(new Date(lastVisit)) : null;
    if (!lastVisit) return NextResponse.json(buildSinceLastVisit({
      lastVisit: null, sinceDay: null, then: null, now: null, reports: [], notes: [], proposals: [], periodLabel,
    }), { headers: NO_STORE });

    const [portfolio, proposals] = await Promise.all([
      getPortfolioByClientId(t.id),
      personalProposalsEnabled() ? getProposals(t.id) : Promise.resolve([]),
    ]);
    let then = null, now = null;
    let reports: { periodStart: string; sentAt?: string }[] = [];
    if (portfolio?.holdings.length) {
      const [navs, reps] = await Promise.all([loadPortfolioNavs(portfolio), getMonthlyReportsByPortfolio(portfolio.id)]);
      reports = reps;
      now = valuationSeries(portfolio.holdings, portfolio.transactions, navs).points.at(-1) ?? null;
      then = valuationAt(portfolio.holdings, portfolio.transactions, navs, [sinceDay!]).points[0] ?? null;
    }
    return NextResponse.json(buildSinceLastVisit({
      lastVisit, sinceDay, then, now, reports, periodLabel,
      notes: portfolio?.advisorNotes ?? [],
      proposals: proposals.filter(p => p.status === 'approved'),
    }), { headers: NO_STORE });
  } catch (err) {
    console.error('[client/since-last-visit]', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'No s\'ha pogut carregar' }, { status: 500 });
  }
}
