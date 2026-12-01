'use client';

// Drets RGPD des del portal: descarregar les dades (art. 15 i 20) i demanar-ne
// l'eliminació (art. 17). L'eliminació no és automàtica: l'assessor la revisa.
import { useState } from 'react';

const card = 'bg-surface border border-line rounded-xl p-5';

export default function MyDataCard() {
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason]         = useState('');
  const [state, setState]           = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [notified, setNotified]     = useState(true);
  const [contact, setContact]       = useState<string | null>(null);

  async function requestDeletion() {
    setState('sending');
    try {
      const r = await fetch('/api/client/data/deletion', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reason.trim() ? { reason: reason.trim() } : {}),
      });
      if (!r.ok) throw new Error();
      const j = await r.json();
      setNotified(Boolean(j.notified));
      if (typeof j.contact === 'string') setContact(j.contact);
      setState('sent');
      setConfirming(false);
    } catch {
      setState('error');
    }
  }

  return (
    <section className={card} aria-labelledby="my-data-title">
      <h2 id="my-data-title" className="text-ink-soft text-xs mb-3">Les teves dades</h2>
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        <a href="/api/client/data" download
          className="inline-block text-center px-4 py-2 rounded-lg bg-subtle text-ink text-sm hover:bg-subtle-strong">
          Descarregar les meves dades (JSON)
        </a>
        {state !== 'sent' && !confirming && (
          <button type="button" onClick={() => setConfirming(true)}
            className="px-4 py-2 rounded-lg text-negative/80 text-sm hover:bg-negative/10 border border-negative/20">
            Demanar que s&apos;esborrin les meves dades
          </button>
        )}
      </div>

      {confirming && (
        <div className="mt-4 space-y-3">
          <p className="text-ink-soft text-sm">
            L&apos;Aitor rebrà la sol·licitud i et respondrà en un termini màxim d&apos;un mes. Si alguna llei obliga
            a conservar part de les dades, t&apos;ho explicarà. Un cop esborrades, no es poden recuperar.
          </p>
          <label className="block">
            <span className="text-ink-muted text-xs">Motiu (opcional)</span>
            <textarea maxLength={500} rows={2} value={reason} onChange={e => setReason(e.target.value)}
              className="w-full bg-subtle border border-line rounded-lg px-3 py-2 text-ink text-sm focus:outline-none focus:border-accent/60" />
          </label>
          <div className="flex gap-3">
            <button type="button" onClick={requestDeletion} disabled={state === 'sending'}
              className="px-4 py-2 rounded-lg bg-negative/80 text-ink text-sm font-semibold disabled:opacity-50">
              {state === 'sending' ? 'Enviant…' : 'Confirmar la sol·licitud'}
            </button>
            <button type="button" onClick={() => { setConfirming(false); setState('idle'); }}
              className="px-4 py-2 rounded-lg bg-subtle text-ink-soft text-sm hover:bg-subtle-strong">Cancel·lar</button>
          </div>
        </div>
      )}

      {state === 'sent' && (
        <p className="text-positive/80 text-sm mt-3" role="status">
          Sol·licitud registrada. Et respondrem en un termini màxim d&apos;un mes.
          {!notified && (contact
            ? <> Si no tens resposta, escriu a <a className="underline" href={`mailto:${contact}`}>{contact}</a>.</>
            : <> Si no tens resposta, escriu a l&apos;adreça de la <a className="underline" href="/privacitat">política de privacitat</a>.</>)}
        </p>
      )}
      {state === 'error' && (
        <p className="text-negative text-sm mt-3" role="alert">
          No s&apos;ha pogut enviar. Escriu a l&apos;adreça de contacte de la <a className="underline" href="/privacitat">política de privacitat</a>.
        </p>
      )}
    </section>
  );
}
