'use client';

import { useCallback, useEffect, useState } from 'react';
import type { RecurringPlan, RecurringRun } from '@/lib/recurringContributions';

const INPUT  = 'w-full bg-canvas border border-line rounded-lg px-3 py-2 text-ink text-sm focus:outline-none focus:border-accent/40 placeholder-ink-muted';
const LABEL  = 'block text-ink-muted text-xs font-medium mb-1';
const BTN    = 'px-4 py-2 bg-accent hover:bg-accent-hover text-accent-ink font-bold text-sm rounded-lg disabled:opacity-50 transition-colors';
const GHOST  = 'px-3 py-1.5 bg-subtle hover:bg-subtle-strong text-ink-soft hover:text-ink text-xs rounded-lg transition-colors disabled:opacity-50';
const MONTHS = ['gen', 'feb', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'des'];

const eur  = (n: number) => n.toLocaleString('ca-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 });
const date = (d?: string | null) => d ? d.split('-').reverse().join('/') : '—';

interface Pending { planId: string; isin: string; period: string; scheduled: string }
interface State { plans: RecurringPlan[]; runs: RecurringRun[]; next: Record<string, string | null>; pending?: Pending[]; noPortfolio?: boolean }
interface FundOption { isin: string; name: string; broker: string }

const firstOfNextMonth = () => {
  const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 10);
};

/**
 * Aportacions periòdiques: el client compra cada mes o cada trimestre el mateix
 * import. L'app crea la compra sola amb el VL oficial de l'ordre (procés diari).
 */
