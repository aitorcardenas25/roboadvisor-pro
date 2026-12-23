'use client';

// Extracte del banc → despesa real per categories.
//  - Client: puja el CSV/Excel del banc (es llegeix al navegador), revisa les
//    categories, accepta com es tractarà i l'envia. Queda «pendent de revisió».
//  - Aitor (fitxa del client): puja l'extracte que li ha enviat el client, o
//    revisa el que ha pujat el client, corregeix categories i l'aprova.
// En aprovar, a la fitxa només queden els totals per mes i categoria.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { readBankFile } from '@/lib/bankFileReader';
import { rowsToTransactions, mergeTransactions, summarizeMonths, EXCLUDE_REASONS, type BankTx } from '@/lib/bankStatement';
import { SPENDING_CATEGORIES, INCOME_SOURCES, SPENDING_KEYS, INCOME_KEYS, bankView, type Bar } from '@/lib/spending';

const card = 'bg-surface border border-line rounded-xl p-5';
const btn = 'px-4 py-2 rounded-lg text-sm disabled:opacity-50';
const eur = (n: number) => n.toLocaleString('ca-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const eur0 = (n: number) => n.toLocaleString('ca-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const dateCa = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

interface Pending { uploadedAt: string; uploadedBy: 'client' | 'admin'; txCount: number; period: string; transactions?: BankTx[] }

export default function BankImport({ mode, clientId, hasSummary, onDataChange }: {
  mode: 'client' | 'admin';
  /** Només a l'admin */
  clientId?: string;
  /** Ja hi ha totals aprovats a la fitxa */
  hasSummary: boolean;
  /** Les dades de finances han canviat (aprovat o esborrat) */
  onDataChange: (data: Record<string, unknown>) => void;
}) {
  const endpoint = mode === 'admin' ? `/api/admin/clients/${clientId}/bank-import` : '/api/client/bank-import';
  const [pending, setPending] = useState<Pending | null>(null);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<BankTx[] | null>(null);       // moviments nous encara no enviats
  const [fileCount, setFileCount] = useState(0);
  const [review, setReview] = useState<BankTx[] | null>(null);     // admin: moviments pendents en edició
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(endpoint, { cache: 'no-store' });
      if (r.status === 403 && mode === 'admin') { setPending(null); setError('Només el propietari del compte pot veure els moviments del banc.'); return; }
      const j = await r.json().catch(() => ({}));
      setPending(j.pending ?? null);
      if (mode === 'admin') setReview(j.pending?.transactions ?? null);
    } finally { setLoading(false); }
  }, [endpoint, mode]);
  useEffect(() => { load(); }, [load]);

  async function pickFiles(files: FileList | null) {
    if (!files?.length) return;
    setError(''); setNote('');
    const lists: BankTx[][] = [];
    let skipped = 0;
    for (const f of Array.from(files).slice(0, 10)) {
      try {
        const res = rowsToTransactions(await readBankFile(f));
        if (res.error) { setError(`${f.name}: ${res.error}`); return; }
        lists.push(res.transactions); skipped += res.skipped;
      } catch (e) {
        setError(`${f.name}: ${e instanceof Error ? e.message : 'no s\'ha pogut llegir'}`); return;
      }
    }
    const merged = mergeTransactions(draft ? [draft, ...lists] : lists);
    setDraft(merged);
    setFileCount(c => c + lists.length);
    setConsent(false);
    if (skipped) setNote(`${skipped} files no s'han pogut llegir (sense data o import) i no s'hi han afegit.`);
  }

  async function send() {
    if (!draft?.length) return;
    setBusy(true); setError('');
    try {
      const r = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ transactions: draft, fileCount: Math.max(1, fileCount), consent }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? 'No s\'ha pogut enviar');
      setPending(j.pending); setDraft(null); setFileCount(0); setConsent(false);
      if (mode === 'admin') setReview(j.pending?.transactions ?? null);
      setNote(mode === 'client' ? 'Enviat. L\'Aitor el revisarà i, quan l\'aprovi, veuràs aquí on van els teus diners.' : 'Extracte desat. Revisa les categories i aprova\'l.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Error'); }
    finally { setBusy(false); }
  }

  async function call(method: 'PUT' | 'PATCH' | 'DELETE', query = '', body?: unknown) {
    setBusy(true); setError(''); setNote('');
    try {
      const r = await fetch(endpoint + query, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? 'No s\'ha pogut fer');
      return j;
    } catch (e) { setError(e instanceof Error ? e.message : 'Error'); return null; }
    finally { setBusy(false); }
  }

  const saveReview = async () => { const j = await call('PUT', '', { transactions: review }); if (j) { setPending(j.pending); setNote('Canvis desats.'); } };
  const approve = async () => {
    const j = await call('PATCH', '', { transactions: review });
    if (j) { setPending(null); setReview(null); onDataChange(j.data ?? {}); setNote('Aprovat. El client ja veu la despesa real. Els moviments s\'han esborrat; només queden els totals.'); }
  };
  const discard = async () => {
    if (!window.confirm(mode === 'admin' ? 'Descartar aquest extracte? Els moviments s\'esborraran.' : 'Esborrar l\'extracte pendent?')) return;
    const j = await call('DELETE', '?que=pendent');
    if (j) { setPending(null); setReview(null); setNote('Extracte esborrat.'); }
  };
  const deleteSummary = async () => {
    if (!window.confirm('Esborrar tota la despesa del banc que hi ha a la fitxa?')) return;
    const j = await call('DELETE', '?que=resum');
    if (j) { onDataChange(j.data ?? {}); setNote('Despesa del banc esborrada.'); }
  };

  const you = mode === 'client';
  const showUploader = !draft && (mode === 'admin' || open || !!pending);

  return (
    <section className={`${card} space-y-4`} aria-labelledby="bank-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="bank-title" className="text-ink font-semibold">{you ? 'Despesa real del banc' : 'Extracte del banc'}</h2>
          <p className="text-ink-muted text-xs mt-1 max-w-xl">
            {you
              ? 'Puja els moviments del teu compte (CSV o Excel) i veuràs on se\'n van realment els diners: menjar, oci, transport… L\'Aitor revisa les categories abans que surtin aquí.'
              : 'Moviments que ha pujat el client o que puges tu amb el fitxer que t\'ha enviat. Revisa les categories i aprova: el client veurà els totals i els moviments s\'esborraran.'}
          </p>
        </div>
        {you && !pending && !draft && !open && (
          <button type="button" onClick={() => setOpen(true)} className={`${btn} bg-accent text-accent-ink font-semibold`}>Pujar l&apos;extracte</button>
        )}
      </div>

      {loading && <p className="text-ink-muted text-sm" role="status">Carregant…</p>}

      {/* Extracte pendent */}
      {!loading && pending && (
        <div className="rounded-lg border border-warning/40 bg-warning/5 px-4 py-3 text-sm">
          <p className="text-ink font-medium">Pendent de revisió · {pending.txCount} moviments · {pending.period}</p>
          <p className="text-ink-muted text-xs mt-0.5">
            Pujat {pending.uploadedBy === 'admin' ? 'per l\'Aitor' : you ? 'per tu' : 'pel client'} el {new Date(pending.uploadedAt).toLocaleDateString('ca-ES')}.
            {you ? ' Quan l\'Aitor l\'aprovi, veuràs la despesa real al quadre de dalt.' : ''}
          </p>
          <div className="flex flex-wrap gap-3 mt-2">
            <button type="button" onClick={discard} disabled={busy} className="text-negative text-xs hover:underline">{you ? 'Esborrar l\'extracte' : 'Descartar'}</button>
          </div>
        </div>
      )}

      {/* Admin: revisió dels moviments pendents */}
      {!loading && mode === 'admin' && review && review.length > 0 && (
        <div className="space-y-3">
          <TxReview txs={review} onChange={setReview} />
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={approve} disabled={busy} className={`${btn} bg-accent text-accent-ink font-semibold`}>Aprovar i mostrar al client</button>
            <button type="button" onClick={saveReview} disabled={busy} className={`${btn} bg-subtle text-ink hover:bg-subtle-strong`}>Desar canvis</button>
          </div>
        </div>
      )}

      {/* Pujar fitxers */}
      {!loading && showUploader && (
        <div className="space-y-2">
          {you && !pending && <HowTo />}
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <span className={`${btn} bg-subtle text-ink hover:bg-subtle-strong`}>{pending ? 'Afegir un altre fitxer' : 'Triar fitxers (CSV o Excel)'}</span>
            <input type="file" multiple accept=".csv,.txt,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
              className="sr-only" onChange={e => { pickFiles(e.target.files); e.target.value = ''; }} />
          </label>
          <p className="text-ink-muted text-xs">Es llegeix en aquest ordinador. Només s&apos;envien data, concepte (sense números de compte ni de targeta), import i categoria. El saldo no.</p>
        </div>
      )}

      {/* Moviments nous, abans d'enviar */}
      {draft && (
        <div className="space-y-3">
          <TxReview txs={draft} onChange={setDraft} />
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <span className={`${btn} bg-subtle text-ink-soft hover:bg-subtle-strong`}>Afegir un altre fitxer</span>
              <input type="file" multiple accept=".csv,.txt,.xlsx,.xls" className="sr-only" onChange={e => { pickFiles(e.target.files); e.target.value = ''; }} />
            </label>
            <span className="text-ink-muted text-xs">Si tens més d&apos;un compte o una targeta de crèdit, puja-ho tot junt: els traspassos entre els teus comptes no es compten dues vegades.</span>
          </div>
          <label className="flex items-start gap-2 text-sm text-ink-soft">
            <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} className="mt-1" />
            <span>
              {you
                ? 'Accepto que l\'Aitor (FACTOR OTC) vegi aquests moviments per revisar-ne les categories. Quan els aprovi, només es guardaran els totals per mes i categoria i els moviments s\'esborraran. Ho puc esborrar quan vulgui.'
                : 'El client m\'ha enviat aquest extracte i m\'ha donat permís per pujar-lo. Quan l\'aprovi, només quedaran els totals per mes i categoria.'}
            </span>
          </label>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={send} disabled={busy || !consent} className={`${btn} bg-accent text-accent-ink font-semibold`}>
              {busy ? 'Enviant…' : you ? 'Enviar a revisar' : 'Desar per revisar'}
            </button>
            <button type="button" onClick={() => { setDraft(null); setFileCount(0); setNote(''); setOpen(false); }} className={`${btn} bg-subtle text-ink-soft hover:bg-subtle-strong`}>Cancel·lar</button>
          </div>
        </div>
      )}

      {error && <p className="text-negative text-sm" role="alert">{error}</p>}
      {note && <p className="text-ink-soft text-sm" role="status">{note}</p>}

      {hasSummary && !draft && (
        <button type="button" onClick={deleteSummary} disabled={busy} className="text-ink-muted text-xs hover:text-negative hover:underline">
          {you ? 'Esborrar la despesa del banc que ja tinc a l\'app' : 'Esborrar la despesa del banc aprovada'}
        </button>
      )}
    </section>
  );
}

