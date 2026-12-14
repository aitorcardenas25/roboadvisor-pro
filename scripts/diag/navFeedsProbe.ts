// Diagnòstic temporal: llegeix cada font i mesura el temps (no desa res).
import { NAV_SOURCES, fetchFeed, ecbRates } from '../../lib/navFeeds';
const today = new Date().toISOString().slice(0, 10);
const since = new Date(Date.now() - 21 * 864e5).toISOString().slice(0, 10);
async function main() {
  const ctx = { since, today } as any;
  let t = Date.now();
  try { const r = await ecbRates(ctx, 'USD', since); console.log(`ECB USD ok ${r.size} ${Date.now() - t}ms`); }
  catch (e) { console.log(`ECB USD FAIL ${(e as Error).message} ${Date.now() - t}ms`); }
  for (const src of NAV_SOURCES) {
    t = Date.now();
    const watchdog = setTimeout(() => console.log(`  ...still waiting ${src.isin} ${src.provider} after 40s`), 40_000);
    try {
      const f = await fetchFeed(src, { ...ctx });
      const last = f.points.at(-1);
      console.log(`OK   ${src.provider.padEnd(10)} ${src.isin} ${String(Date.now() - t).padStart(6)}ms n=${f.points.length} last=${last?.date} ${last?.nav} ${last?.currency}`);
    } catch (e) {
      console.log(`FAIL ${src.provider.padEnd(10)} ${src.isin} ${String(Date.now() - t).padStart(6)}ms ${(e as Error).message}`);
    } finally { clearTimeout(watchdog); }
  }
}
main().then(() => process.exit(0));