export default function RecurringPlans({ clientId, funds, onChange }: { clientId: string; funds: FundOption[]; onChange: () => void }) {
  const url = `/api/admin/clients/${clientId}/recurring`;
  const [st, setSt] = useState<State | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [adding, setAdding] = useState(false);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [form, setForm] = useState({ isin: funds[0]?.isin ?? '', amount: '', frequency: 'monthly' as 'monthly' | 'quarterly', day: '1', months: [3, 6, 9, 12], startDate: firstOfNextMonth() });

  const load = useCallback(() => {
    fetch(url).then(r => r.ok ? r.json() : Promise.reject(new Error(String(r.status))))
      .then((d: State) => { setSt(d); setErr(''); })
      .catch(() => setErr('No s\'han pogut carregar les aportacions periòdiques.'));
  }, [url]);
  useEffect(() => { load(); }, [load]);

  const post = async (body: unknown) => {
    setBusy(true); setErr(''); setMsg('');
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(d.error ?? 'No s\'ha pogut desar.'); return null; }
      return d;
    } finally { setBusy(false); }
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const fund = funds.find(f => f.isin === form.isin);
    const d = await post({ action: 'create', plan: {
      isin: form.isin, assetName: fund?.name ?? '', broker: fund?.broker ?? '', amount: Number(form.amount.replace(',', '.')),
      frequency: form.frequency, day: Number(form.day), months: form.frequency === 'quarterly' ? form.months : [], startDate: form.startDate,
    } });
    if (d) { setAdding(false); setForm(f => ({ ...f, amount: '' })); load(); }
  };

  const runNow = async () => {
    const d = await post({ action: 'run' });
    if (d) {
      const s = d.summary as { created: unknown[]; pending: unknown[]; failed: unknown[]; busy?: boolean };
      setMsg(s.busy ? 'Ara mateix ja s\'estan fent les compres (procés diari). Torna-ho a provar d\'aquí a uns minuts.'
        : s.failed.length ? `Fetes ${s.created.length} compres; ${s.failed.length} no s'han pogut fer (es tornarà a provar demà).`
        : s.created.length ? `Fetes ${s.created.length} compres.` : s.pending.length ? 'No hi ha cap compra nova: les vençudes esperen el preu del fons.' : 'No hi ha cap compra pendent.');
      load(); if (s.created.length) onChange();
    }
  };

  if (st?.noPortfolio) return null;
  const nameOf = (isin: string) => funds.find(f => f.isin === isin)?.name ?? isin;
  const monthly = st?.plans.filter(p => p.active).reduce((s, p) => s + (p.frequency === 'monthly' ? p.amount : p.amount * p.months.length / 12), 0) ?? 0;

  return (
    <div className="bg-surface border border-line rounded-lg p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-ink font-semibold text-sm">Aportacions periòdiques</h3>
          <p className="text-ink-muted text-xs">L&apos;app crea cada compra sola amb el valor liquidatiu oficial del dia de l&apos;ordre (o del primer dia següent que en tingui).</p>
        </div>
        <div className="flex gap-2">
          <button onClick={runNow} disabled={busy || !st?.plans.length} className={GHOST}>Fer ara les compres vençudes</button>
          <button onClick={() => setAdding(a => !a)} className={GHOST}>{adding ? 'Tancar' : '+ Afegir'}</button>
        </div>
      </div>

      {err && <p className="text-negative text-xs">{err}</p>}
      {msg && <p className="text-positive text-xs">{msg}</p>}
      {!st && !err && <p className="text-ink-muted text-xs">Carregant…</p>}

      {adding && (
        <form onSubmit={add} className="grid grid-cols-2 md:grid-cols-6 gap-3 bg-canvas/50 border border-line rounded-lg p-3">
          <div className="col-span-2">
            <label className={LABEL}>Fons</label>
            <select value={form.isin} onChange={e => setForm(f => ({ ...f, isin: e.target.value }))} className={INPUT} required>
              {funds.map(f => <option key={f.isin} value={f.isin}>{f.name} · {f.isin}</option>)}
            </select>
          </div>
          <div><label className={LABEL}>Import (€)</label><input required inputMode="decimal" value={form.amount} onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} placeholder="600" className={INPUT} /></div>
          <div>
            <label className={LABEL}>Freqüència</label>
            <select value={form.frequency} onChange={e => setForm(f => ({ ...f, frequency: e.target.value as 'monthly' | 'quarterly' }))} className={INPUT}>
              <option value="monthly">Cada mes</option><option value="quarterly">Cada trimestre</option>
            </select>
          </div>
          <div><label className={LABEL}>Dia del mes</label><input required type="number" min={1} max={28} value={form.day} onChange={e => setForm(f => ({ ...f, day: e.target.value }))} className={INPUT} /></div>
          <div><label className={LABEL}>Des del</label><input required type="date" value={form.startDate} onChange={e => setForm(f => ({ ...f, startDate: e.target.value }))} className={INPUT} /></div>
          {form.frequency === 'quarterly' && (
            <div className="col-span-2 md:col-span-6">
              <label className={LABEL}>Mesos en què compra</label>
              <div className="flex flex-wrap gap-1">
                {MONTHS.map((m, i) => {
                  const on = form.months.includes(i + 1);
                  return <button type="button" key={m} onClick={() => setForm(f => ({ ...f, months: on ? f.months.filter(x => x !== i + 1) : [...f.months, i + 1] }))}
                    className={`px-2 py-1 rounded text-xs border ${on ? 'bg-accent text-accent-ink border-accent' : 'border-line text-ink-soft'}`}>{m}</button>;
                })}
              </div>
            </div>
          )}
          <div className="col-span-2 md:col-span-6 flex justify-end"><button type="submit" disabled={busy || !form.isin} className={BTN}>Desar</button></div>
        </form>
      )}

      {st && st.plans.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-ink-muted text-[11px]">
                <th className="text-left font-medium pb-2 pr-2">Fons</th>
                <th className="text-right font-medium pb-2 pr-2">Import</th>
                <th className="text-left font-medium pb-2 pr-2">Quan</th>
                <th className="text-left font-medium pb-2 pr-2">Propera ordre</th>
                <th className="text-right font-medium pb-2 pr-2">Fetes</th>
                <th className="text-right font-medium pb-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {st.plans.map(p => {
                const runs = st.runs.filter(r => r.planId === p.id);
                const last = runs[runs.length - 1];
                return (
                  <tr key={p.id} className={p.active ? '' : 'opacity-50'}>
                    <td className="py-1.5 pr-2 text-ink">{p.assetName || nameOf(p.isin)}<span className="text-ink-muted"> · {p.isin}</span></td>
                    <td className="py-1.5 pr-2 text-right text-ink">{eur(p.amount)}</td>
                    <td className="py-1.5 pr-2 text-ink-soft">
                      {p.frequency === 'monthly' ? 'Cada mes' : `Trimestral (${p.months.map(m => MONTHS[m - 1]).join(', ')})`}, dia {p.day} · des del {date(p.startDate)}
                    </td>
                    <td className="py-1.5 pr-2 text-ink-soft">{p.active ? date(st.next[p.id]) : 'Aturat'}</td>
                    <td className="py-1.5 pr-2 text-right text-ink-soft" title={last ? `Última: ${date(last.navDate)}, ${last.units} particip. a ${last.nav} €` : ''}>{runs.length}</td>
                    <td className="py-1.5 text-right whitespace-nowrap space-x-2">
                      <button disabled={busy} onClick={async () => { if (await post({ action: 'update', planId: p.id, patch: { active: !p.active } })) load(); }} className="text-accent hover:underline">{p.active ? 'Aturar' : 'Reprendre'}</button>
                      {confirmDel === p.id
                        ? <button disabled={busy} onClick={async () => { if (await post({ action: 'delete', planId: p.id })) { setConfirmDel(null); load(); } }} className="text-negative hover:underline">Segur? Esborrar</button>
                        : <button onClick={() => setConfirmDel(p.id)} className="text-ink-muted hover:text-negative">✕</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="text-ink-muted text-[11px] mt-2">Total: {eur(monthly)} al mes de mitjana. Esborrar un pla no esborra les compres que ja ha fet.</p>
        </div>
      )}
      {st && st.plans.length === 0 && !adding && <p className="text-ink-muted text-xs">Cap aportació periòdica. Si el client compra cada mes al seu banc, afegeix-la aquí i la cartera es mantindrà al dia.</p>}

      {st?.pending && st.pending.length > 0 && (
        <p className="text-warning text-xs">
          ⚠ {st.pending.length} compra{st.pending.length > 1 ? 'es' : ''} vençuda{st.pending.length > 1 ? 'es' : ''} sense preu encara
          ({[...new Set(st.pending.map(x => nameOf(x.isin)))].join(', ')}). Es farà quan el fons tingui el valor liquidatiu del dia
          de l&apos;ordre: automàticament o entrant-lo a mà a &quot;Preus dels fons&quot;.
        </p>
      )}
    </div>
  );
}
