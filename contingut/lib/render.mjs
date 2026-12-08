// Converteix diapositives (objectes simples) en imatges JPEG de 1080×1350 (format vertical d'Instagram).
// Fa servir el Chromium de Playwright: a l'ordinador, un cop "npm install" + "npx playwright install chromium".
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const marca = JSON.parse(readFileSync(new URL('../marca.json', import.meta.url), 'utf8'));
const C = marca.colors;
const W = 1080, H = 1350;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// **negreta** dins dels textos
const rich = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');

const css = `
*{box-sizing:border-box;margin:0}
html,body{width:${W}px;height:${H}px}
body{font-family:'${marca.font}','Inter','Helvetica Neue',Arial,sans-serif;background:${C.fons};color:${C.fosc};
  padding:96px 88px 80px;display:flex;flex-direction:column;-webkit-font-smoothing:antialiased}
body.fosc{background:${C.fosc};color:${C.fons}}
.top{display:flex;justify-content:space-between;font-size:26px;color:${C.suau};font-weight:500}
.fosc .top{color:#a0aba7}
.mid{flex:1;display:flex;flex-direction:column;justify-content:center;gap:36px}
h1{font-size:92px;line-height:1.02;letter-spacing:-.035em;font-weight:800}
h2{font-size:64px;line-height:1.06;letter-spacing:-.03em;font-weight:750}
p{font-size:38px;line-height:1.35;color:inherit}
.sub{font-size:40px;line-height:1.3;color:${C.suau}}
.fosc .sub{color:#cdd4d1}
.num{font-size:230px;line-height:.9;letter-spacing:-.05em;font-weight:800}
.neg{color:${C.vermell}} .pos{color:${C.verd}} .or{color:${C.or}}
b{font-weight:750}
ul{list-style:none;padding:0;display:flex;flex-direction:column;gap:26px}
li{font-size:38px;line-height:1.3;padding-left:52px;position:relative}
li::before{content:'';position:absolute;left:0;top:16px;width:22px;height:22px;border-radius:50%;background:${C.or}}
table{border-collapse:collapse;width:100%;font-size:34px}
td,th{padding:18px 8px;border-bottom:2px solid ${C.linia};text-align:left}
th{font-size:26px;color:${C.suau};font-weight:600}
td.r,th.r{text-align:right;font-variant-numeric:tabular-nums}
.peu{font-size:24px;color:${C.suau};display:flex;justify-content:space-between;gap:24px;align-items:flex-end}
.fosc .peu{color:#a0aba7}
.barra{height:8px;background:${C.or};width:120px;border-radius:4px}
svg text{font-family:inherit}
`;

/** Gràfic de línia en SVG. punts: [{d,v}], ombra: {des, fins} (dates) per marcar la caiguda. */
export function grafic(punts, { ample = 904, alt = 680, ombra, etiquetes = [] } = {}) {
  const m = { l: 10, r: 10, t: 30, b: 50 };
  const xs = punts.map((p) => +p.d), ys = punts.map((p) => p.v);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const y0 = Math.min(...ys) * 0.97, y1 = Math.max(...ys) * 1.02;
  const X = (t) => m.l + ((t - x0) / (x1 - x0)) * (ample - m.l - m.r);
  const Y = (v) => alt - m.b - ((v - y0) / (y1 - y0)) * (alt - m.t - m.b);
  const path = punts.map((p, i) => `${i ? 'L' : 'M'}${X(+p.d).toFixed(1)},${Y(p.v).toFixed(1)}`).join('');
  let zona = '';
  if (ombra) {
    const a = X(+ombra.des), b = X(+ombra.fins);
    zona = `<rect x="${a}" y="${m.t}" width="${Math.max(4, b - a)}" height="${alt - m.t - m.b}" fill="${C.vermell}" opacity=".12"/>`;
  }
  const anys = [];
  const ya = new Date(x0).getUTCFullYear(), yb = new Date(x1).getUTCFullYear();
  const pas = Math.max(1, Math.ceil((yb - ya) / 6));
  for (let y = ya + 1; y <= yb; y += pas) {
    const t = Date.UTC(y, 0, 1);
    anys.push(`<text x="${X(t)}" y="${alt - 12}" font-size="24" fill="${C.suau}" text-anchor="middle">${y}</text>`);
  }
  const marques = etiquetes.map((e) => {
    const cx = X(+e.d), cy = Y(e.v);
    const ty = e.dreta ? cy + 10 : cy - 24;
    const tx = e.dreta ? cx + 22 : cx;
    return `<circle cx="${cx}" cy="${cy}" r="9" fill="${e.color || C.fosc}"/>
      <text x="${tx}" y="${ty}" font-size="28" font-weight="700" fill="${e.color || C.fosc}" text-anchor="${e.dreta ? 'start' : e.ancora || 'middle'}" paint-order="stroke" stroke="${C.fons}" stroke-width="6">${esc(e.text)}</text>`;
  }).join('');
  return `<svg width="${ample}" height="${alt}" viewBox="0 0 ${ample} ${alt}">${zona}
    <line x1="${m.l}" x2="${ample - m.r}" y1="${alt - m.b}" y2="${alt - m.b}" stroke="${C.linia}" stroke-width="2"/>
    ${anys.join('')}<path d="${path}" fill="none" stroke="${C.fosc}" stroke-width="4" stroke-linejoin="round"/>${marques}</svg>`;
}

