'use client';

// Revisions que demanen els clients des del portal (botó «Demanar revisió»).
// L'Aitor rep un correu de cada una i contacta el client; aquí en porta el seguiment.
import { useEffect, useState } from 'react';
import {
  CONTACT_LABEL, SLOT_LABEL, STATUSES, STATUS_LABEL, dateLabel, isOpen, type ReviewRequest, type ReviewStatus,
} from '@/lib/reviewRules';

type Item = ReviewRequest & { name: string; email: string | null };
const card = 'bg-surface border border-line rounded-lg p-5';
const fmtAt = (iso: string) => new Date(iso).toLocaleString('ca-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const DOT: Record<ReviewStatus, string> = { nova: 'bg-warning', contactat: 'bg-accent', feta: 'bg-positive', cancellada: 'bg-subtle-strong' };

export default function ReviewRequestsPanel() {
  const [items, setItems]     = useState<Item[] | null>(null);
  const [error, setError]     = useState('');
  const [saving, setSaving]   = useState<string | null>(null);
  const [showClosed, setShowClosed] = useState(false);

  useEffect(() => {
    fetch('/api/admin/review-requests', { cache: 'no-store' })
      .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? 'No s\'han pogut carregar les sol·licituds.'); return j; })
      .then(d => setItems(d.items))
      .catch((e: Error) => setError(e.message));
  }, []);

  async function setStatus(id: string, status: ReviewStatus) {
    setSaving(id);
    try {
      const r = await fetch('/api/admin/review-requests', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, status }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? 'No s\'ha pogut desar.');
      setItems(list => list?.map(x => (x.id === id ? { ...x, ...j.request } : x)) ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No s\'ha pogut desar.');
    } finally {
      setSaving(null);
    }
  }

  if (error && !items) return <p className="text-negative py-16 text-center">{error}</p>;
  if (!items) return <div className="flex justify-center py-16" role="status" aria-label="Carregant"><div className="w-5 h-5 border-2 border-accent border-t-transparent rounded-full animate-spin" /></div>;

  const open = items.filter(isOpen).sort((a, b) => a.preferredDate.localeCompare(b.preferredDate));
  const closed = items.filter(x => !isOpen(x));
  const list = showClosed ? [...open, ...closed] : open;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-ink font-bold text-xl">Revisions demanades</h2>
        <p className="text-ink-muted text-sm">
          Els clients les demanen des de la seva cartera. Reps un correu de cada una; el client espera que el contactis per confirmar la cita.
        </p>
      </div>
      {error && <p className="text-negative text-sm" role="alert">{error}</p>}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {STATUSES.map(s => (
          <div key={s} className={card}>
            <p className="text-ink-muted text-xs">{STATUS_LABEL[s]}</p>
            <p className="text-ink font-semibold text-2xl tabular-nums">{items.filter(x => x.status === s).length}</p>
          </div>
        ))}
      </div>

      {list.length === 0 ? (
        <p className={`${card} text-ink-muted text-sm`}>{open.length === 0 && closed.length ? 'No n\'hi ha cap de pendent.' : 'Encara cap client n\'ha demanat cap.'}</p>
      ) : (
        <div className={`${card} divide-y divide-line p-0`}>
          {list.map(r => (
            <div key={r.id} className="p-5 flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-ink font-medium">
                  <span className={`inline-block w-2 h-2 rounded-full mr-2 align-middle ${DOT[r.status]}`} />
                  {r.name}{r.email ? <span className="text-ink-muted font-normal text-xs"> · {r.email}</span> : null}
                </p>
                <p className="text-ink-soft text-sm mt-1">
                  {r.scope === 'cartera' ? 'Tota la cartera' : <>Fons: {r.fundName} <span className="text-ink-muted text-xs">({r.isin})</span></>}
                </p>
                <p className="text-ink-soft text-sm">
                  {dateLabel(r.preferredDate)} · {SLOT_LABEL[r.slot]} · {CONTACT_LABEL[r.contactMode]}
                </p>
                {r.message && <p className="text-ink-soft text-sm mt-2 whitespace-pre-wrap border-l-2 border-line pl-3">{r.message}</p>}
                <p className="text-ink-muted text-[11px] mt-2">Demanada el {fmtAt(r.createdAt)}</p>
              </div>
              <label className="text-xs text-ink-muted flex items-center gap-2">
                Estat
                <select value={r.status} disabled={saving === r.id} onChange={e => setStatus(r.id, e.target.value as ReviewStatus)}
                  className="rounded-md border border-line bg-surface px-2 py-1.5 text-sm text-ink">
                  {STATUSES.map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                </select>
              </label>
            </div>
          ))}
        </div>
      )}
      {closed.length > 0 && (
        <button type="button" onClick={() => setShowClosed(v => !v)} className="text-accent text-sm hover:underline">
          {showClosed ? 'Amagar les fetes i cancel·lades' : `Veure també les fetes i cancel·lades (${closed.length})`}
        </button>
      )}
    </div>
  );
}
