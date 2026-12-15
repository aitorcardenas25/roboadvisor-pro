'use client';

// "Des de la teva última visita": el primer que veu el client quan torna.
// El càlcul és al servidor (lib/sinceLastVisit.ts); aquí només es mostra.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { SinceLastVisit as Data } from '@/lib/sinceLastVisit';

const eur = (n: number, sign = false) => {
  const s = Math.abs(n).toLocaleString('ca-ES', { style: 'currency', currency: 'EUR' });
  return sign ? (n > 0.004 ? `+${s}` : n < -0.004 ? `−${s}` : s) : s;
};
const pct = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('ca-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`;
const day = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('ca-ES', { timeZone: 'UTC', day: 'numeric', month: 'long' });

export default function SinceLastVisit() {
  const [data, setData] = useState<Data | null>(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/client/since-last-visit', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (alive) setData(d); })
      .catch(() => {});   // és un extra: si falla, no es mostra
    return () => { alive = false; };
  }, []);

  // Primera visita (o error): no hi ha "des de l'última vegada"
  if (!data?.sinceDay) return null;
  const hasMoney = data.gain !== null && data.valueNow !== null;
  if (!hasMoney && !data.items.length) return null;
  const tone = (data.gain ?? 0) > 0.004 ? 'text-positive' : (data.gain ?? 0) < -0.004 ? 'text-negative' : 'text-ink';

  return (
    <section className="bg-surface border border-line rounded-lg p-5 mb-6" aria-labelledby="since-title">
      <h2 id="since-title" className="text-ink font-semibold text-base">Des de la teva última visita</h2>
      <p className="text-ink-muted text-xs mb-4">Vas entrar per última vegada el {day(data.sinceDay)}.</p>

      {hasMoney && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-1">
          <div>
            <p className="text-ink-muted text-xs">Guany o pèrdua dels mercats</p>
            <p className={`text-lg font-semibold tabular-nums ${tone}`}>
              {eur(data.gain!, true)}{data.gainPct !== null && <span className="text-sm font-normal"> ({pct(data.gainPct)})</span>}
            </p>
            <p className="text-ink-muted text-[11px]">No compta els diners que hi has posat.</p>
          </div>
          <div>
            <p className="text-ink-muted text-xs">Diners que hi has posat</p>
            <p className="text-ink text-lg font-semibold tabular-nums">{eur(Math.max(0, data.flow ?? 0))}</p>
          </div>
          <div>
            <p className="text-ink-muted text-xs">Valor de les inversions ara</p>
            <p className="text-ink text-lg font-semibold tabular-nums">{eur(data.valueNow!)}</p>
            <p className="text-ink-muted text-[11px]">Era {eur(data.valueThen!)} el {day(data.sinceDay)}.</p>
          </div>
        </div>
      )}

      {data.items.length > 0 && (
        <ul className={`space-y-1.5 ${hasMoney ? 'mt-4 pt-4 border-t border-line' : ''}`}>
          {data.items.map(it => (
            <li key={it.kind + it.label}>
              <Link href={it.href} className="text-sm text-accent hover:underline">{it.label} →</Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
