// lib/sinceLastVisit.ts
// "Des de la teva última visita": què ha canviat des de l'últim dia que el
// client va entrar al portal. Només descriu dades seves (cap recomanació).
// La part de càlcul és pura (testable); la ruta /api/client/since-last-visit
// hi posa les dades.
import type { ValuationPoint } from './portfolioValuation';

export interface SinceItem { kind: 'informe' | 'nota' | 'proposta' | 'aportacio'; label: string; href: string }

export interface SinceLastVisit {
  /** Moment de l'última visita (ISO), null si és la primera */
  lastVisit:  string | null;
  /** Dia de l'última visita (aaaa-mm-dd, Madrid) */
  sinceDay:   string | null;
  /** Valor de les inversions aquell dia i ara (últim VL) */
  valueThen:  number | null;
  valueNow:   number | null;
  priceDate:  string | null;
  /** Aportacions netes entre les dues dates */
  flow:       number | null;
  /** Guany o pèrdua dels mercats (sense comptar aportacions) */
  gain:       number | null;
  gainPct:    number | null;
  items:      SinceItem[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface SinceInput {
  lastVisit: string | null;
  sinceDay:  string | null;
  then:      ValuationPoint | null;
  now:       ValuationPoint | null;
  reports:   { periodStart: string; sentAt?: string }[];
  notes:     { createdAt: string; isVisibleToClient: boolean }[];
  proposals: { version: number; sharedAt?: string }[];
  periodLabel: (periodStart: string) => string;
}

export function buildSinceLastVisit(i: SinceInput): SinceLastVisit {
  const empty: SinceLastVisit = {
    lastVisit: i.lastVisit, sinceDay: i.sinceDay, valueThen: null, valueNow: null, priceDate: null,
    flow: null, gain: null, gainPct: null, items: [],
  };
  if (!i.lastVisit || !i.sinceDay) return empty;
  const after = (iso?: string) => !!iso && iso > i.lastVisit!;

  const items: SinceItem[] = [];
  for (const r of i.reports.filter(r => after(r.sentAt)).sort((a, b) => b.periodStart.localeCompare(a.periodStart))) {
    items.push({ kind: 'informe', label: `Informe mensual nou: ${i.periodLabel(r.periodStart)}`, href: '/client/cartera?tab=informes' });
  }
  const notes = i.notes.filter(n => n.isVisibleToClient && after(n.createdAt)).length;
  if (notes) items.push({ kind: 'nota', label: notes === 1 ? 'Una nota nova de l\'Aitor' : `${notes} notes noves de l'Aitor`, href: '/client/cartera?tab=notes' });
  const prop = i.proposals.filter(p => after(p.sharedAt)).sort((a, b) => b.version - a.version)[0];
  if (prop) items.push({ kind: 'proposta', label: `Versió nova de la proposta (v${prop.version})`, href: '/client/informe-inicial' });

  if (!i.then || !i.now || i.now.date <= i.sinceDay) return { ...empty, items };
  const flow = round2(i.now.invested - i.then.invested);
  const gain = round2(i.now.value - i.then.value - flow);
  // Mateixa base que el Modified Dietz: valor inicial + mitja aportació
  const base = i.then.value + flow / 2;
  if (flow > 0.005) items.push({ kind: 'aportacio', label: 'Aportacions registrades a la cartera', href: '/client/cartera?tab=moviments' });
  return {
    ...empty, items,
    valueThen: round2(i.then.value), valueNow: round2(i.now.value), priceDate: i.now.date,
    flow, gain, gainPct: base > 0 ? round2(gain / base * 100) : null,
  };
}
