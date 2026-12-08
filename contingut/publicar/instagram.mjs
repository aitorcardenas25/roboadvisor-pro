// Publica una peça a Instagram amb l'API oficial de Meta (Instagram Graph API).
//
//   node contingut/publicar/instagram.mjs contingut/sortida/04-quant-va-caure-2020            → PROVA (no publica res)
//   node contingut/publicar/instagram.mjs contingut/sortida/04-quant-va-caure-2020 --publicar  → publica el carrusel
//   node contingut/publicar/instagram.mjs video-reel.mp4 --text text.txt --publicar             → publica un reel
//
// Per defecte NOMÉS fa una prova: comprova fitxers, text i variables, i explica què faria.
// Per publicar de veritat cal posar --publicar. Mai s'executa sol: tu decideixes quan.
//
// Variables d'entorn (fitxer .env.local, mai al codi):
//   IG_USER_ID          id del compte professional d'Instagram
//   IG_ACCESS_TOKEN     token d'accés de llarga durada (dura 60 dies; cal renovar-lo)
//   IG_API_VERSION      opcional, per defecte v23.0 (mira la versió actual a developers.facebook.com)
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY   per pujar les imatges a un lloc públic (Instagram les
//                       descarrega d'una URL; no accepta fitxers directament)
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, basename, extname } from 'node:path';
import { revisarText } from '../lib/revisio.mjs';

const args = process.argv.slice(2);
const objectiu = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--text');
const publicar = args.includes('--publicar');
const iText = args.indexOf('--text');
if (!objectiu || !existsSync(objectiu)) {
  console.error('Ús: node contingut/publicar/instagram.mjs <carpeta-del-carrusel | video.mp4> [--text fitxer.txt] [--publicar]');
  process.exit(1);
}

const esVideo = statSync(objectiu).isFile() && ['.mp4', '.mov'].includes(extname(objectiu).toLowerCase());
const fitxerText = iText >= 0 ? args[iText + 1] : esVideo ? objectiu.replace(/\.\w+$/, '.txt') : join(objectiu, 'text.txt');
const imatges = esVideo ? [] : readdirSync(objectiu).filter((f) => /^\d+\.jpe?g$/i.test(f)).sort().map((f) => join(objectiu, f));
const text = existsSync(fitxerText) ? readFileSync(fitxerText, 'utf8').trim() : '';