function HowTo() {
  return (
    <details className="text-sm text-ink-soft rounded-lg bg-subtle px-4 py-3">
      <summary className="cursor-pointer text-ink">Com descarrego l&apos;extracte?</summary>
      <ol className="list-decimal pl-5 mt-2 space-y-1 text-xs">
        <li>Entra al web del teu banc des de l&apos;ordinador (des de l&apos;app del mòbil sovint no deixa exportar).</li>
        <li>Obre el compte on cobres la nòmina → <strong>Moviments</strong>.</li>
        <li>Tria les dates: l&apos;últim mes sencer (o els últims 3 mesos, si vols una mitjana).</li>
        <li>Busca <strong>Descarregar</strong> o <strong>Exportar</strong> i tria <strong>Excel</strong> o <strong>CSV</strong> (no PDF).</li>
        <li>Si fas servir una targeta de crèdit, descarrega també els seus moviments i puja els dos fitxers junts.</li>
      </ol>
    </details>
  );
}

// ── Revisió dels moviments ──────────────────────────────────────────────────

const enc = (t: Pick<BankTx, 'kind' | 'category'>) => `${t.kind}:${t.category}`;
const OPTIONS: { group: string; items: [string, string][] }[] = [
  { group: 'Despesa', items: SPENDING_KEYS.map(k => [`despesa:${k}`, SPENDING_CATEGORIES[k].label]) },
  { group: 'Ingrés', items: INCOME_KEYS.map(k => [`ingres:${k}`, INCOME_SOURCES[k]]) },
  { group: 'No compta', items: (Object.keys(EXCLUDE_REASONS) as (keyof typeof EXCLUDE_REASONS)[]).map(k => [`excloure:${k}`, EXCLUDE_REASONS[k]]) },
];

