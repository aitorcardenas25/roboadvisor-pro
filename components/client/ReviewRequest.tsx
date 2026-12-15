'use client';
// «Demanar revisió»: el client tria què vol revisar (tota la cartera o un fons
// que té), un dia com a mínim 3 dies després d'avui i una franja. L'Aitor rep
// un correu i és ell qui el contacta per confirmar la cita.
import { useEffect, useRef, useState } from 'react';
import {
  CONTACT_LABEL, CONTACT_MODES, MIN_DAYS_AHEAD, SLOT_LABEL, SLOTS, dateLabel,
  type ContactMode, type ReviewRequest, type Slot,
} from '@/lib/reviewRules';

export interface ReviewFund { isin: string; name: string }

interface OpenData { open: ReviewRequest[]; dates: string[]; maxOpen: number }

/** Sol·licituds obertes del client (per al bloc de la cartera). Es torna a carregar quan canvia `version`. */
export function useOpenReviews(version: number): OpenData | null {
  const [data, setData] = useState<OpenData | null>(null);
  useEffect(() => {
    let alive = true;
    fetch('/api/client/review-requests', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (alive && d) setData(d); })
      .catch(() => {});
    return () => { alive = false; };
  }, [version]);
  return data;
}

const short = (iso: string) => { const [, m, d] = iso.split('-'); return `${d}/${m}`; };
const DAY_ABBR = ['dg', 'dl', 'dt', 'dc', 'dj', 'dv', 'ds'];
const dayAbbr = (iso: string) => DAY_ABBR[new Date(`${iso}T12:00:00Z`).getUTCDay()];