// ---------- comprovacions (també en mode prova) ----------
const errors = [];
if (!text) errors.push(`No hi ha text per al post (${fitxerText}).`);
if (text.length > 2200) errors.push(`El text té ${text.length} caràcters; Instagram n'admet 2.200.`);
if ((text.match(/#/g) || []).length > 30) errors.push('Més de 30 etiquetes (#).');
if (!esVideo && (imatges.length < 2 || imatges.length > 10)) errors.push(`Un carrusel ha de tenir de 2 a 10 imatges; n'hi ha ${imatges.length}.`);
const avisos = revisarText(text);

console.log(`\n${esVideo ? 'Reel' : 'Carrusel'}: ${objectiu}`);
console.log(esVideo ? `  vídeo: ${basename(objectiu)}` : `  ${imatges.length} imatges: ${imatges.map((f) => basename(f)).join(', ')}`);
console.log(`  text (${text.length} caràcters):\n${text.split('\n').map((l) => '    | ' + l).join('\n')}`);
for (const a of avisos) console.log(`  ⚠ revisió: ${a}`);
if (errors.length) { for (const e of errors) console.log(`  ✗ ${e}`); process.exit(1); }

if (!publicar) {
  console.log("\nMODE PROVA: no s'ha publicat res. Revisa imatges i text i, si tot és correcte, torna-ho a executar amb --publicar.");
  if (avisos.length) console.log('Hi ha avisos de revisió: no publiquis fins que els hagis resolt.');
  process.exit(0);
}

const falten = ['IG_USER_ID', 'IG_ACCESS_TOKEN', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'].filter((k) => !process.env[k]);
if (falten.length) { console.log(`  ✗ Falten variables d'entorn: ${falten.join(', ')} (mira contingut/README.md)`); process.exit(1); }
if (avisos.length && !args.includes('--accepto-avisos')) {
  console.log('\nHi ha avisos de revisió. Corregeix el text o, si ho has revisat i és correcte, afegeix --accepto-avisos.');
  process.exit(1);
}
const { IG_USER_ID: IG, IG_ACCESS_TOKEN: TOKEN, SUPABASE_URL: SB, SUPABASE_SERVICE_ROLE_KEY: SBKEY } = process.env;
const V = process.env.IG_API_VERSION || 'v23.0';

// ---------- 1. pujar els fitxers a Supabase Storage (cubeta pública "contingut") ----------
const BUCKET = 'contingut';
const capSB = { Authorization: `Bearer ${SBKEY}`, apikey: SBKEY };
async function assegurarCubeta() {
  const r = await fetch(`${SB}/storage/v1/bucket/${BUCKET}`, { headers: capSB });
  if (r.ok) return;
  const c = await fetch(`${SB}/storage/v1/bucket`, {
    method: 'POST', headers: { ...capSB, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: BUCKET, name: BUCKET, public: true }),
  });
  if (!c.ok) throw new Error(`No s'ha pogut crear la cubeta "${BUCKET}": ${await c.text()}`);
}
async function pujar(fitxer, carpeta) {
  const cami = `${carpeta}/${basename(fitxer)}`;
  const tipus = /\.jpe?g$/i.test(fitxer) ? 'image/jpeg' : 'video/mp4'; // l'API d'Instagram només admet JPEG
  const r = await fetch(`${SB}/storage/v1/object/${BUCKET}/${cami}`, {
    method: 'POST', headers: { ...capSB, 'Content-Type': tipus, 'x-upsert': 'true' }, body: readFileSync(fitxer),
  });
  if (!r.ok) throw new Error(`Error pujant ${fitxer}: ${await r.text()}`);
  return `${SB}/storage/v1/object/public/${BUCKET}/${cami}`;
}

// ---------- 2. API d'Instagram: crear contenidors, esperar que es processin i publicar ----------
async function graph(cami, params, method = 'POST') {
  const url = `https://graph.facebook.com/${V}/${cami}`;
  const body = new URLSearchParams({ ...params, access_token: TOKEN });
  const r = method === 'GET' ? await fetch(`${url}?${body}`) : await fetch(url, { method, body });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(`Instagram: ${j.error?.message || r.status}`);
  return j;
}
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
async function esperarProcessat(id) {
  for (let i = 0; i < 60; i++) {
    const { status_code } = await graph(id, { fields: 'status_code' }, 'GET');
    if (status_code === 'FINISHED') return;
    if (status_code === 'ERROR' || status_code === 'EXPIRED') throw new Error(`Instagram no ha pogut processar el fitxer (${status_code}).`);
    await espera(5000);
  }
  throw new Error('Instagram ha trigat massa a processar el fitxer.');
}

const carpeta = `${new Date().toISOString().slice(0, 10)}-${basename(objectiu).replace(/\.\w+$/, '')}`;
await assegurarCubeta();
let contenidor;
if (esVideo) {
  const url = await pujar(objectiu, carpeta);
  ({ id: contenidor } = await graph(`${IG}/media`, { media_type: 'REELS', video_url: url, caption: text, share_to_feed: 'true' }));
  await esperarProcessat(contenidor);
} else {
  const fills = [];
  for (const f of imatges) {
    const url = await pujar(f, carpeta);
    const { id } = await graph(`${IG}/media`, { image_url: url, is_carousel_item: 'true' });
    fills.push(id);
    console.log(`  pujada ${basename(f)}`);
  }
  for (const id of fills) await esperarProcessat(id);
  ({ id: contenidor } = await graph(`${IG}/media`, { media_type: 'CAROUSEL', children: fills.join(','), caption: text }));
  await esperarProcessat(contenidor);
}
const { id: post } = await graph(`${IG}/media_publish`, { creation_id: contenidor });
console.log(`\n✓ Publicat. Id del post: ${post}`);