function TxReview({ txs, onChange }: { txs: BankTx[]; onChange: (t: BankTx[]) => void }) {
  const [filter, setFilter] = useState<'tots' | 'revisar' | 'exclosos'>(() => (txs.some(t => t.review) ? 'revisar' : 'tots'));
  const view = useMemo(() => bankView({ approvedAt: '', months: summarizeMonths(txs) }, 'mitjana'), [txs]);
  const shown = txs.filter(t => filter === 'tots' || (filter === 'revisar' ? t.review : t.kind === 'excloure'));
  const counts = { tots: txs.length, revisar: txs.filter(t => t.review).length, exclosos: txs.filter(t => t.kind === 'excloure').length };

  function setCat(id: string, value: string) {
    const [kind, category] = value.split(':') as [BankTx['kind'], string];
    onChange(txs.map(t => (t.id === id ? { ...t, kind, category, review: undefined } : t)));
  }
  const remove = (id: string) => onChange(txs.filter(t => t.id !== id));

  return (
    <div className="space-y-3">
      {view && <Preview spending={view.spending} total={view.totalSpending} income={view.totalIncome} period={view.period} />}
      <div className="flex flex-wrap gap-1.5 text-xs" role="group" aria-label="Filtre">
        {([['revisar', 'Per revisar'], ['tots', 'Tots'], ['exclosos', 'No compten']] as const).map(([k, label]) => (
          <button key={k} type="button" onClick={() => setFilter(k)} aria-pressed={filter === k}
            className={`px-2.5 py-1 rounded-full border ${filter === k ? 'border-accent text-accent bg-accent-soft' : 'border-line text-ink-muted hover:text-ink'}`}>
            {label} ({counts[k]})
          </button>
        ))}
      </div>
      <div className="max-h-[28rem] overflow-auto rounded-lg border border-line">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-subtle text-ink-muted text-xs">
            <tr><th className="text-left font-normal px-3 py-2">Data</th><th className="text-left font-normal px-3 py-2">Concepte</th><th className="text-right font-normal px-3 py-2">Import</th><th className="text-left font-normal px-3 py-2">Categoria</th><th className="px-2" /></tr>
          </thead>
          <tbody>
            {shown.length === 0 && <tr><td colSpan={5} className="px-3 py-6 text-center text-ink-muted text-xs">No n&apos;hi ha cap.</td></tr>}
            {shown.map(t => (
              <tr key={t.id} className={`border-t border-line ${t.kind === 'excloure' ? 'opacity-60' : ''}`}>
                <td className="px-3 py-1.5 whitespace-nowrap text-ink-muted tabular-nums">{dateCa(t.date)}</td>
                <td className="px-3 py-1.5 text-ink-soft max-w-[16rem] truncate" title={t.description}>
                  {t.review && <span className="inline-block w-1.5 h-1.5 rounded-full bg-warning mr-1.5 align-middle" aria-label="Per revisar" />}{t.description}
                </td>
                <td className={`px-3 py-1.5 text-right tabular-nums whitespace-nowrap ${t.amount > 0 ? 'text-positive' : 'text-ink'}`}>{eur(t.amount)}</td>
                <td className="px-3 py-1.5">
                  <select value={enc(t)} onChange={e => setCat(t.id, e.target.value)} aria-label={`Categoria de ${t.description}`}
                    className="bg-subtle border border-line rounded-md px-2 py-1 text-xs text-ink max-w-[13rem]">
                    {OPTIONS.map(g => (
                      <optgroup key={g.group} label={g.group}>
                        {g.items.map(([v, l]) => <option key={v} value={v} className="bg-surface">{l}</option>)}
                      </optgroup>
                    ))}
                  </select>
                </td>
                <td className="px-2"><button type="button" onClick={() => remove(t.id)} className="text-ink-muted hover:text-negative text-xs" aria-label={`Treure ${t.description}`}>×</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-ink-muted text-xs">Els marcats amb un punt groc convé mirar-los: Bizums, efectiu o conceptes que no hem sabut classificar. Una devolució resta de la seva categoria.</p>
    </div>
  );
}

function Preview({ spending, total, income, period }: { spending: Bar[]; total: number; income: number; period: string }) {
  return (
    <div className="rounded-lg bg-subtle px-4 py-3">
      <p className="text-ink-muted text-xs mb-2">Com quedaria · {period} · ingressos {eur0(income)} · despeses {eur0(total)}</p>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {spending.slice(0, 8).map(b => <span key={b.key} className="text-ink-soft">{b.label}: <span className="text-ink tabular-nums">{eur0(b.amount)}</span> <span className="text-ink-muted">({b.pct.toLocaleString('ca-ES')} %)</span></span>)}
      </div>
    </div>
  );
}