/** Avís amb les revisions demanades que encara no s'han fet. */
export function OpenReviewsNotice({ open }: { open: ReviewRequest[] }) {
  if (!open.length) return null;
  return (
    <div className="bg-surface border border-accent/20 rounded-lg px-5 py-4 mb-6">
      <p className="text-ink text-sm font-semibold">{open.length === 1 ? 'Tens una revisió demanada' : `Tens ${open.length} revisions demanades`}</p>
      <ul className="mt-1 space-y-0.5">
        {open.map(r => (
          <li key={r.id} className="text-ink-soft text-xs">
            {r.scope === 'cartera' ? 'Tota la cartera' : r.fundName} · {dateLabel(r.preferredDate)}, {SLOT_LABEL[r.slot].toLowerCase()}
            {r.status === 'contactat' ? ' · cita acordada' : ' · l\'Aitor et contactarà per confirmar-la'}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ReviewRequestModal({ funds, initialIsin, onClose, onSent }: {
  funds: ReviewFund[]; initialIsin?: string | null; onClose: () => void; onSent: () => void;
}) {
  const [info, setInfo]       = useState<OpenData | null>(null);
  const [loadError, setLoadError] = useState('');
  const [target, setTarget]   = useState<string>(initialIsin ?? 'cartera');   // 'cartera' o un ISIN
  const [date, setDate]       = useState('');
  const [slot, setSlot]       = useState<Slot | ''>('');
  const [contact, setContact] = useState<ContactMode | ''>('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError]     = useState('');
  const [sent, setSent]       = useState<ReviewRequest | null>(null);
  const firstRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  useEffect(() => {
    firstRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCloseRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    fetch('/api/client/review-requests', { cache: 'no-store' })
      .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? 'No s\'han pogut carregar els dies.'); return j; })
      .then(setInfo)
      .catch((e: Error) => setLoadError(e.message));
  }, []);

  async function send() {
    if (!date || !slot || !contact) { setError('Tria el dia, la franja i com vols fer la cita.'); return; }
    setSending(true); setError('');
    try {
      const r = await fetch('/api/client/review-requests', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: target === 'cartera' ? 'cartera' : 'fons', isin: target === 'cartera' ? null : target, date, slot, contactMode: contact, message: message.trim() || null }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? 'No s\'ha pogut enviar.');
      setSent(j.request);
      onSent();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No s\'ha pogut enviar.');
    } finally {
      setSending(false);
    }
  }

  const full = !!info && info.open.length >= info.maxOpen;
  const chip = (on: boolean) => `rounded-lg border text-sm px-3 py-2 text-left ${on ? 'bg-accent text-accent-ink border-accent' : 'border-line text-ink-soft hover:border-accent'}`;

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog" aria-modal="true" aria-labelledby="review-title"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-surface border border-line sm:rounded-xl w-full sm:max-w-lg max-h-[92vh] overflow-y-auto p-5 sm:p-6">
        {sent ? (
          <div>
            <h2 id="review-title" className="text-ink font-bold text-lg mb-2">Sol·licitud enviada</h2>
            <p className="text-ink-soft text-sm">
              L&apos;Aitor revisarà {sent.scope === 'cartera' ? 'la teva cartera' : <>el fons <strong>{sent.fundName}</strong></>} i et contactarà
              per correu o WhatsApp per confirmar la cita del <strong>{dateLabel(sent.preferredDate)}</strong> ({SLOT_LABEL[sent.slot].toLowerCase()}).
            </p>
            <p className="text-ink-muted text-xs mt-3">Si aquell dia no li va bé, et proposarà un altre moment.</p>
            <button type="button" ref={firstRef} onClick={onClose}
              className="mt-5 px-5 py-2 rounded-lg bg-accent text-accent-ink font-semibold text-sm">Tancar</button>
          </div>
        ) : (
          <form onSubmit={e => { e.preventDefault(); send(); }}>
            <h2 id="review-title" className="text-ink font-bold text-lg mb-1">Demanar una revisió</h2>
            <p className="text-ink-soft text-sm mb-5">
              Tria què vols revisar i quan et va bé. L&apos;Aitor ho mirarà amb calma i et contactarà per confirmar la cita.
              Per tenir temps de preparar-la, el primer dia possible és d&apos;aquí a {MIN_DAYS_AHEAD} dies.
            </p>

            {loadError && <p className="text-negative text-sm mb-4" role="alert">{loadError}</p>}
            {full && (
              <p className="text-warning text-sm mb-4" role="status">
                Ja tens {info!.open.length} revisions pendents. Quan l&apos;Aitor les hagi fetes en podràs demanar més.
              </p>
            )}

            <fieldset className="mb-5">
              <legend className="text-ink text-sm font-medium mb-2">1. Què vols revisar?</legend>
              <div className="grid gap-1.5">
                <button type="button" ref={firstRef} className={chip(target === 'cartera')} aria-pressed={target === 'cartera'} onClick={() => setTarget('cartera')}>
                  Tota la cartera
                </button>
                {funds.map(f => (
                  <button key={f.isin} type="button" className={chip(target === f.isin)} aria-pressed={target === f.isin} onClick={() => setTarget(f.isin)}>
                    Només {f.name}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className="mb-5">
              <legend className="text-ink text-sm font-medium mb-2">2. Quin dia et va bé?</legend>
              {!info && !loadError && <p className="text-ink-muted text-xs">Carregant els dies…</p>}
              {info && (
                <div className="grid grid-cols-5 gap-1.5">
                  {info.dates.map(d => (
                    <button key={d} type="button" aria-pressed={date === d} aria-label={dateLabel(d)} onClick={() => setDate(d)}
                      className={`rounded-lg border py-1.5 text-center ${date === d ? 'bg-accent text-accent-ink border-accent' : 'border-line text-ink-soft hover:border-accent'}`}>
                      <span className="block text-[10px] uppercase opacity-80">{dayAbbr(d)}</span>
                      <span className="block text-sm font-semibold tabular-nums">{short(d)}</span>
                    </button>
                  ))}
                </div>
              )}
              <p className="text-ink-muted text-xs mt-1.5">De dilluns a divendres.</p>
            </fieldset>

            <fieldset className="mb-5">
              <legend className="text-ink text-sm font-medium mb-2">3. A quina hora?</legend>
              <div className="grid sm:grid-cols-3 gap-1.5">
                {SLOTS.map(s => (
                  <button key={s} type="button" aria-pressed={slot === s} onClick={() => setSlot(s)} className={chip(slot === s)}>{SLOT_LABEL[s]}</button>
                ))}
              </div>
            </fieldset>

            <fieldset className="mb-5">
              <legend className="text-ink text-sm font-medium mb-2">4. Com prefereixes fer-la?</legend>
              <div className="grid sm:grid-cols-3 gap-1.5">
                {CONTACT_MODES.map(c => (
                  <button key={c} type="button" aria-pressed={contact === c} onClick={() => setContact(c)} className={chip(contact === c)}>{CONTACT_LABEL[c]}</button>
                ))}
              </div>
            </fieldset>

            <label className="block mb-2">
              <span className="block text-ink text-sm font-medium mb-1.5">5. Vols explicar-nos alguna cosa? <span className="text-ink-muted font-normal">(opcional)</span></span>
              <textarea rows={3} maxLength={1000} value={message} onChange={e => setMessage(e.target.value)}
                placeholder="Per exemple: vull entendre per què ha baixat aquest fons"
                className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent" />
            </label>

            <p className="text-ink-muted text-xs mt-3">Guardem què vols revisar, el dia, la franja i el teu comentari, només per organitzar la cita.</p>
            {error && <p className="text-negative text-sm mt-3" role="alert">{error}</p>}
            <div className="mt-5 flex flex-wrap gap-3">
              <button type="submit" disabled={sending || !info || full}
                className="px-5 py-2 rounded-lg bg-accent text-accent-ink font-semibold text-sm disabled:opacity-40">
                {sending ? 'Enviant…' : 'Enviar la sol·licitud'}
              </button>
              <button type="button" onClick={onClose} className="px-5 py-2 rounded-lg border border-line text-ink-soft text-sm hover:border-accent">
                Ara no
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
