import { describe, it, expect, beforeEach } from 'vitest';
import { saveFeedback, listFeedback, summarizeFeedback, cleanPage, __resetFeedbackForTests, type FeedbackRow } from '@/lib/betaFeedback';

const row = (userId: string, rating: number, willingToPay: FeedbackRow['willingToPay'], createdAt: string): FeedbackRow =>
  ({ id: `${userId}-${createdAt}`, userId, rating, useful: null, confusing: null, willingToPay, page: null, createdAt });

describe('cleanPage', () => {
  it('només guarda rutes del portal, sense paràmetres', () => {
    expect(cleanPage('/client/cartera?tab=posicions')).toBe('/client/cartera');
    expect(cleanPage('/client/finances#x')).toBe('/client/finances');
    expect(cleanPage('/admin')).toBeNull();
    expect(cleanPage('https://mal.com/client')).toBeNull();
    expect(cleanPage(null)).toBeNull();
  });
});

describe('saveFeedback / listFeedback (sense BD)', () => {
  beforeEach(() => __resetFeedbackForTests());
  it('desa la puntuació, retalla espais i deixa a null els textos buits', async () => {
    const r = await saveFeedback({ userId: 'u1', rating: 4, useful: '  veure-ho tot junt ', confusing: '   ', page: '/client/patrimoni' });
    expect(r).not.toBeNull();
    const all = await listFeedback();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ userId: 'u1', rating: 4, useful: 'veure-ho tot junt', confusing: null, willingToPay: null, page: '/client/patrimoni' });
  });
  it('retorna les més recents primer', async () => {
    await saveFeedback({ userId: 'u1', rating: 3 }, new Date('2026-12-01T10:00:00Z'));
    await saveFeedback({ userId: 'u2', rating: 5 }, new Date('2026-12-03T10:00:00Z'));
    expect((await listFeedback()).map(r => r.userId)).toEqual(['u2', 'u1']);
  });
});

describe('summarizeFeedback', () => {
  it('sense opinions no inventa mitjanes', () => {
    const s = summarizeFeedback([]);
    expect(s.count).toBe(0);
    expect(s.avgRating).toBeNull();
    expect(s.payShare).toBeNull();
  });
  it('mitjana amb un decimal i disposició a pagar amb la darrera resposta de cada client', () => {
    const s = summarizeFeedback([
      row('a', 4, 'no',      '2026-12-01T10:00:00Z'),
      row('a', 5, 'fins-10', '2026-12-03T10:00:00Z'),   // l'a canvia d'opinió: compta aquesta
      row('b', 2, 'no-ho-se','2026-12-02T10:00:00Z'),
      row('c', 4, null,      '2026-12-02T10:00:00Z'),   // no contesta la pregunta de pagar
    ]);
    expect(s.count).toBe(4);
    expect(s.clients).toBe(3);
    expect(s.avgRating).toBe(3.8);
    expect(s.ratings).toEqual({ 1: 0, 2: 1, 3: 0, 4: 2, 5: 1 });
    expect(s.willingToPay).toEqual({ 'no': 0, 'fins-5': 0, 'fins-10': 1, 'mes-10': 0, 'no-ho-se': 1 });
    expect(s.payShare).toBe(50);
  });
});
