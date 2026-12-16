// lib/fundCostsServer.ts — informe de costos d'una cartera amb els VL oficials (fund_navs).
import type { ClientPortfolio } from './clientPortfolios';
import { loadPortfolioNavs } from './portfolioExcel';
import { buildCostReport, type CostReport } from './fundCosts';

const madridToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export async function loadCostReport(portfolio: ClientPortfolio): Promise<CostReport | null> {
  if (!portfolio.holdings.length) return null;
  const navs = await loadPortfolioNavs(portfolio);
  return buildCostReport(portfolio.holdings, portfolio.transactions, navs, madridToday());
}
