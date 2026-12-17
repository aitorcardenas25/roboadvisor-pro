// Tests dels càlculs que fan servir les publicacions d'Instagram (contingut/lib).
import { describe, it, expect } from 'vitest';
import { caigudaMaxima, capitalAmbComissio, tram } from '../../contingut/lib/series.mjs';
import { revisarText } from '../../contingut/lib/revisio.mjs';

const d = (s: string) => new Date(s + 'T12:00:00Z');
const serie = [
  { d: d('2020-01-01'), v: 100 },
  { d: d('2020-02-01'), v: 120 },
  { d: d('2020-03-01'), v: 80 },
  { d: d('2020-04-01'), v: 110 },
  { d: d('2020-05-01'), v: 125 },
];

describe('caigudaMaxima (drawdown)', () => {
  it('mesura del pic al mínim i troba la recuperació', () => {
    const c = caigudaMaxima(serie);
    expect(c.pct).toBeCloseTo(80 / 120 - 1, 10);
    expect(c.pic.v).toBe(120);
    expect(c.fons.v).toBe(80);
    expect(c.recuperat?.v).toBe(125);
  });
  it('sense caigudes retorna 0', () => {
    expect(caigudaMaxima([{ d: d('2020-01-01'), v: 1 }, { d: d('2020-02-01'), v: 2 }]).pct).toBe(0);
  });
  it('tram filtra per dates inclusives', () => {
    expect(tram(serie, '2020-02-01', '2020-04-01')).toHaveLength(3);
  });
});

describe('capitalAmbComissio (interès compost)', () => {
  it('sense rendiment ni comissió, el capital és el que s\'aporta', () => {
    const r = capitalAmbComissio({ aportacioMensual: 100, anys: 2, rendimentAnual: 0, comissioAnual: 0 });
    expect(r.final).toBeCloseTo(2400, 6);
    expect(r.aportat).toBe(2400);
  });
  it('una aportació única creix com (1+r)^n', () => {
    const r = capitalAmbComissio({ aportacioMensual: 0, inicial: 1000, anys: 10, rendimentAnual: 0.05, comissioAnual: 0 });
    expect(r.final).toBeCloseTo(1000 * 1.05 ** 10, 6);
  });
  it('més comissió sempre dona menys capital', () => {
    const base = { aportacioMensual: 200, anys: 30, rendimentAnual: 0.06 };
    expect(capitalAmbComissio({ ...base, comissioAnual: 0.018 }).final)
      .toBeLessThan(capitalAmbComissio({ ...base, comissioAnual: 0.002 }).final);
  });
});

describe('revisarText (línies vermelles)', () => {
  const avis = "Contingut educatiu. No és una recomanació d'inversió.";
  it('un text educatiu amb avís passa net', () => {
    expect(revisarText(`El fons d'emergència va primer. ${avis}`)).toEqual([]);
  });
  it('detecta recomanacions, promeses i falta d\'avís', () => {
    expect(revisarText('Et recomano aquest fons')).toHaveLength(2);
    expect(revisarText(`Rendiment garantit. ${avis}`)).toHaveLength(1);
  });
});
