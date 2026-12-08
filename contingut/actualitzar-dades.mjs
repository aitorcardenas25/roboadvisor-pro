// Actualitza les dades d'un fons (valors liquidatius diaris) des de Supabase cap a contingut/dades/.
//   node --env-file=.env.local contingut/actualitzar-dades.mjs                    → MSCI World (per defecte)
//   node --env-file=.env.local contingut/actualitzar-dades.mjs IE00B03HD191 vanguard-global
// Només llegeix. Necessita SUPABASE_URL i SUPABASE_SERVICE_ROLE_KEY.
import { writeFileSync } from 'node:fs';

const [isin = 'IE00B4L5Y983', nom = 'msci-world-eur'] = process.argv.slice(2);
const { SUPABASE_URL: SB, SUPABASE_SERVICE_ROLE_KEY: KEY } = process.env;
if (!SB || !KEY) { console.error('Falten SUPABASE_URL i SUPABASE_SERVICE_ROLE_KEY (fes servir --env-file=.env.local).'); process.exit(1); }

const files = [];
for (let des = 0; ; des += 1000) {
  const url = `${SB}/rest/v1/fund_navs?select=nav_date,nav&isin=eq.${encodeURIComponent(isin)}&order=nav_date.asc`;
  const r = await fetch(url, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, Range: `${des}-${des + 999}` } });
  if (!r.ok) throw new Error(`Supabase: ${r.status} ${await r.text()}`);
  const lot = await r.json();
  files.push(...lot);
  if (lot.length < 1000) break;
}
if (!files.length) { console.error(`Cap preu per a ${isin}.`); process.exit(1); }
const fitxer = new URL(`./dades/${nom}.csv`, import.meta.url);
writeFileSync(fitxer, 'data,valor\n' + files.map((f) => `${f.nav_date},${Number(f.nav).toFixed(4)}`).join('\n') + '\n');
console.log(`✓ ${files.length} preus de ${isin} (${files[0].nav_date} → ${files.at(-1).nav_date}) a contingut/dades/${nom}.csv`);
