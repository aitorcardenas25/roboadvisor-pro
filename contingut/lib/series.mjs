// Càlculs sobre sèries de preus per al contingut. Tot són dades històriques reals
// (valors liquidatius oficials guardats a Supabase); res és una previsió.
import { readFileSync } from 'node:fs';

/** Llegeix un CSV "data,valor" i retorna [{d: Date, v: number}] ordenat per data. */
export function llegirSerie(fitxer) {
  return readFileSync(fitxer, 'utf8')
    .trim()
    .split('\n')
    .slice(1)
    .map((l) => {
      const [d, v] = l.split(',');
      return { d: new Date(d + 'T12:00:00Z'), v: Number(v) };
    })
    .filter((p) => Number.isFinite(p.v))
    .sort((a, b) => a.d - b.d);
}

/** Retalla la sèrie entre dues dates (text AAAA-MM-DD, inclusives). */
export function tram(serie, des, fins) {
  const a = des ? new Date(des + 'T00:00:00Z') : null;
  const b = fins ? new Date(fins + 'T23:59:59Z') : null;
  return serie.filter((p) => (!a || p.d >= a) && (!b || p.d <= b));
}

/**
 * Caiguda màxima d'un tram (Magdon-Ismail & Atiya 2004, definició clàssica de drawdown):
 * pic anterior → mínim, i quan es torna a superar el pic.
 * @param {{d: Date, v: number}[]} serie
 * @returns {{pct: number, pic: {d: Date, v: number}, fons: {d: Date, v: number}, recuperat: {d: Date, v: number} | null}}
 */
export function caigudaMaxima(serie) {
  let pic = serie[0];
  /** @type {{pct: number, pic: {d: Date, v: number}, fons: {d: Date, v: number}, recuperat: {d: Date, v: number} | null}} */
  let millor = { pct: 0, pic: serie[0], fons: serie[0], recuperat: null };
  for (const p of serie) {
    if (p.v > pic.v) pic = p;
    const dd = p.v / pic.v - 1;
    if (dd < millor.pct) millor = { pct: dd, pic, fons: p, recuperat: null };
  }
  if (millor.pct < 0) {
    millor.recuperat = serie.find((p) => p.d > millor.fons.d && p.v >= millor.pic.v) ?? null;
  }
  return millor;
}

/** Dies naturals entre dues dates. */
export const dies = (a, b) => Math.round((b - a) / 86400000);

/** Mesos (aprox.) entre dues dates, arrodonit. */
export const mesos = (a, b) => Math.round(dies(a, b) / 30.44);

/** Capital final aportant cada mes, amb rendiment anual i comissió anual (interès compost). */
export function capitalAmbComissio({ aportacioMensual, anys, rendimentAnual, comissioAnual, inicial = 0 }) {
  const rNet = (1 + rendimentAnual) * (1 - comissioAnual) - 1;
  const rm = (1 + rNet) ** (1 / 12) - 1;
  let c = inicial;
  const anyals = [c];
  for (let m = 1; m <= anys * 12; m++) {
    c = c * (1 + rm) + aportacioMensual;
    if (m % 12 === 0) anyals.push(c);
  }
  return { final: c, aportat: inicial + aportacioMensual * anys * 12, anyals };
}

/** Rendiment anual compost entre el primer i l'últim punt. */
export function rendimentAnualitzat(serie) {
  const a = serie[0], b = serie[serie.length - 1];
  const anys = dies(a.d, b.d) / 365.25;
  return (b.v / a.v) ** (1 / anys) - 1;
}

/** Redueix una sèrie a l'últim punt de cada setmana (per dibuixar gràfics lleugers). */
export function setmanal(serie) {
  const out = [];
  for (const p of serie) {
    const k = Math.floor(p.d / 604800000);
    if (out.length && Math.floor(out[out.length - 1].d / 604800000) === k) out[out.length - 1] = p;
    else out.push(p);
  }
  return out;
}

export const pct = (x, dec = 0) =>
  (x * 100).toLocaleString('ca-ES', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + '%';
export const eur = (x) => Math.round(x).toLocaleString('ca-ES') + ' €';
const MESOS = ['gener', 'febrer', 'març', 'abril', 'maig', 'juny', 'juliol', 'agost', 'setembre', 'octubre', 'novembre', 'desembre'];
export const mesAny = (d) => `${MESOS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
