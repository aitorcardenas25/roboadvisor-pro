import { describe, it, expect } from 'vitest';
import {
  buildMonthlyDigest, monthEndPricesReady, previousMonth, lastDayOf, inDigestWindow, monthlyDigestEnabled, alMonth, deMonth,
} from '@/lib/monthlyDigest';
import { monthlyDigestEmail } from '@/lib/emails';

// Sèrie mensual: 1.000 € el 15/10, +200 € el novembre, valor final de novembre 1.250 €
const pts = [
  { date: '2026-10-15', value: 1000, invested: 1000 },
  { date: '2026-10-31', value: 1020, invested: 1000 },
  { date: '2026-11-30', value: 1250, invested: 1200 },
  { date: '2026-12-11', value: 1240, invested: 1200 },
];

describe('buildMonthlyDigest', () => {
  it('mes complet: valor, aportacions i guany sense comptar aportacions (Modified Dietz)', () => {
    const d = buildMonthlyDigest(pts, '2026-11')!;
    expect(d.date).toBe('2026-11-30');
    expect(d.value).toBe(1250);
    expect(d.flow).toBe(200);
    expect(d.gain).toBe(30);                      // 1250 − 1020 − 200
    expect(d.monthReturn).toBeCloseTo(30 / (1020 + 100) * 100, 2);
    expect(d.totalGain).toBe(50);
    expect(d.totalReturn).toBeCloseTo(4.17, 2);
  });

  it('primer mes de la cartera: sense % del mes, aportació = tot el que s\'hi ha posat', () => {
    // Compra el 15/10 i punt de final de mes el 31/10: l'aportació d'octubre són els 1.000 €
    const d = buildMonthlyDigest(pts.slice(0, 2), '2026-10')!;
    expect(d.flow).toBe(1000);
    expect(d.gain).toBe(20);
    expect(d.monthReturn).toBeNull();
    const only = buildMonthlyDigest([{ date: '2026-10-31', value: 1010, invested: 1000 }], '2026-10')!;
    expect(only.monthReturn).toBeNull();
    expect(only.flow).toBe(1000);
    expect(only.gain).toBe(10);
  });

  it('si falta el final del mes anterior, no es dona un resultat de dos mesos com si fos d\'un', () => {
    expect(buildMonthlyDigest([
      { date: '2026-08-31', value: 1000, invested: 1000 }, { date: '2026-10-31', value: 1200, invested: 1000 },
    ], '2026-10')).toBeNull();
  });

  it('sense el preu de final de mes (o mes sense cartera) no hi ha resum', () => {
    expect(buildMonthlyDigest(pts, '2026-12')).toBeNull();     // l'11/12 no és final de mes
    expect(buildMonthlyDigest(pts, '2026-09')).toBeNull();
    expect(buildMonthlyDigest([], '2026-11')).toBeNull();
  });
});

describe('monthEndPricesReady', () => {
  const hs = [{ id: 'h', assetIsin: 'IE00X', assetName: 'Fons', quantity: 10, avgEntryPrice: 10, createdAt: '2026-01-10' }];
  const txs = [{ holdingId: 'h', operationType: 'buy', date: '2026-01-10', quantity: 10, totalEur: 100, commission: 0 }];
  const nav = (date: string) => ({ isin: 'IE00X', date, nav: 11, currency: 'EUR' });
  it('cal un VL dels últims dies del mes per a cada fons que es tenia', () => {
    expect(monthEndPricesReady(hs, txs, [nav('2026-11-27')], '2026-11')).toBe(true);    // divendres
    // Només el del 15/11 i el del 4/12: la valoració acceptaria el del 15/11, el correu no
    expect(monthEndPricesReady(hs, txs, [nav('2026-11-15'), nav('2026-12-04')], '2026-11')).toBe(false);
  });
  it('un fons venut abans de final de mes no compta', () => {
    const sold = [...txs, { holdingId: 'h', operationType: 'sell', date: '2026-11-10', quantity: 10, totalEur: 110, commission: 0 }];
    expect(monthEndPricesReady([{ ...hs[0], quantity: 0 }], sold, [], '2026-11')).toBe(true);
  });
});

describe('dates i interruptor', () => {
  it('mes anterior i últim dia', () => {
    expect(previousMonth('2027-01-05')).toBe('2026-12');
    expect(previousMonth('2026-12-15')).toBe('2026-11');
    expect(lastDayOf('2027-02')).toBe('2027-02-28');
  });
  it('només del 5 al 15', () => {
    expect(inDigestWindow('2027-01-04')).toBe(false);
    expect(inDigestWindow('2027-01-05')).toBe(true);
    expect(inDigestWindow('2027-01-15')).toBe(true);
    expect(inDigestWindow('2027-01-16')).toBe(false);
  });
  it('encès per defecte; MONTHLY_CLIENT_EMAIL=off l\'apaga', () => {
    expect(monthlyDigestEnabled({})).toBe(true);
    expect(monthlyDigestEnabled({ MONTHLY_CLIENT_EMAIL: 'off' })).toBe(false);
    expect(monthlyDigestEnabled({ MONTHLY_CLIENT_EMAIL: 'false' })).toBe(false);
  });
  it('preposicions dels mesos en català', () => {
    expect(alMonth('2026-12')).toBe('al desembre');
    expect(alMonth('2027-04')).toBe('a l\'abril');
    expect(deMonth('2026-10')).toBe('d\'octubre');
    expect(deMonth('2026-11')).toBe('de novembre');
  });
});

describe('monthlyDigestEmail', () => {
  it('xifres en format català, enllaç al portal i avís de no recomanació', () => {
    const d = buildMonthlyDigest(pts, '2026-11')!;
    const { subject, html } = monthlyDigestEmail('Pol Pous', d, 'polpous');
    expect(subject).toBe('Com ha anat la teva cartera al novembre');
    expect(html).toContain('Hola, Pol');
    expect(html).toContain('1.250,00 €');
    expect(html).toContain('+30,00 €');
    expect(html).toContain('callbackUrl=%2Fclient%2Fpatrimoni');
    expect(html).toContain('no una recomanació');
    expect(html).not.toContain('Un mes en negatiu');
  });
  it('mes en negatiu: frase de calma, sense consell', () => {
    const neg = buildMonthlyDigest([
      { date: '2026-10-31', value: 1000, invested: 1000 }, { date: '2026-11-30', value: 950, invested: 1000 },
    ], '2026-11')!;
    const { html } = monthlyDigestEmail('Marc', neg);
    expect(html).toContain('−50,00 €');
    expect(html).toContain('Un mes en negatiu és normal');
  });
});

