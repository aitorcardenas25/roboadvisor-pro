'use client';

// Botó "Dóna'ns la teva opinió" del portal del client (beta).
// Un botó petit fix a baix a la dreta obre un formulari curt: puntuació 1-5,
// què és útil, què costa d'entendre i si hi pagaria. La pàgina on és el client
// s'envia sola. Només el veuen els clients (no l'admin ni la vista del client).
import { useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { usePathname } from 'next/navigation';
import { usePreview } from '@/components/client/ClientPreview';

const RATING_HINT: Record<number, string> = { 1: 'Gens útil', 2: 'Poc útil', 3: 'Normal', 4: 'Útil', 5: 'Molt útil' };
const PAY_OPTIONS: { value: string; label: string }[] = [
  { value: 'no',       label: 'No hi pagaria' },
  { value: 'fins-5',   label: 'Sí, fins a 5 € al mes' },
  { value: 'fins-10',  label: 'Sí, fins a 10 € al mes' },
  { value: 'mes-10',   label: 'Sí, més de 10 € al mes' },
  { value: 'no-ho-se', label: 'Encara no ho sé' },
];

export default function FeedbackButton() {
  const { data: session, status } = useSession();
  const role = (session?.user as { role?: string } | undefined)?.role;
  const preview = usePreview();
  const pathname = usePathname();

  const [open, setOpen]         = useState(false);
  const [rating, setRating]     = useState<number | null>(null);
  const [useful, setUseful]     = useState('');
  const [confusing, setConfusing] = useState('');
  const [pay, setPay]           = useState<string | null>(null);
  const [sending, setSending]   = useState(false);
  const [error, setError]       = useState('');
  const [sent, setSent]         = useState(false);
  const firstRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    firstRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (status !== 'authenticated' || role !== 'client' || preview) return null;

  function reset() {
    setRating(null); setUseful(''); setConfusing(''); setPay(null); setError(''); setSent(false);
  }

  async function send() {
    if (!rating) { setError('Tria una puntuació de l\'1 al 5.'); return; }
    setSending(true); setError('');
    try {
      const r = await fetch('/api/client/feedback', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rating, useful, confusing, willingToPay: pay, page: pathname }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? 'No s\'ha pogut enviar.');
      setSent(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No s\'ha pogut enviar.');
    } finally {
      setSending(false);
    }
  }

  const field = 'w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent';

  return (
    <div className="theme-client print:hidden">
      {/* Espai al final de la pàgina perquè el botó fix no tapi l'últim contingut. */}
      <div className="h-16" aria-hidden="true" />
      <button type="button" onClick={() => { reset(); setOpen(true); }}
        className="fixed bottom-4 right-4 z-40 rounded-full border border-line bg-surface px-4 py-2 text-sm font-medium text-accent shadow-sm hover:border-accent">
        Dóna&apos;ns la teva opinió
      </button>

      {open && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog" aria-modal="true" aria-labelledby="feedback-title"
          onClick={e => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="bg-surface border border-line sm:rounded-xl w-full sm:max-w-lg max-h-[92vh] overflow-y-auto p-5 sm:p-6">
            {sent ? (
              <div>
                <h2 id="feedback-title" className="text-ink font-bold text-lg mb-2">Gràcies</h2>
                <p className="text-ink-soft text-sm">Hem rebut la teva opinió. La llegirem amb calma i ens ajudarà a millorar Factor OTC.</p>
                <button type="button" ref={firstRef} onClick={() => setOpen(false)}
                  className="mt-5 px-5 py-2 rounded-lg bg-accent text-accent-ink font-semibold text-sm">Tancar</button>
              </div>
            ) : (
              <form onSubmit={e => { e.preventDefault(); send(); }}>
                <h2 id="feedback-title" className="text-ink font-bold text-lg mb-1">Dóna&apos;ns la teva opinió</h2>
                <p className="text-ink-soft text-sm mb-5">Són quatre preguntes i només la primera és obligatòria. Ens ajuda molt a millorar l&apos;eina durant la beta.</p>

                <fieldset className="mb-5">
                  <legend className="text-ink text-sm font-medium mb-2">1. Fins ara, quant d&apos;útil et resulta Factor OTC?</legend>
                  <div className="flex gap-2" role="radiogroup">
                    {[1, 2, 3, 4, 5].map(n => (
                      <button key={n} type="button" ref={n === 1 ? firstRef : undefined}
                        role="radio" aria-checked={rating === n} aria-label={`${n}: ${RATING_HINT[n]}`}
                        onClick={() => setRating(n)}
                        className={`w-11 h-11 rounded-lg border text-sm font-semibold ${rating === n
                          ? 'bg-accent text-accent-ink border-accent' : 'border-line text-ink-soft hover:border-accent'}`}>
                        {n}
                      </button>
                    ))}
                  </div>
                  <div className="flex justify-between text-ink-muted text-xs mt-1 max-w-[15.5rem]">
                    <span>Gens útil</span><span>Molt útil</span>
                  </div>
                </fieldset>

                <label className="block mb-4">
                  <span className="block text-ink text-sm font-medium mb-1.5">2. Què és el que més t&apos;agrada o et serveix?</span>
                  <textarea rows={3} maxLength={2000} value={useful} onChange={e => setUseful(e.target.value)}
                    placeholder="Per exemple: veure tot el meu patrimoni junt" className={field} />
                </label>

                <label className="block mb-4">
                  <span className="block text-ink text-sm font-medium mb-1.5">3. Hi ha alguna cosa que no entenguis o que milloraries?</span>
                  <textarea rows={3} maxLength={2000} value={confusing} onChange={e => setConfusing(e.target.value)}
                    placeholder="Qualsevol detall ens va bé, encara que sembli petit" className={field} />
                </label>

                <fieldset className="mb-2">
                  <legend className="text-ink text-sm font-medium mb-2">4. Si l&apos;eina fos de pagament, hi pagaries?</legend>
                  <div className="grid gap-1.5">
                    {PAY_OPTIONS.map(o => (
                      <label key={o.value} className="flex items-center gap-2.5 text-sm text-ink-soft">
                        <input type="radio" name="feedback-pay" value={o.value} checked={pay === o.value} onChange={() => setPay(o.value)} />
                        {o.label}
                      </label>
                    ))}
                  </div>
                </fieldset>

                <p className="text-ink-muted text-xs mt-4">Guardem el que escriguis, la pàgina on ets i la data, com explica la informació de protecció de dades que vas acceptar.</p>
                {error && <p className="text-negative text-sm mt-3" role="alert">{error}</p>}
                <div className="mt-5 flex flex-wrap gap-3">
                  <button type="submit" disabled={sending || !rating}
                    className="px-5 py-2 rounded-lg bg-accent text-accent-ink font-semibold text-sm disabled:opacity-40">
                    {sending ? 'Enviant…' : 'Enviar'}
                  </button>
                  <button type="button" onClick={() => setOpen(false)}
                    className="px-5 py-2 rounded-lg border border-line text-ink-soft text-sm hover:border-accent">
                    Ara no
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
