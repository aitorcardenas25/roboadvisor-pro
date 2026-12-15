'use client';
// Fitxa d'un fons: TER, rendibilitat 1/3/5 anys, volatilitat, Sharpe i caiguda
// màxima, amb la font i la data de cada xifra. Es fa servir al portal del client
// (botó «Fitxa del fons» de cada posició) i a l'admin (Fons → Fitxes).
import { useEffect, useRef, useState } from 'react';
import { FACTSHEET_METHOD, FACTSHEET_RISK_FREE, monthLabel, type FundFactsheet } from '@/lib/fundFactsheet';
import type { FundDrawdowns as FundDD } from '@/lib/drawdowns';
import type { ExposureSummary } from '@/lib/fundFactsheetServer';
import { FundDrawdownCard } from '@/components/FundDrawdowns';

export interface FactsheetData { factsheet: FundFactsheet; drawdowns: FundDD | null; exposure: ExposureSummary | null }

const num = (n: number, d = 2) => n.toLocaleString('ca-ES', { minimumFractionDigits: d, maximumFractionDigits: d });
export const fmtPct = (n: number | null, sign = true) =>
  n === null ? '—' : `${sign && n > 0 ? '+' : n < 0 ? '−' : ''}${num(Math.abs(n))} %`;
export const fmtSharpe = (n: number | null) => (n === null ? '—' : `${n < 0 ? '−' : ''}${num(Math.abs(n))}`);
const fDate = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('ca-ES', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }) : '—');
const tone = (n: number | null) => (n === null ? 'text-ink-muted' : n < 0 ? 'text-negative' : 'text-ink');

function Metric({ label, value, note, className = 'text-ink' }: { label: string; value: string; note: string; className?: string }) {
  return (
    <div className="bg-subtle border border-line rounded-lg px-3 py-2.5">
      <div className="text-ink-muted text-[11px]">{label}</div>
      <div className={`font-semibold text-base tabular-nums mt-0.5 ${className}`}>{value}</div>
      <div className="text-ink-muted text-[10px] mt-0.5 leading-snug">{note}</div>
    </div>
  );
}

