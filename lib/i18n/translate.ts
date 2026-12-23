/**
 * Traductor català → castellà per al botó CA | ES del portal del client.
 * Funció pura (sense DOM) perquè es pugui provar amb tests.
 */
import { ES_PAIRS, ES_WORDS } from './es';

export type Lang = 'ca' | 'es';

/** Normalitza com es compara: apòstrof tipogràfic → recte, espais seguits → un. */
export function normalize(s: string): string {
  return s.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
}

const EXACT = new Map<string, string>();
const TEMPLATES: { re: RegExp; slots: number[]; es: string }[] = [];

for (const [ca, es] of ES_PAIRS) {
  const key = normalize(ca);
  if (/\{\d\}/.test(key)) {
    const slots: number[] = [];
    const pattern = key
      .split(/(\{\d\})/)
      .map(part => {
        const m = /^\{(\d)\}$/.exec(part);
        if (m) { slots.push(Number(m[1])); return '(.+?)'; }
        return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .join('');
    TEMPLATES.push({ re: new RegExp(`^${pattern}$`), slots, es });
  } else {
    EXACT.set(key, es);
  }
}

// Plantilles més concretes primer: «L'estalvi passa de {0} a {1}.» abans que «{0} de {1}».
TEMPLATES.sort((a, b) => b.re.source.replace(/\(\.\+\?\)/g, '').length - a.re.source.replace(/\(\.\+\?\)/g, '').length);

function translateWords(s: string): string {
  let out = s;
  for (const [re, es] of ES_WORDS) out = out.replace(re, es);
  return out;
}

function translateCore(text: string, depth: number): string {
  const exact = EXACT.get(text);
  if (exact !== undefined) return exact;
  if (depth < 2) {
    for (const t of TEMPLATES) {
      const m = t.re.exec(text);
      if (!m) continue;
      let out = t.es;
      t.slots.forEach((slot, i) => {
        const value = translateCore(m[i + 1], depth + 1);
        out = out.split(`{${slot}}`).join(value);
      });
      return out;
    }
  }
  return translateWords(text);
}

/**
 * Tradueix un text de la pàgina al castellà. Conserva els espais del principi
 * i del final (React separa «Tens », «3» i « fons» en nodes diferents).
 * Si no és al diccionari, el retorna igual (només amb els mesos traduïts).
 */
export function toSpanish(raw: string): string {
  const key = normalize(raw);
  if (!key || !/[A-Za-zÀ-ÿ]/.test(key)) return raw;
  let translated = translateCore(key, 0);
  if (translated === key) {
    // Textos fets de diverses frases unides (p. ex. 'Frase 1. ' + 'Frase 2.'):
    // es tradueix frase a frase.
    const parts = key.split(/(?<=[.!?:])\s+/);
    if (parts.length > 1) {
      // Agafa el tros més llarg de frases seguides que sigui al diccionari.
      const out: string[] = [];
      for (let i = 0; i < parts.length;) {
        let j = parts.length;
        let hit: string | null = null;
        for (; j > i; j--) {
          const chunk = parts.slice(i, j).join(' ');
          const t = translateCore(chunk, 0);
          if (t !== chunk || j === i + 1) { hit = t; break; }
        }
        out.push(hit ?? parts[i]);
        i = j;
      }
      translated = out.join(' ');
    }
  }
  if (translated === key) return raw;
  const lead = /^\s*/.exec(raw)?.[0] ?? '';
  const trail = /\s*$/.exec(raw)?.[0] ?? '';
  return lead + translated + trail;
}
