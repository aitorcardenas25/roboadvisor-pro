// lib/scenarioProjection.ts — part pura (sense BD), usable també des del navegador.
//
// Escenaris de projecció d'una cartera (desfavorable / central / favorable) com a
// PERCENTILS REALS (P10 / P50 / P90) d'una simulació Monte Carlo, no com a
// "rendiment esperat ± un tant per cent de la volatilitat".
//
// Per què (revisió externa 2026-11-30): abans l'escenari desfavorable era
// max(0,5 %, rendiment − 0,35 × volatilitat) i el rendiment net tenia un mínim
// de 0 %. Resultat: l'escenari dolent MAI no podia perdre diners, i a l'informe
// s'anomenava "P10" sense ser-ho. Això dona una falsa seguretat al client.
//
// Model (moviment brownià geomètric, Black–Scholes 1973 / Merton 1969):
// - Rendiment anual de la cartera lognormal. A partir del rendiment esperat
//   aritmètic r i la volatilitat σ (dels valors liquidatius oficials):
//     σ_log² = ln(1 + σ² / (1 + r)²)            (moments de la lognormal)
//     μ_log  = ln(1 + r) − σ_log² / 2           (lema d'Itô: "volatility drag")
// - Passos mensuals: ln(1 + R_mes) ~ N(μ_log / 12, σ_log / √12).
// - Aportació mensual al final de cada mes (igual que projection() de proposalMath).
// - 2.000 camins amb llavor fixa i variables antitètiques: el resultat és
//   DETERMINISTA, de manera que la pantalla, el PDF i l'Excel donen les mateixes xifres.
// - P50 d'una aportació única = I · e^(μ_log · t) (solució analítica; test a
//   __tests__/quant/scenarioProjection.test.ts).
//
// Limitacions (s'han d'explicar al client):
// - Suposa rendiments normals en logaritmes: les crisis reals tenen cues més
//   gruixudes (2008, 2020). El P10 no és el pitjor cas possible.
// - La volatilitat de la cartera és la mitjana ponderada dels fons (sense
//   diversificació): és prudent per a la banda baixa.

export interface ScenarioInput {
  initial:            number;  // € inicials
  monthly:            number;  // € cada mes
  years:              number;  // horitzó (anys sencers)
  expectedReturnPct:  number;  // % anual esperat, NET de comissions (pot ser negatiu)
  volatilityPct:      number;  // % anual (desviació estàndard)
}

export interface ScenarioPoint { year: number; invested: number; p10: number; p50: number; p90: number }

export interface ScenarioResult {
  yearly:            ScenarioPoint[];   // any 0..years
  invested:          number;            // aportat al final
  p10: number; p50: number; p90: number;
  /** Rendiment anual equivalent (TIR) que dona cada escenari amb les mateixes aportacions. Pot ser negatiu. */
  rate10: number; rate50: number; rate90: number;
  /** % de simulacions que acaben amb MENYS diners dels aportats. */
  probabilityOfLoss: number;
  /** Rendiment d'un mal any: el que es perd (o guanya) en 1 any en el pitjor 5 % dels casos. */
  badYearReturn: number;
  /** Paràmetres de la lognormal (per documentar-ho a l'informe). */
  muLog: number; sigmaLog: number;
}

export const SCENARIO_PATHS = 2000;
export const SCENARIO_SEED = 20261130;
const Z05 = -1.6448536269514722; // quantil 5 % de la normal estàndard

/** Paràmetres lognormals anuals a partir del rendiment aritmètic i la volatilitat (en %). */
export function lognormalParams(expectedReturnPct: number, volatilityPct: number): { muLog: number; sigmaLog: number } {
  const r = Math.max(-0.99, expectedReturnPct / 100);
  const s = Math.max(0, volatilityPct / 100);
  const sigma2 = Math.log(1 + (s * s) / ((1 + r) * (1 + r)));
  return { muLog: Math.log(1 + r) - sigma2 / 2, sigmaLog: Math.sqrt(sigma2) };
}

/**
 * Converteix una rendibilitat GEOMÈTRICA anualitzada (CAGR, p. ex. la dels últims
 * 5 anys calculada amb els valors liquidatius) a la rendibilitat ARITMÈTICA
 * esperada que fa servir el model: 1 + r = (1 + g) · e^(σ_log² / 2).
 * Sense aquesta conversió es restaria dues vegades el "volatility drag".
 * El CAPM ja dona un rendiment esperat aritmètic: no s'ha de convertir.
 */
