// lib/fundFactsheetServer.ts — fitxes dels fons amb els preus de la BD.
// Càlculs a lib/fundFactsheet.ts (purs). Reaprofita les caigudes històriques
// (lib/drawdowns.ts) i la diversificació de les fitxes oficials (lib/fundExposure.ts).
import { ADVISOR_FUNDS, ALTERNATE_CLASSES, CLIENT_HELD_FUNDS, lookupIsin, type UniverseFund } from './fundUniverse';
import { FINANCIAL_PRODUCTS } from './products';
import { SAME_FUND_CLASS } from './proposalMath';
import { getFundDrawdowns, getMonthEndNavs, getMonthEndNavsFor } from './fundNavs';
import { looksLikeDistributionClass, type FundDrawdowns } from './drawdowns';
import { NAV_SOURCES } from './navFeeds';
import { fundExposure, fundRegions, fundSectors, REGION_LABEL, SECTOR_LABEL, type Region, type Sector } from './fundExposure';
import { computeFactsheet, lastClosedMonth, type FundFactsheet } from './fundFactsheet';
import type { NavPoint } from './navMath';
import { officialTer } from './officialTer';

/** Classes de distribució on el preu desat ja inclou el dividend (lib/navFeeds.ts). */
const TOTAL_RETURN_ISINS = new Set(NAV_SOURCES.filter(s => s.adjustDistributions).map(s => s.isin));
const isDistribution = (isin: string, name: string) => looksLikeDistributionClass(name) && !TOTAL_RETURN_ISINS.has(isin);

interface FundRef { isin: string; name: string; category: string; ter?: number; terSource?: string; selectable: boolean }

/** El TER oficial (KID o web de la gestora, lib/officialTer.ts) mana sobre qualsevol altre. */
function withOfficialTer(ref: FundRef): FundRef {
  const o = officialTer(ref.isin);
  return o ? { ...ref, ter: o.ter, terSource: o.source } : ref;
}

const fromUniverse = (f: UniverseFund, selectable: boolean): FundRef =>
  withOfficialTer({ isin: f.isin, name: f.name, category: f.category, ter: f.ter, terSource: f.terSource, selectable });

/**
 * Fons amb fitxa: els que es poden triar a les propostes (llista de l'assessor i,
 * del catàleg antic, els que tenen preus oficials), més els fons que ja tenen
 * clients encara que no es triïn. Una sola classe per fons.
 */
export function factsheetFunds(isinsWithNavs: Set<string>): FundRef[] {
  const seen = new Set<string>([...Object.keys(SAME_FUND_CLASS), ...ALTERNATE_CLASSES.map(f => f.isin)]);
  const out: FundRef[] = [];
  for (const f of ADVISOR_FUNDS) { seen.add(f.isin); out.push(fromUniverse(f, true)); }
  for (const f of CLIENT_HELD_FUNDS) if (!seen.has(f.isin)) { seen.add(f.isin); out.push(fromUniverse(f, false)); }
  for (const p of FINANCIAL_PRODUCTS) {
    const isin = p.isin?.toUpperCase();
    if (!isin || seen.has(isin) || !isinsWithNavs.has(isin)) continue;
    seen.add(isin);
    // TER del catàleg antic sense font: no es mostra; només el TER oficial, si n'hi ha.
    out.push(withOfficialTer({ isin, name: p.name, category: p.category, selectable: true }));
  }
  return out;
}

function refFor(rawIsin: string): FundRef {
  const isin = rawIsin.trim().toUpperCase();
  const u = [...ADVISOR_FUNDS, ...CLIENT_HELD_FUNDS, ...ALTERNATE_CLASSES].find(f => f.isin === isin);
  if (u) {
    // Una altra classe del mateix fons no hereta el TER (pot ser diferent).
    const main = ADVISOR_FUNDS.some(f => f.isin === isin) || CLIENT_HELD_FUNDS.some(f => f.isin === isin);
    if (main) return fromUniverse(u, true);
    return withOfficialTer({ ...fromUniverse(u, false), ter: undefined, terSource: undefined });
  }
  const known = lookupIsin(isin);
  return withOfficialTer({ isin, name: known?.name ?? isin, category: known?.category ?? '', selectable: false });
}

function sheet(ref: FundRef, pts: NavPoint[], refMonth: string): FundFactsheet & { selectable: boolean } {
  const name = ref.name !== ref.isin ? ref.name : ([...pts].reverse().find(p => p.name)?.name ?? ref.name);
  return {
    ...computeFactsheet({ ...ref, name, currency: pts.at(-1)?.currency ?? null }, pts, refMonth, { distribution: isDistribution(ref.isin, name) }),
    selectable: ref.selectable,
  };
}

export type FactsheetRow = FundFactsheet & { selectable: boolean };

/** Fitxa de tots els fons, calculades fins al mateix mes tancat. */
export async function getAllFactsheets(asOf = new Date()): Promise<{ refMonth: string; items: FactsheetRow[] }> {
  const refMonth = lastClosedMonth(asOf);
  const navs = await getMonthEndNavs();
  const by = new Map<string, NavPoint[]>();
  for (const p of navs) by.set(p.isin, [...(by.get(p.isin) ?? []), p]);
  const items = factsheetFunds(new Set(by.keys())).map(f => sheet(f, by.get(f.isin) ?? [], refMonth));
  return { refMonth, items };
}

export interface ExposureSummary {
  asOf: string; source: string;
  regions: { label: string; pct: number }[];   // les 4 primeres
  sectors: { label: string; pct: number }[];   // les 4 primeres
}

function top<K extends string>(d: Partial<Record<K, number>> | undefined, labels: Record<K, string>, n = 4) {
  if (!d) return [];
  return (Object.entries(d) as [K, number][]).filter(([, v]) => v > 0.05)
    .sort((a, b) => b[1] - a[1]).slice(0, n)
    .map(([k, v]) => ({ label: labels[k], pct: Math.round(v * 10) / 10 }));
}

export function exposureSummary(isin: string): ExposureSummary | null {
  const e = fundExposure(isin);
  if (!e) return null;
  return {
    asOf: e.asOf, source: e.source,
    regions: top<Region>(fundRegions(e), REGION_LABEL),
    sectors: top<Sector>(fundSectors(e), SECTOR_LABEL),
  };
}

/** Fitxa d'un fons amb les caigudes històriques (preus diaris) i la diversificació. */
export async function getFactsheet(rawIsin: string, asOf = new Date()): Promise<{
  factsheet: FactsheetRow; drawdowns: FundDrawdowns | null; exposure: ExposureSummary | null;
}> {
  const ref = refFor(rawIsin);
  const [pts, dd] = await Promise.all([
    getMonthEndNavsFor([ref.isin]),
    getFundDrawdowns([ref.isin]).catch(() => [] as FundDrawdowns[]),
  ]);
  return {
    factsheet: sheet(ref, pts, lastClosedMonth(asOf)),
    drawdowns: dd[0] && dd[0].windowStart ? dd[0] : null,
    exposure: exposureSummary(ref.isin),
  };
}
