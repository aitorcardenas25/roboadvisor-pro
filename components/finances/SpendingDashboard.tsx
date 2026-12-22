'use client';

// Dashboard de «Les meves finances»: d'on venen els ingressos i en què se'n va
// la despesa, en euros i en %. Pot mostrar el que el client ha declarat o el
// que diu l'extracte del banc (un cop l'Aitor l'ha revisat i aprovat).
// Tot el càlcul és a lib/spending.ts; aquí només es pinta.
import { useMemo, useState } from 'react';
import { declaredView, bankView, monthlyTotals, variableGap, averageMonths, monthLabel, type BankSummary, type Bar, type DashboardView } from '@/lib/spending';

const card = 'bg-surface border border-line rounded-xl p-5';
const eur = (n: number) => n.toLocaleString('ca-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 0 });
const pct = (n: number) => `${n.toLocaleString('ca-ES', { maximumFractionDigits: 1 })} %`;

export default function SpendingDashboard({ data, audience = 'client', onEditCategories }: {
  data: Record<string, unknown>;
  audience?: 'client' | 'admin';
  /** Obre el formulari per desglossar la despesa per categories */
  onEditCategories?: () => void;
}) {
  const summary = (data.bankSummary && typeof data.bankSummary === 'object') ? data.bankSummary as BankSummary : null;
  const hasBank = !!summary?.months?.length;
  const [source, setSource] = useState<'declarat' | 'banc'>(hasBank ? 'banc' : 'declarat');
  const [month, setMonth] = useState('mitjana');

  const declared = useMemo(() => declaredView(data), [data]);
  const bank = useMemo(() => (hasBank ? bankView(summary, month) : null), [hasBank, summary, month]);
  const totals = useMemo(() => monthlyTotals(summary), [summary]);
  const gap = useMemo(() => variableGap(data, summary), [data, summary]);
  const v: DashboardView | null = source === 'banc' && bank ? bank : declared;

  if (!declared && !hasBank) return null;
  const you = audience === 'client';

  return (
    <section className="space-y-4" aria-labelledby="dashboard-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="dashboard-title" className="text-ink font-semibold">{you ? 'On van els teus diners' : 'On van els diners del client'}</h2>
          <p className="text-ink-muted text-xs mt-0.5">{v?.period}</p>
        </div>
        {hasBank && (
          <div className="inline-flex rounded-lg bg-subtle p-0.5 text-xs" role="tablist" aria-label="Font de les dades">
            {([['banc', 'Segons el banc'], ['declarat', you ? 'El que has declarat' : 'Declarat']] as const).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={source === k} onClick={() => setSource(k)}
                className={`px-3 py-1.5 rounded-md ${source === k ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'}`}>
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {source === 'banc' && hasBank && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Mes">
          {[{ key: 'mitjana', label: averageMonths(summary!.months).length > 1 ? 'Mitjana' : 'Resum' }, ...summary!.months.map(m => ({ key: m.month, label: monthLabel(m.month) + (m.partial ? ' (parcial)' : '') }))]
            .map(o => (
              <button key={o.key} type="button" onClick={() => setMonth(o.key)} aria-pressed={month === o.key}
                className={`px-2.5 py-1 rounded-full border text-xs ${month === o.key ? 'border-accent text-accent bg-accent-soft' : 'border-line text-ink-muted hover:text-ink'}`}>
                {o.label}
              </button>
            ))}
        </div>
      )}

      {v && (
        <>
          <div className="grid grid-cols-3 gap-3">
            <Kpi label="Ingressos" value={eur(v.totalIncome)} />
            <Kpi label="Despeses" value={eur(v.totalSpending)} />
            <Kpi label={v.saved >= 0 ? 'Et queda' : 'Et falta'} value={eur(Math.abs(v.saved))}
              note={v.savedPct === null ? undefined : `${pct(Math.abs(v.savedPct))} dels ingressos`} tone={v.saved >= 0 ? 'positive' : 'negative'} />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-5 gap-4 md:items-start">
            <div className={`${card} md:col-span-2`}>
              <h3 className="text-ink-soft text-xs mb-4">D&apos;on venen els ingressos</h3>
              <Bars bars={v.income} empty="Sense ingressos en aquest període." />
            </div>
            <div className={`${card} md:col-span-3`}>
              <h3 className="text-ink-soft text-xs mb-4">En què se&apos;n van <span className="text-ink-muted">(% sobre el total de despesa)</span></h3>
              <Bars bars={v.spending} empty="Sense despeses en aquest període." />
              {v.credits > 0 && (
                <p className="text-ink-muted text-xs mt-3">Devolucions de compres d&apos;un altre mes: −{eur(v.credits)}, ja restades del total de despeses.</p>
              )}
              {v.coarse && (
                <p className="text-ink-muted text-xs mt-4">
                  {you ? 'Només tenim el total de fixes i variables. ' : 'El client només ha donat fixes i variables. '}
                  {onEditCategories
                    ? <button type="button" onClick={onEditCategories} className="text-accent hover:underline">Desglossa-ho per categories</button>
                    : 'Es pot desglossar per categories a «Les meves dades».'}
                  {you ? ' (menjar, oci, transport…) o puja l\'extracte del banc.' : ''}
                </p>
              )}
            </div>
          </div>
        </>
      )}

      {source === 'banc' && totals.length > 1 && <MonthlyChart rows={totals} active={month} onPick={setMonth} />}

      {source === 'banc' && gap && Math.abs(gap.diff) >= 20 && (
        <p className={`text-sm rounded-lg px-4 py-3 ${gap.diff > 0 ? 'bg-warning/10 text-ink' : 'bg-positive/10 text-ink'}`}>
          {you ? 'Has declarat' : 'Ha declarat'} {eur(gap.declared)} de despesa variable al mes. Segons el banc, la mitjana és {eur(gap.real)}
          {' '}({gap.diff > 0 ? '+' : '−'}{eur(Math.abs(gap.diff))}{gap.declared > 0 ? `, ${gap.diffPct > 0 ? '+' : ''}${gap.diffPct} %` : ''}).
          {gap.diff > 0 && you ? ' Val la pena actualitzar «Les meves dades» perquè el pressupost i el fons d\'emergència siguin realistes.' : ''}
        </p>
      )}
      {source === 'banc' && (
        <p className="text-ink-muted text-xs">
          No compten com a despesa els traspassos entre comptes propis, el rebut de la targeta de crèdit (les compres ja hi surten una a una) ni les aportacions a fons. Els Bizums i l&apos;efectiu no diuen en què s&apos;han gastat.
        </p>
      )}
    </section>
  );
}

function Kpi({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: 'positive' | 'negative' }) {
  return (
    <div className="bg-surface border border-line rounded-xl px-4 py-3">
      <p className="text-ink-muted text-xs">{label}</p>
      <p className={`font-bold text-lg sm:text-xl tabular-nums ${tone === 'negative' ? 'text-negative' : tone === 'positive' ? 'text-positive' : 'text-ink'}`}>{value}</p>
      {note && <p className="text-ink-muted text-xs">{note}</p>}
    </div>
  );
}

function Bars({ bars, empty }: { bars: Bar[]; empty: string }) {
  if (!bars.length) return <p className="text-ink-muted text-sm">{empty}</p>;
  const max = Math.max(...bars.map(b => b.amount), 1);
  return (
    <ul className="space-y-3">
      {bars.map(b => (
        <li key={b.key}>
          <div className="flex items-baseline justify-between gap-3 text-sm mb-1">
            <span className="text-ink-soft truncate">{b.label}</span>
            <span className="text-ink tabular-nums whitespace-nowrap">{eur(b.amount)} <span className="text-ink-muted text-xs">{pct(b.pct)}</span></span>
          </div>
          <div className="h-2 rounded-full bg-subtle overflow-hidden" aria-hidden>
            <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(2, (b.amount / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function MonthlyChart({ rows, active, onPick }: { rows: ReturnType<typeof monthlyTotals>; active: string; onPick: (m: string) => void }) {
  const max = Math.max(...rows.flatMap(r => [r.income, r.spending]), 1);
  return (
    <div className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h3 className="text-ink-soft text-xs">Mes a mes</h3>
        <div className="flex gap-4 text-xs text-ink-muted">
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-accent" />Ingressos</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-ink-muted/60" />Despeses</span>
        </div>
      </div>
      <div className="flex items-end gap-3 h-40 overflow-x-auto">
        {rows.map(r => (
          <button key={r.month} type="button" onClick={() => onPick(r.month)} aria-pressed={active === r.month}
            title={`${r.label}: ingressos ${eur(r.income)}, despeses ${eur(r.spending)}`}
            className={`flex-1 min-w-[3.5rem] h-full flex flex-col justify-end items-center gap-1 rounded-md px-1 ${active === r.month ? 'bg-subtle' : 'hover:bg-subtle/60'}`}>
            <div className="flex items-end gap-1 w-full justify-center flex-1">
              <div className="w-3 sm:w-4 rounded-t bg-accent" style={{ height: `${(r.income / max) * 100}%` }} />
              <div className="w-3 sm:w-4 rounded-t bg-ink-muted/60" style={{ height: `${(r.spending / max) * 100}%` }} />
            </div>
            <span className="text-[11px] text-ink-muted whitespace-nowrap">{r.label.split(' ')[0].slice(0, 3)}{r.partial ? '*' : ''}</span>
          </button>
        ))}
      </div>
      {rows.some(r => r.partial) && <p className="text-ink-muted text-xs mt-2">* Mes incomplet a l&apos;extracte: no entra a la mitjana.</p>}
    </div>
  );
}
