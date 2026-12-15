'use client';

// Correu automàtic de cada mes als clients: què rebrà cadascú i botó de prova
// (el correu de cada client arriba a l'admin, mai al client).
import { useEffect, useState } from 'react';

type Status = 'enviat' | 'ja-enviat' | 'falten-preus' | 'sense-consentiment' | 'error' | 'vista-previa';
interface Row {
  userId: string; name: string; status: Status; error?: string; sentAt: string | null;
  digest?: { value: number; flow: number; gain: number; monthReturn: number | null; date: string };
}
interface Data { month: string; enabled: boolean; window: [number, number]; results: Row[] }

const card = 'bg-surface border border-line rounded-lg p-5';
const eur = (n: number) => n.toLocaleString('ca-ES', { style: 'currency', currency: 'EUR' });
const pct = (n: number) => `${n > 0 ? '+' : ''}${n.toLocaleString('ca-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`;
const MONTHS = ['gener', 'febrer', 'març', 'abril', 'maig', 'juny', 'juliol', 'agost', 'setembre', 'octubre', 'novembre', 'desembre'];

export default function MonthlyDigestCard() {
  const [data, setData]   = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy]   = useState(false);
  const [msg, setMsg]     = useState('');

  useEffect(() => {
    fetch('/api/admin/monthly-digest', { cache: 'no-store' })
      .then(async r => { if (!r.ok) throw new Error(); return r.json(); })
      .then(setData)
      .catch(() => setError('No s\'ha pogut carregar el correu mensual.'));
  }, []);

  async function test() {
    setBusy(true); setMsg('');
    try {
      const r = await fetch('/api/admin/monthly-digest', { method: 'POST' });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'Error');
      const parts = [
        j.sent.length ? `T'han d'arribar ${j.sent.length} correus de prova (${j.sent.join(', ')}).` : 'No s\'ha enviat cap prova.',
        j.pending.length ? `Encara falten preus de final de mes per a: ${j.pending.join(', ')}.` : '',
        j.failed.length ? `Error: ${j.failed.map((f: { name: string; error?: string }) => `${f.name} (${f.error})`).join(', ')}.` : '',
      ];
      setMsg(parts.filter(Boolean).join(' '));
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Error'); }
    finally { setBusy(false); }
  }

  if (error) return <div className={card}><p className="text-negative text-sm">{error}</p></div>;
  if (!data) return null;
  const monthName = MONTHS[Number(data.month.slice(5, 7)) - 1];

  return (
    <div className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
        <div>
          <h3 className="text-ink font-semibold text-sm">Correu mensual als clients · {monthName} {data.month.slice(0, 4)}</h3>
          <p className="text-ink-muted text-xs mt-1 max-w-xl">
            {data.enabled
              ? `S'envia sol, del dia ${data.window[0]} al ${data.window[1]} de cada mes, quan ja hi ha el preu de final de mes de tots els fons del client. Un cop per client i mes.`
              : 'Apagat (MONTHLY_CLIENT_EMAIL=off a Vercel).'}
          </p>
        </div>
        <button onClick={test} disabled={busy}
          className="px-3 py-1.5 rounded-md border border-line text-sm text-ink-soft hover:text-ink disabled:opacity-50">
          {busy ? 'Enviant…' : 'Enviar-me una prova'}
        </button>
      </div>
      {msg && <p className="text-ink-soft text-xs mb-3">{msg}</p>}
      {data.results.length === 0 ? (
        <p className="text-ink-muted text-sm">Cap client té cartera activa: no s&apos;enviarà res.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-ink-muted text-xs text-left">
              <th className="py-1 pr-3 font-normal">Client</th>
              <th className="py-1 px-2 font-normal text-right">Valor</th>
              <th className="py-1 px-2 font-normal text-right">Aportacions</th>
              <th className="py-1 px-2 font-normal text-right">Guany del mes</th>
              <th className="py-1 px-2 font-normal">Estat</th>
            </tr>
          </thead>
          <tbody>
            {data.results.map(r => (
              <tr key={r.userId} className="border-t border-line text-ink-soft">
                <td className="py-2 pr-3 text-ink">{r.name}</td>
                <td className="py-2 px-2 text-right">{r.digest ? eur(r.digest.value) : '—'}</td>
                <td className="py-2 px-2 text-right">{r.digest ? eur(r.digest.flow) : '—'}</td>
                <td className={`py-2 px-2 text-right ${r.digest && r.digest.gain < 0 ? 'text-negative' : r.digest && r.digest.gain > 0 ? 'text-positive' : ''}`}>
                  {r.digest ? `${eur(r.digest.gain)}${r.digest.monthReturn !== null ? ` (${pct(r.digest.monthReturn)})` : ''}` : '—'}
                </td>
                <td className="py-2 px-2 text-xs">
                  {r.sentAt ? `Enviat el ${new Date(r.sentAt).toLocaleDateString('ca-ES')}`
                    : r.status === 'falten-preus' ? 'Falten preus de final de mes'
                    : r.status === 'error' ? `Error: ${r.error ?? ''}` : 'Pendent'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
