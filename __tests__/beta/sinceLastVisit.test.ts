import { describe, it, expect, beforeEach } from 'vitest';
import { buildSinceLastVisit } from '@/lib/sinceLastVisit';
import { getLastVisitBefore, recordActivity, __resetActivityForTests } from '@/lib/betaActivity';

const label = (p: string) => `mes ${p.slice(0, 7)}`;
const base = {
  lastVisit: '2026-12-01T18:00:00Z', sinceDay: '2026-12-01',
  then: { date: '2026-12-01', value: 10_000, invested: 9_500 },
  now:  { date: '2026-12-12', value: 10_400, invested: 9_700 },
  reports: [], notes: [], proposals: [], periodLabel: label,
};

describe('buildSinceLastVisit', () => {
  it('guany dels mercats sense comptar aportacions', () => {
    const r = buildSinceLastVisit(base);
    expect(r.flow).toBe(200);
    expect(r.gain).toBe(200);                       // 10.400 − 10.000 − 200
    expect(r.gainPct).toBeCloseTo(200 / 10_100 * 100, 2);
    expect(r.valueThen).toBe(10_000);
    expect(r.valueNow).toBe(10_400);
    expect(r.items.map(i => i.kind)).toEqual(['aportacio']);
  });

  it('novetats: només el que s\'ha enviat després de l\'última visita', () => {
    const r = buildSinceLastVisit({
      ...base,
      reports: [
        { periodStart: '2026-11-01', sentAt: '2026-12-05T10:00:00Z' },
        { periodStart: '2026-10-01', sentAt: '2026-11-03T10:00:00Z' },
        { periodStart: '2026-12-01' },                                       // no enviat
      ],
      notes: [
        { createdAt: '2026-12-06T10:00:00Z', isVisibleToClient: true },
        { createdAt: '2026-12-07T10:00:00Z', isVisibleToClient: false },     // privada
      ],
      proposals: [{ version: 2, sharedAt: '2026-12-08T10:00:00Z' }, { version: 1, sharedAt: '2026-11-01T10:00:00Z' }],
    });
    expect(r.items.map(i => i.label)).toEqual([
      'Informe mensual nou: mes 2026-11',
      'Una nota nova de l\'Aitor',
      'Versió nova de la proposta (v2)',
      'Aportacions registrades a la cartera',
    ]);
  });

  it('primera visita: res', () => {
    const r = buildSinceLastVisit({ ...base, lastVisit: null, sinceDay: null });
    expect(r.items).toEqual([]);
    expect(r.gain).toBeNull();
  });

  it('sense preus nous des de la visita: no s\'inventa cap xifra', () => {
    const r = buildSinceLastVisit({ ...base, now: { date: '2026-12-01', value: 10_000, invested: 9_500 } });
    expect(r.gain).toBeNull();
    expect(buildSinceLastVisit({ ...base, then: null }).gain).toBeNull();
  });
});

describe('getLastVisitBefore', () => {
  beforeEach(() => __resetActivityForTests());
  it('el dia anterior més recent (hora de Madrid), no la visita d\'avui', async () => {
    const now = new Date('2026-12-15T10:00:00Z');
    recordActivity('u1', 'login', new Date('2026-12-10T09:00:00Z'));
    recordActivity('u1', 'ping', new Date('2026-12-14T22:30:00Z'));   // 23:30 a Madrid, dia 14
    recordActivity('u1', 'login', new Date('2026-12-14T23:30:00Z'));  // 00:30 a Madrid, dia 15 = avui
    recordActivity('u2', 'login', new Date('2026-12-14T12:00:00Z'));
    expect(await getLastVisitBefore('u1', now)).toBe('2026-12-14T22:30:00.000Z');
    expect(await getLastVisitBefore('u3', now)).toBeNull();
  });
});
