// lib/reviewRules.ts — part pura de les sol·licituds de revisió (també per al navegador).
// Persistència a lib/reviewRequests.ts.
// Sol·licituds de revisió del portal del client (petició de l'Aitor, 2026-12-15).
// El client demana que l'Aitor revisi tota la cartera o un fons concret i tria
// un dia i una franja, com a mínim 3 dies després d'avui. L'app només avisa
// l'Aitor per correu: és ell qui contacta el client per confirmar la cita.
// No hi ha cap correu ni WhatsApp automàtic al client.

/** Dies naturals mínims entre avui i la cita (temps per preparar la revisió). */
export const MIN_DAYS_AHEAD = 3;
/** Fins a quants dies endavant es pot triar. */
export const MAX_DAYS_AHEAD = 30;
/** Dies de la setmana amb cites (0 = diumenge … 6 = dissabte): de dilluns a divendres. */
export const MEETING_WEEKDAYS = [1, 2, 3, 4, 5];
/** Sol·licituds obertes (noves o en curs) que pot tenir alhora un client. */
export const MAX_OPEN_PER_CLIENT = 2;

export const SLOTS = ['mati', 'tarda', 'vespre'] as const;
export type Slot = typeof SLOTS[number];
export const SLOT_LABEL: Record<Slot, string> = {
  mati:   'Matí (9 a 14 h)',
  tarda:  'Tarda (15 a 19 h)',
  vespre: 'Vespre (19 a 21 h)',
};

export const CONTACT_MODES = ['presencial', 'videotrucada', 'telefon'] as const;
export type ContactMode = typeof CONTACT_MODES[number];
export const CONTACT_LABEL: Record<ContactMode, string> = {
  presencial:   'En persona',
  videotrucada: 'Videotrucada',
  telefon:      'Trucada',
};

export const STATUSES = ['nova', 'contactat', 'feta', 'cancellada'] as const;
export type ReviewStatus = typeof STATUSES[number];
export const STATUS_LABEL: Record<ReviewStatus, string> = {
  nova:       'Nova',
  contactat:  'Cita acordada',
  feta:       'Feta',
  cancellada: 'Cancel·lada',
};
const OPEN: ReviewStatus[] = ['nova', 'contactat'];

export type ReviewScope = 'cartera' | 'fons';

export interface ReviewRequest {
  id:            string;
  userId:        string;
  scope:         ReviewScope;
  isin:          string | null;     // només si scope = 'fons'
  fundName:      string | null;
  preferredDate: string;            // aaaa-mm-dd
  slot:          Slot;
  contactMode:   ContactMode;
  message:       string | null;
  status:        ReviewStatus;
  createdAt:     string;
  updatedAt:     string;
}

// ── Dates (pur) ─────────────────────────────────────────────────────────────

/** Data d'avui a Madrid (aaaa-mm-dd): el client i l'Aitor hi viuen. */
export function madridToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}
const weekday = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();

/** Dies que es poden triar: de avui + 3 a avui + 30, només dies laborables. */
export function availableDates(now: Date = new Date()): string[] {
  const today = madridToday(now);
  const out: string[] = [];
  for (let d = MIN_DAYS_AHEAD; d <= MAX_DAYS_AHEAD; d++) {
    const iso = addDays(today, d);
    if (MEETING_WEEKDAYS.includes(weekday(iso))) out.push(iso);
  }
  return out;
}

/** Motiu pel qual la data no es pot triar, o null si és vàlida. */
export function dateIssue(date: string, now: Date = new Date()): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T12:00:00Z`)) || addDays(date, 0) !== date) return 'La data no és vàlida.';
  const today = madridToday(now);
  if (date < addDays(today, MIN_DAYS_AHEAD)) return `Tria un dia com a mínim ${MIN_DAYS_AHEAD} dies després d'avui: cal temps per preparar la revisió.`;
  if (date > addDays(today, MAX_DAYS_AHEAD)) return `Tria un dia dins dels pròxims ${MAX_DAYS_AHEAD} dies.`;
  if (!MEETING_WEEKDAYS.includes(weekday(date))) return 'Tria un dia de dilluns a divendres.';
  return null;
}

const DAYS = ['diumenge', 'dilluns', 'dimarts', 'dimecres', 'dijous', 'divendres', 'dissabte'];
/** «dimarts 22/12/2026» */
export function dateLabel(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${DAYS[weekday(iso)]} ${d}/${m}/${y}`;
}

export function isOpen(r: Pick<ReviewRequest, 'status'>): boolean { return OPEN.includes(r.status); }
