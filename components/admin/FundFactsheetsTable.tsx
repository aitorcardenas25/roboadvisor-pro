'use client';
// Fons → Fitxes: les xifres de cada fons que es pot triar, totes fins al mateix
// final de mes, per comparar-los. Clicant un fons s'obre la fitxa sencera.
import { useEffect, useMemo, useState } from 'react';
import { FactsheetModal, fmtPct, fmtSharpe } from '@/components/FundFactsheet';
import { FACTSHEET_METHOD, monthLabel } from '@/lib/fundFactsheet';
import type { FactsheetRow } from '@/lib/fundFactsheetServer';

type SortKey = 'name' | 'ter' | 'return1Y' | 'return3Y' | 'return5Y' | 'volatility3Y' | 'sharpe3Y' | 'maxDrawdown';
const COLS: { key: SortKey; label: string; title?: string }[] = [
  { key: 'name', label: 'Fons' },
  { key: 'ter', label: 'TER' },
  { key: 'return1Y', label: '1 any' },
  { key: 'return3Y', label: '3 anys', title: 'Anualitzada' },
  { key: 'return5Y', label: '5 anys', title: 'Anualitzada' },
  { key: 'volatility3Y', label: 'Volat. 3a' },
  { key: 'sharpe3Y', label: 'Sharpe 3a' },
  { key: 'maxDrawdown', label: 'Caiguda màx.', title: 'Últims 5 anys, preus de final de mes' },
];

export default function FundFactsheetsTable() {
  const [data, setData]     = useState<{ refMonth: string; items: FactsheetRow[] } | null>(null);
  const [error, setError]   = useState('');
  const [q, setQ]           = useState('');
  const [sort, setSort]     = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'name', dir: 1 });
  const [open, setOpen]     = useState<FactsheetRow | null>(null);

  useEffect(() => {
    fetch('/api/admin/fund-factsheets', { cache: 'no-store' })
      .then(async r => { if (!r.ok) throw new Error('No s\'han pogut carregar les fitxes.'); return r.json(); })
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, []);

  const rows = useMemo(() => {
    if (!data) return [];
    const t = q.trim().toLowerCase();
    const list = data.items.filter(f => !t || f.name.toLowerCase().includes(t) || f.isin.toLowerCase().includes(t) || f.category.toLowerCase().includes(t));
    return [...list].sort((a, b) => {
      if (sort.key === 'name') return a.name.localeCompare(b.name, 'ca') * sort.dir;
      const x = a[sort.key], y = b[sort.key];
      if (x === null && y === null) return 0;
      if (x === null) return 1;            // els buits sempre al final
      if (y === null) return -1;
      return (x - y) * sort.dir;
    });
  }, [data, q, sort]);

  if (error) return <p className="text-negative py-16 text-center">{error}</p>;
  if (!data) return <div className="flex justify-center py-16" role="status" aria-label="Carregant"><div className="w-5 h-5 border-2 border-accent border-t-transparent rounded-full animate-spin" /></div>;

  const noTer = data.items.filter(f => f.ter === null).length;
  const noData = data.items.filter(f => f.return1Y === null).length;
  const cell = 'py-2 px-2 text-right tabular-nums whitespace-nowrap';

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-ink font-bold text-xl">Fitxes dels fons</h2>
        <p className="text-ink-muted text-sm">
          {data.items.length} fons, tots calculats fins a final de {monthLabel(data.refMonth)} amb els valors liquidatius oficials.
          {noTer > 0 && <> {noTer} encara no tenen el TER verificat.</>}
          {noData > 0 && <> {noData} no tenen prou preus o no estan al dia.</>}
        </p>
      </div>

      <input value={q} onChange={e => setQ(e.target.value)} placeholder="Cerca per nom, ISIN o categoria"
        className="w-full sm:w-80 rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent" />

      <div className="bg-surface border border-line rounded-lg overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-line text-ink-muted">
              {COLS.map(c => (
                <th key={c.key} title={c.title} className={`font-medium py-2 px-2 ${c.key === 'name' ? 'text-left' : 'text-right'}`}>
                  <button type="button" className="hover:text-ink"
                    onClick={() => setSort(s => ({ key: c.key, dir: s.key === c.key ? (s.dir === 1 ? -1 : 1) : (c.key === 'name' || c.key === 'ter' || c.key === 'volatility3Y' ? 1 : -1) }))}>
                    {c.label}{sort.key === c.key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(f => (
              <tr key={f.isin} onClick={() => setOpen(f)} className="border-b border-line last:border-0 hover:bg-subtle cursor-pointer">
                <td className="py-2 px-2 min-w-[240px]">
                  <button type="button" className="text-left text-ink font-medium hover:text-accent" onClick={e => { e.stopPropagation(); setOpen(f); }}>{f.name}</button>
                  <div className="text-ink-muted text-[10px]">
                    {f.isin}{f.category ? ` · ${f.category}` : ''}{!f.selectable ? ' · només clients actuals' : ''}{f.distribution ? ' · distribució' : ''}
                  </div>
                </td>
                <td className={`${cell} ${f.ter === null ? 'text-warning' : 'text-ink'}`} title={f.terSource ?? 'Pendent de verificar'}>{f.ter === null ? 'Pendent' : `${f.ter.toLocaleString('ca-ES', { minimumFractionDigits: 2 })} %`}</td>
                <td className={`${cell} ${f.return1Y !== null && f.return1Y < 0 ? 'text-negative' : 'text-ink'}`}>{fmtPct(f.return1Y)}</td>
                <td className={`${cell} ${f.return3Y !== null && f.return3Y < 0 ? 'text-negative' : 'text-ink'}`}>{fmtPct(f.return3Y)}</td>
                <td className={`${cell} ${f.return5Y !== null && f.return5Y < 0 ? 'text-negative' : 'text-ink'}`}>{fmtPct(f.return5Y)}</td>
                <td className={`${cell} text-ink`}>{fmtPct(f.volatility3Y, false)}</td>
                <td className={`${cell} text-ink`}>{fmtSharpe(f.sharpe3Y)}</td>
                <td className={`${cell} text-negative`}>{f.maxDrawdown === null ? '—' : f.maxDrawdown === 0 ? 'Cap' : fmtPct(f.maxDrawdown)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-ink-muted text-[11px] leading-relaxed">{FACTSHEET_METHOD} El TER surt del document oficial indicat a cada fons (passa el ratolí per sobre per veure la font).</p>

      {open && <FactsheetModal isin={open.isin} name={open.name} onClose={() => setOpen(null)} />}
    </div>
  );
}