export function arithmeticFromGeometric(geometricPct: number, volatilityPct: number): number {
  const g = Math.max(-0.99, geometricPct / 100);
  const s = Math.max(0, volatilityPct / 100);
  const sigma2 = Math.log(1 + (s * s) / ((1 + g) * (1 + g)));
  return ((1 + g) * Math.exp(sigma2 / 2) - 1) * 100;
}

/** Valor futur amb aportació inicial + mensual (final de mes) a una taxa anual en % (taxa mensual = anual / 12). */
function fv(initial: number, monthly: number, annualPct: number, years: number): number {
  const r = annualPct / 100 / 12;
  const n = years * 12;
  if (Math.abs(r) < 1e-12) return initial + monthly * n;
  const g = Math.pow(1 + r, n);
  return initial * g + monthly * (g - 1) / r;
}

/** Taxa anual (%) que, amb les mateixes aportacions, dona el valor final indicat (bisecció). */
export function equivalentRate(initial: number, monthly: number, years: number, finalValue: number): number {
  if (years <= 0 || initial + monthly <= 0) return 0;
  let lo = -99, hi = 200;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (fv(initial, monthly, mid, years) > finalValue) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}

// PRNG amb llavor (mulberry32) + Box–Muller: mateixes xifres a tot arreu.
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function percentile(sorted: Float64Array, p: number): number {
  if (!sorted.length) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx), hi = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

const cache = new Map<string, ScenarioResult>();

/** Escenaris P10 / P50 / P90 per Monte Carlo (determinista). */
export function projectScenarios(inp: ScenarioInput): ScenarioResult {
  const initial = Math.max(0, inp.initial || 0);
  const monthly = Math.max(0, inp.monthly || 0);
  const years = Math.max(0, Math.round(inp.years || 0));
  const ret = Number.isFinite(inp.expectedReturnPct) ? inp.expectedReturnPct : 0;
  const vol = Number.isFinite(inp.volatilityPct) ? Math.max(0, inp.volatilityPct) : 0;
  const key = [initial, monthly, years, ret, vol].join('|');
  const hit = cache.get(key);
  if (hit) return hit;

  const { muLog, sigmaLog } = lognormalParams(ret, vol);
  const mStep = muLog / 12, sStep = sigmaLog / Math.sqrt(12);
  const N = SCENARIO_PATHS;
  const values = new Float64Array(N).fill(initial);
  const snaps: Float64Array[] = [Float64Array.from(values)];
  const rand = mulberry32(SCENARIO_SEED);

  for (let m = 1; m <= years * 12; m++) {
    for (let i = 0; i < N; i += 2) {
      // Box–Muller; z i −z (antitètiques) per reduir el soroll
      const u1 = Math.max(rand(), 1e-12), u2 = rand();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      values[i] = values[i] * Math.exp(mStep + sStep * z) + monthly;
      if (i + 1 < N) values[i + 1] = values[i + 1] * Math.exp(mStep - sStep * z) + monthly;
    }
    if (m % 12 === 0) snaps.push(Float64Array.from(values));
  }

  const yearly: ScenarioPoint[] = snaps.map((s, year) => {
    const sorted = s.sort();
    return {
      year,
      invested: initial + monthly * 12 * year,
      p10: percentile(sorted, 0.10),
      p50: percentile(sorted, 0.50),
      p90: percentile(sorted, 0.90),
    };
  });
  const last = yearly[yearly.length - 1];
  const finals = snaps[snaps.length - 1]; // ja ordenat
  let losses = 0;
  for (let i = 0; i < finals.length; i++) if (finals[i] < last.invested - 1e-6) losses++;

  const result: ScenarioResult = {
    yearly,
    invested: last.invested,
    p10: last.p10, p50: last.p50, p90: last.p90,
    rate10: equivalentRate(initial, monthly, years, last.p10),
    rate50: equivalentRate(initial, monthly, years, last.p50),
    rate90: equivalentRate(initial, monthly, years, last.p90),
    probabilityOfLoss: years > 0 && last.invested > 0 ? losses / finals.length * 100 : 0,
    badYearReturn: (Math.exp(muLog + Z05 * sigmaLog) - 1) * 100,
    muLog, sigmaLog,
  };
  if (cache.size > 200) cache.clear();
  cache.set(key, result);
  return result;
}
