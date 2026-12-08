// Genera les imatges i el text de les peces.
//   node contingut/generar.mjs            → totes
//   node contingut/generar.mjs 04         → només les que comencen per "04"
import { readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderitzar } from './lib/render.mjs';
import { revisarText } from './lib/revisio.mjs';

const aqui = dirname(fileURLToPath(import.meta.url));
const filtre = process.argv[2] || '';
const sortida = process.env.SORTIDA || join(aqui, 'sortida');
const peces = readdirSync(join(aqui, 'peces')).filter((f) => f.endsWith('.mjs') && f.startsWith(filtre)).sort();
if (!peces.length) { console.error(`Cap peça comença per "${filtre}"`); process.exit(1); }

let avisos = 0;
for (const f of peces) {
  const peca = (await import(join(aqui, 'peces', f))).default();
  const textos = [peca.text, ...peca.diapositives.flatMap((d) => [d.titol, d.sub, d.text, d.abans, ...(d.punts || [])])].filter(Boolean).join('\n');
  const problemes = revisarText(textos);
  const fitxers = await renderitzar(peca, join(sortida, f.replace('.mjs', '')));
  console.log(`✓ ${f}: ${fitxers.length} imatges`);
  for (const p of problemes) { avisos++; console.log(`  ⚠ ${p}`); }
}
if (avisos) { console.log(`\n${avisos} avisos de revisió: llegeix-los abans de publicar.`); process.exitCode = 2; }