/** Contingut de la fitxa (sense marc). */
export function FactsheetBody({ data }: { data: FactsheetData }) {
  const f = data.factsheet;
  const upTo = f.asOfDate ? `fins al ${fDate(f.asOfDate)}` : `fins a ${monthLabel(f.refMonth)}`;
  const e = data.exposure;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        <Metric label="Comissions anuals (TER)" value={f.ter === null ? 'Pendent' : `${num(f.ter)} %`}
          note={f.terSource ?? 'Pendent de verificar al document oficial (KID)'} className={f.ter === null ? 'text-ink-muted' : 'text-ink'} />
        <Metric label="Rendibilitat 1 any" value={fmtPct(f.return1Y)} note={upTo} className={tone(f.return1Y)} />
        <Metric label="Rendibilitat 3 anys (anual)" value={fmtPct(f.return3Y)} note={upTo} className={tone(f.return3Y)} />
        <Metric label="Rendibilitat 5 anys (anual)" value={fmtPct(f.return5Y)} note={upTo} className={tone(f.return5Y)} />
        <Metric label="Volatilitat 3 anys" value={fmtPct(f.volatility3Y, false)} note="Quant es mou el preu: més alta, més oscil·lacions" />
        <Metric label="Ràtio de Sharpe 3 anys" value={fmtSharpe(f.sharpe3Y)}
          note={`Rendiment per unitat de risc, amb ${num(FACTSHEET_RISK_FREE)} % sense risc`} className={tone(f.sharpe3Y)} />
        <Metric label={`Caiguda màxima${f.drawdownYears !== null && f.drawdownYears < 4.99 ? ` (${num(f.drawdownYears, 1)} anys)` : ' 5 anys'}`}
          value={f.maxDrawdown === null ? '—' : f.maxDrawdown === 0 ? 'Cap' : fmtPct(f.maxDrawdown)}
          note={f.drawdownFrom ? `Del ${fDate(f.drawdownFrom)} al ${fDate(f.asOfDate)}, preus de final de mes` : 'Sense prou preus'}
          className={f.maxDrawdown ? 'text-negative' : 'text-ink'} />
      </div>

      <div className="text-xs text-ink-soft space-y-1">
        <p><span className="text-ink font-medium">Font del rendiment i el risc:</span> {f.navSource}.</p>
        {f.firstNavDate && f.lastNavDate && (
          <p className="text-ink-muted">Preus desats del {fDate(f.firstNavDate)} al {fDate(f.lastNavDate)}{f.currency ? ` · ${f.currency}` : ''}.</p>
        )}
      </div>

      {f.warnings.length > 0 && (
        <ul className="bg-warning/[0.05] border border-warning/20 rounded-lg px-4 py-3 text-xs text-ink-soft space-y-1 list-disc pl-6">
          {f.warnings.map(w => <li key={w}>{w}</li>)}
        </ul>
      )}

      {e && (e.regions.length > 0 || e.sectors.length > 0) && (
        <div>
          <h4 className="text-ink font-semibold text-sm">On inverteix</h4>
          <div className="grid sm:grid-cols-2 gap-4 mt-2">
            {[{ t: 'Regions', rows: e.regions }, { t: 'Sectors', rows: e.sectors }].filter(x => x.rows.length).map(x => (
              <div key={x.t}>
                <p className="text-ink-muted text-[11px] mb-1">{x.t} (part en accions)</p>
                {x.rows.map(r => (
                  <div key={r.label} className="flex justify-between text-xs py-0.5 border-b border-line last:border-0">
                    <span className="text-ink-soft">{r.label}</span><span className="tabular-nums text-ink">{num(r.pct, 1)} %</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
          <p className="text-ink-muted text-[10px] mt-2">Font: {e.source} (dades del {fDate(e.asOf)}).</p>
        </div>
      )}

      {data.drawdowns && data.drawdowns.episodes.length > 0 && (
        <div>
          <h4 className="text-ink font-semibold text-sm mb-2">Les caigudes més grans de la seva història</h4>
          <FundDrawdownCard d={data.drawdowns} />
        </div>
      )}

      <p className="text-ink-muted text-[10px] leading-relaxed border-t border-line pt-3">
        <span className="font-semibold">Com es calcula.</span> {FACTSHEET_METHOD} Aquesta fitxa és informativa i no és una recomanació de compra o venda.
      </p>
    </div>
  );
}

/** Finestra amb la fitxa d'un fons (la carrega en obrir-se). */
export function FactsheetModal({ isin, name, onClose, extra }: {
  isin: string; name: string; onClose: () => void; extra?: React.ReactNode;
}) {
  const [data, setData]   = useState<FactsheetData | null>(null);
  const [error, setError] = useState('');
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') onCloseRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    let alive = true;
    fetch(`/api/client/fund-factsheet?isin=${encodeURIComponent(isin)}`, { cache: 'no-store' })
      .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? 'Dades no disponibles'); return j; })
      .then(d => { if (alive) setData(d); })
      .catch((e: Error) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [isin]);

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog" aria-modal="true" aria-labelledby="factsheet-title"
      onClick={ev => { if (ev.target === ev.currentTarget) onClose(); }}>
      <div className="bg-surface border border-line sm:rounded-xl w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <h2 id="factsheet-title" className="text-ink font-bold text-lg leading-snug">{data?.factsheet.name ?? name}</h2>
            <p className="text-ink-muted text-xs mt-0.5">{isin}{data?.factsheet.category ? ` · ${data.factsheet.category}` : ''}</p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Tancar"
            className="text-ink-muted hover:text-ink rounded p-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>
        {error && <p className="text-negative text-sm py-6" role="alert">{error}</p>}
        {!error && !data && (
          <div className="flex justify-center py-12" role="status" aria-label="Carregant">
            <div className="w-5 h-5 border-2 border-accent border-t-transparent rounded-full animate-spin" />
          </div>
        )}
        {data && <FactsheetBody data={data} />}
        {extra && <div className="mt-5">{extra}</div>}
      </div>
    </div>
  );
}