/** Barres horitzontals simples: [{etiqueta, valor, text, color}] */
export function barres(files) {
  const max = Math.max(...files.map((f) => f.valor));
  return `<div style="display:flex;flex-direction:column;gap:30px">${files.map((f) => `
    <div><div style="display:flex;justify-content:space-between;font-size:32px;margin-bottom:10px"><span>${esc(f.etiqueta)}</span><b>${esc(f.text)}</b></div>
    <div style="height:56px;border-radius:8px;background:${f.color || C.fosc};width:${(f.valor / max) * 100}%"></div></div>`).join('')}</div>`;
}

function htmlDiapositiva(s, i, total, titolSerie) {
  const cos = {
    portada: () => `<div class="barra"></div><h1>${rich(s.titol)}</h1>${s.sub ? `<div class="sub">${rich(s.sub)}</div>` : ''}`,
    xifra: () => `${s.abans ? `<p>${rich(s.abans)}</p>` : ''}<div class="num ${s.to || ''}" style="white-space:nowrap;font-size:${String(s.xifra).length > 7 ? Math.floor(1500 / String(s.xifra).length) : 230}px">${esc(s.xifra)}</div><p>${rich(s.text)}</p>`,
    grafic: () => `<h2>${rich(s.titol)}</h2>${s.svg}${s.text ? `<p class="sub">${rich(s.text)}</p>` : ''}`,
    llista: () => `<h2>${rich(s.titol)}</h2><ul>${s.punts.map((p) => `<li>${rich(p)}</li>`).join('')}</ul>`,
    taula: () => `<h2>${rich(s.titol)}</h2><table><tr>${s.capcalera.map((c, k) => `<th class="${k ? 'r' : ''}">${esc(c)}</th>`).join('')}</tr>
      ${s.files.map((f) => `<tr>${f.map((c, k) => `<td class="${k ? 'r' : ''}">${rich(c)}</td>`).join('')}</tr>`).join('')}</table>${s.text ? `<p class="sub">${rich(s.text)}</p>` : ''}`,
    lliure: () => `${s.titol ? `<h2>${rich(s.titol)}</h2>` : ''}${s.html}${s.text ? `<p class="sub">${rich(s.text)}</p>` : ''}`,
    text: () => `<h2>${rich(s.titol)}</h2><p>${rich(s.text)}</p>`,
    tancament: () => `<h2>${rich(s.titol)}</h2>${s.text ? `<p>${rich(s.text)}</p>` : ''}<p class="sub">Desa-ho per tenir-ho a mà.</p>`,
  }[s.tipus];
  if (!cos) throw new Error(`Tipus de diapositiva desconegut: ${s.tipus}`);
  const peu = s.tipus === 'tancament'
    ? `<span>${esc(marca.peu)}${s.fonts ? '<br>Fonts: ' + esc(s.fonts) : ''}</span><span>${esc(marca.usuari)}</span>`
    : `<span>${esc(marca.usuari)}</span><span>${i + 1}/${total}</span>`;
  return `<!DOCTYPE html><html lang="ca"><head><meta charset="utf-8"><style>${css}</style></head>
  <body class="${s.fosc ? 'fosc' : ''}"><div class="top"><span>${esc(titolSerie || marca.nom)}</span><span>${i === 0 ? '' : '→'}</span></div>
  <div class="mid">${cos()}</div><div class="peu">${peu}</div></body></html>`;
}

async function obrirNavegador() {
  let pw;
  try { pw = await import('playwright'); }
  catch {
    try { pw = await import('@playwright/test'); }
    catch { pw = createRequire(import.meta.url)('playwright'); } // instal·lació global
  }
  try { return await pw.chromium.launch(); }
  catch { return await pw.chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] }); }
}

/** Genera els JPEG d'una peça a dir (Instagram només accepta JPEG a l'API de publicació). Retorna la llista de fitxers. */
export async function renderitzar(peca, dir) {
  mkdirSync(dir, { recursive: true });
  const browser = await obrirNavegador();
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const fitxers = [];
  for (const [i, s] of peca.diapositives.entries()) {
    await page.setContent(htmlDiapositiva(s, i, peca.diapositives.length, peca.serie), { waitUntil: 'load' });
    const f = join(dir, `${String(i + 1).padStart(2, '0')}.jpg`);
    await page.screenshot({ path: f, type: 'jpeg', quality: 92 });
    fitxers.push(f);
  }
  await browser.close();
  writeFileSync(join(dir, 'text.txt'), peca.text.trim() + '\n');
  return fitxers;
}
