// Diagnòstic temporal: llegeix totes les fonts amb el codi nou (no desa res).
import { NAV_SOURCES, fetchFeed, type FeedContext } from '../../lib/navFeeds';
function interleaveByProvider<T extends { provider: string }>(xs: T[]): T[] {
  const g = new Map<string, T[]>(); for (const x of xs) g.set(x.provider, [...(g.get(x.provider) ?? []), x]);
  const l = [...g.values()]; const out: T[] = []; for (let i = 0; out.length < xs.length; i++) for (const a of l) if (a[i]) out.push(a[i]); return out;
}
const today = new Date().toISOString().slice(0, 10);
const since = new Date(Date.now() - 21 * 864e5).toISOString().slice(0, 10);
async function main() {
  const t0 = Date.now();
  const ctx: FeedContext = { since, today, cache: new Map(), slowHosts: new Map(), deadline: Date.now() + 200_000 };
  const todo = interleaveByProvider(NAV_SOURCES);
  let i = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (i < todo.length) {
      const src = todo[i++]; const t = Date.now();
      try {
        const f = await fetchFeed(src, ctx); const last = f.points.at(-1);
        console.log(`OK   ${src.provider.padEnd(10)} ${src.isin} ${String(Date.now() - t).padStart(6)}ms n=${f.points.length} last=${last?.date} ${last?.nav} ${last?.currency}`);
      } catch (e) { console.log(`FAIL ${src.provider.padEnd(10)} ${src.isin} ${String(Date.now() - t).padStart(6)}ms ${(e as Error).message}`); }
    }
  }));
  console.log(`TOTAL ${Date.now() - t0}ms`);
}
main().then(() => process.exit(0));
