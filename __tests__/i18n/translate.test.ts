import { describe, it, expect } from 'vitest';
import { toSpanish, normalize } from '@/lib/i18n/translate';
import { ES_PAIRS } from '@/lib/i18n/es';

describe('toSpanish (botó CA | ES)', () => {
  it('tradueix un text exacte del diccionari', () => {
    expect(toSpanish('Les meves finances')).toBe('Mis finanzas');
    expect(toSpanish('Patrimoni')).toBe('Patrimonio');
  });

  it("accepta l'apòstrof tipogràfic i conserva els espais dels extrems", () => {
    expect(toSpanish('Fons d’emergència')).toBe('Fondo de emergencia');
    expect(toSpanish(' Tens ')).toBe(' Tienes ');
  });

  it('omple les plantilles amb {n} i tradueix el que hi va a dins', () => {
    expect(toSpanish('Hola, Pol')).toBe('Hola, Pol');
    expect(toSpanish('fa 5 min')).toBe('hace 5 min');
    expect(toSpanish('Tens 2 revisions demanades')).toBe('Tienes 2 revisiones pedidas');
    expect(toSpanish('Retallar 120 € al mes')).toBe('Recortar 120 € al mes');
  });

  it('tradueix els mesos de les dates en català', () => {
    expect(toSpanish('23 de desembre de 2026')).toBe('23 de diciembre de 2026');
    expect(toSpanish("1 d’abril de 2025")).toBe('1 de abril de 2025');
    expect(toSpanish('15 de març de 2026')).toBe('15 de marzo de 2026');
  });

  it('deixa igual el que no és al diccionari, els números i els noms propis', () => {
    expect(toSpanish('1.234,56 €')).toBe('1.234,56 €');
    expect(toSpanish('Vanguard Global Stock Index')).toBe('Vanguard Global Stock Index');
    expect(toSpanish('')).toBe('');
  });

  it('cap clau del diccionari surt repetida amb traduccions diferents', () => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const [ca, es] of ES_PAIRS) {
      const k = normalize(ca);
      if (seen.has(k) && seen.get(k) !== es) clashes.push(k);
      seen.set(k, es);
    }
    expect(clashes).toEqual([]);
  });
});

describe('toSpanish amb frases unides', () => {
  it('tradueix frase a frase un text fet de dues cadenes concatenades', () => {
    expect(toSpanish('Omple la plantilla Excel amb els teus ingressos, despeses, estalvis i objectius (uns 15 minuts). Si ja tens fons o ETF, hi afegeixes també què tens i on. Si una dada no la saps, deixa-la en blanc.'))
      .toBe('Rellena la plantilla Excel con tus ingresos, gastos, ahorros y objetivos (unos 15 minutos). Si ya tienes fondos o ETF, añade también qué tienes y dónde. Si no sabes un dato, déjalo en blanco.');
  });
});
