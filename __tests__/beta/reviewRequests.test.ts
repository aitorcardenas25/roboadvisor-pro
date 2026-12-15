import { describe, it, expect, beforeEach } from 'vitest';
import {
  availableDates, dateIssue, dateLabel, madridToday, isOpen,
  saveReviewRequest, listReviewRequests, setReviewStatus, __resetReviewRequestsForTests,
} from '@/lib/reviewRequests';

// Dimarts 15/12/2026 a les 15:30 (hora de Madrid)
const NOW = new Date('2026-12-15T14:30:00Z');

describe('dates de la cita', () => {
  it('el dia d\'avui és el de Madrid, no l\'UTC', () => {
    expect(madridToday(new Date('2026-12-15T23:30:00Z'))).toBe('2026-12-16');
  });

  it('el primer dia possible és d\'aquí a 3 dies i només de dilluns a divendres', () => {
    const d = availableDates(NOW);
    expect(d[0]).toBe('2026-12-18');                       // divendres (15 + 3)
    expect(d[1]).toBe('2026-12-21');                       // salta el cap de setmana
    expect(d.every(x => { const w = new Date(`${x}T12:00:00Z`).getUTCDay(); return w >= 1 && w <= 5; })).toBe(true);
    expect(d.at(-1)! <= '2027-01-14').toBe(true);          // màxim 30 dies
  });

  it('rebutja dies massa propers, de cap de setmana, massa llunyans o mal escrits', () => {
    expect(dateIssue('2026-12-17', NOW)).toMatch(/3 dies/);
    expect(dateIssue('2026-12-15', NOW)).toMatch(/3 dies/);
    expect(dateIssue('2026-12-19', NOW)).toMatch(/dilluns a divendres/);
    expect(dateIssue('2027-02-01', NOW)).toMatch(/30 dies/);
    expect(dateIssue('2026-02-30', NOW)).toMatch(/no és vàlida/);
    expect(dateIssue('18/12/2026', NOW)).toMatch(/no és vàlida/);
    expect(dateIssue('2026-12-18', NOW)).toBeNull();
  });

  it('escriu el dia de la setmana en català', () => {
    expect(dateLabel('2026-12-22')).toBe('dimarts 22/12/2026');
  });
});

describe('desar i llistar (sense BD)', () => {
  beforeEach(() => __resetReviewRequestsForTests());

  it('una revisió de tota la cartera no guarda cap fons', async () => {
    const r = await saveReviewRequest({ userId: 'u1', scope: 'cartera', isin: 'IE00B4L5Y983', fundName: 'X', preferredDate: '2026-12-18', slot: 'tarda', contactMode: 'telefon', message: '  ' }, NOW);
    expect(r).toMatchObject({ scope: 'cartera', isin: null, fundName: null, message: null, status: 'nova' });
  });

  it('llista per client, les més recents primer, i canvia l\'estat', async () => {
    await saveReviewRequest({ userId: 'u1', scope: 'fons', isin: 'IE00B4L5Y983', fundName: 'iShares', preferredDate: '2026-12-18', slot: 'mati', contactMode: 'presencial' }, new Date('2026-12-15T10:00:00Z'));
    const b = await saveReviewRequest({ userId: 'u1', scope: 'cartera', preferredDate: '2026-12-21', slot: 'vespre', contactMode: 'videotrucada' }, new Date('2026-12-15T11:00:00Z'));
    await saveReviewRequest({ userId: 'u2', scope: 'cartera', preferredDate: '2026-12-21', slot: 'vespre', contactMode: 'videotrucada' }, NOW);
    const mine = await listReviewRequests('u1');
    expect(mine.map(r => r.scope)).toEqual(['cartera', 'fons']);
    expect((await listReviewRequests()).length).toBe(3);

    const done = await setReviewStatus(b!.id, 'feta');
    expect(done?.status).toBe('feta');
    expect((await listReviewRequests('u1')).filter(isOpen)).toHaveLength(1);
    expect(await setReviewStatus('no-existeix', 'feta')).toBeNull();
  });
});
