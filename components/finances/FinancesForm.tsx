'use client';

// Formulari perquè el client ompli el pressupost i els objectius des del portal,
// sense haver de baixar i omplir l'Excel. Desa a PUT /api/client/finances.
import { useState } from 'react';
import { DECLARABLE_KEYS, SPENDING_CATEGORIES } from '@/lib/spending';

interface IncomeRow { label: string; amount: string }

type Horizon = 'curt' | 'mitja' | 'llarg';
interface GoalRow { horizon: Horizon; description: string; amount: string; targetYear: string }

const MONEY_FIELDS = [
  { key: 'monthlyNetIncome',        label: 'Ingressos nets al mes',        hint: 'El que cobres a final de mes, després d\'impostos.' },
  { key: 'monthlyOtherIncome',      label: 'Altres ingressos al mes',      hint: 'Diners que no són el sou: un extra (p. ex. d\'entrenar a futbol), un lloguer… Una mitjana. Si no en tens, deixa-ho en blanc.' },
  { key: 'monthlyFixedExpenses',    label: 'Despeses fixes al mes',        hint: 'Lloguer o hipoteca, subministraments, assegurances, transport…' },
  { key: 'monthlyVariableExpenses', label: 'Despeses variables al mes',    hint: 'Menjar fora, oci, compres, viatges… (una mitjana).' },
  { key: 'monthlyDebtPayments',     label: 'Quotes de préstecs al mes',    hint: 'Cotxe, targetes, préstecs personals. Si no en tens, 0.' },
  { key: 'currentSavings',          label: 'Estalvi que ja tens',          hint: 'Diners al compte o en dipòsits que podries fer servir demà.' },
] as const;

const EMPLOYMENT = [
  { value: '',            label: 'Tria una opció' },
  { value: 'indefinit',   label: 'Contracte indefinit' },
  { value: 'temporal',    label: 'Contracte temporal' },
  { value: 'autonom',     label: 'Autònom' },
  { value: 'sense-feina', label: 'Sense feina ara mateix' },
];

const HORIZONS: { value: Horizon; label: string }[] = [
  { value: 'curt',  label: 'Curt (0-12 mesos)' },
  { value: 'mitja', label: 'Mitjà (1-5 anys)' },
  { value: 'llarg', label: 'Llarg (+5 anys)' },
];

const input = 'w-full bg-subtle border border-line rounded-lg px-3 py-2 text-ink text-sm focus:outline-none focus:border-accent/60';
const card  = 'bg-surface border border-line rounded-xl p-5';

const str = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : '');

function toGoalRows(v: unknown): GoalRow[] {
  if (!Array.isArray(v)) return [];
  return v.map((g: Record<string, unknown>) => ({
    horizon:     (['curt', 'mitja', 'llarg'].includes(g?.horizon as string) ? g.horizon : 'mitja') as Horizon,
    description: typeof g?.description === 'string' ? g.description : '',
    amount:      str(g?.amount),
    targetYear:  str(g?.targetYear),
  }));
}

export default function FinancesForm({ data, onSaved, onCancel, endpoint = '/api/client/finances', title = 'Les meves dades', openCategories = false }: {
  data: Record<string, unknown>;
  /** Obre directament el desglossament per categories */
  openCategories?: boolean;
  /** On es desa: el client, el seu; l'assessor, /api/admin/clients/{id}/finances. */
  endpoint?: string;
  title?: string;
  onSaved: (data: Record<string, unknown>) => void;
  onCancel?: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(MONEY_FIELDS.map(f => [f.key, str(data[f.key])])));
  const [employment, setEmployment] = useState(typeof data.employmentType === 'string' ? data.employmentType : '');
  const [goals, setGoals]   = useState<GoalRow[]>(() => toGoalRows(data.goals));
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState('');
  const initialCats = (data.spendingByCategory && typeof data.spendingByCategory === 'object') ? data.spendingByCategory as Record<string, unknown> : {};
  const [cats, setCats] = useState<Record<string, string>>(() => Object.fromEntries(DECLARABLE_KEYS.map(k => [k, str(initialCats[k])])));
  const [showCats, setShowCats] = useState(openCategories || Object.values(initialCats).some(v => typeof v === 'number'));
  const [incomes, setIncomes] = useState<IncomeRow[]>(() => Array.isArray(data.otherIncomeSources)
    ? (data.otherIncomeSources as { label?: string; amount?: number }[]).map(r => ({ label: r.label ?? '', amount: str(r.amount) })) : []);

  const parse = (v: string) => { const t = v.trim().replace(',', '.'); return t === '' ? null : Number(t); };
  const catSum = (kind: 'fixa' | 'variable') => DECLARABLE_KEYS.filter(k => SPENDING_CATEGORIES[k].kind === kind)
    .reduce((s, k) => s + (parse(cats[k]) ?? 0), 0);
  const catsFilled = showCats && DECLARABLE_KEYS.some(k => cats[k].trim() !== '');
  const incomesFilled = incomes.some(r => r.label.trim() || r.amount.trim());
  const computed: Record<string, number | undefined> = {
    monthlyFixedExpenses:    catsFilled ? Math.round(catSum('fixa') * 100) / 100 : undefined,
    monthlyVariableExpenses: catsFilled ? Math.round(catSum('variable') * 100) / 100 : undefined,
    monthlyOtherIncome:      incomesFilled ? Math.round(incomes.reduce((s, r) => s + (parse(r.amount) ?? 0), 0) * 100) / 100 : undefined,
  };

  const hasOldTotal = typeof data.monthlyExpenses === 'number' && data.monthlyFixedExpenses === undefined;

  function setGoal(i: number, patch: Partial<GoalRow>) {
    setGoals(gs => gs.map((g, j) => (j === i ? { ...g, ...patch } : g)));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const body: Record<string, unknown> = {};
    for (const f of MONEY_FIELDS) {
      if (computed[f.key] !== undefined) { body[f.key] = computed[f.key]; continue; }
      const raw = values[f.key].trim().replace(',', '.');
      if (raw === '') { body[f.key] = null; continue; }
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) { setError(`${f.label}: ha de ser un número de 0 o més.`); return; }
      body[f.key] = n;
    }
    body.employmentType = employment || null;
    const cleanGoals = [];
    for (const g of goals) {
      if (!g.description.trim()) continue;
      const amount = g.amount.trim() === '' ? undefined : Number(g.amount.replace(',', '.'));
      const year   = g.targetYear.trim() === '' ? undefined : Number(g.targetYear);
      if (amount !== undefined && (!Number.isFinite(amount) || amount < 0)) { setError(`Objectiu "${g.description}": l'import no és vàlid.`); return; }
      if (year !== undefined && (!Number.isInteger(year) || year < 2000 || year > 2100)) { setError(`Objectiu "${g.description}": l'any no és vàlid.`); return; }
      cleanGoals.push({ horizon: g.horizon, description: g.description.trim(), amount, targetYear: year });
    }
    body.goals = cleanGoals;

    if (catsFilled) {
      const sc: Record<string, number> = {};
      for (const k of DECLARABLE_KEYS) {
        const n = parse(cats[k]);
        if (n === null) continue;
        if (!Number.isFinite(n) || n < 0) { setError(`${SPENDING_CATEGORIES[k].label}: ha de ser un número de 0 o més.`); return; }
        sc[k] = n;
      }
      body.spendingByCategory = sc;
    } else if (Object.keys(initialCats).length) body.spendingByCategory = {};

    if (incomesFilled) {
      const rows = [];
      for (const r of incomes) {
        if (!r.label.trim() && !r.amount.trim()) continue;
        const n = parse(r.amount);
        if (!r.label.trim()) { setError('Posa un nom a cada ingrés (p. ex. «Extra futbol»).'); return; }
        if (n === null || !Number.isFinite(n) || n < 0) { setError(`Ingrés «${r.label}»: l'import no és vàlid.`); return; }
        rows.push({ label: r.label.trim(), amount: n });
      }
      body.otherIncomeSources = rows;
    } else if (Array.isArray(data.otherIncomeSources) && data.otherIncomeSources.length) body.otherIncomeSources = [];

    setSaving(true);
    try {
      const r = await fetch(endpoint, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.issues?.[0]?.message ?? j.error ?? 'No s\'han pogut desar les dades.');
      onSaved(j.data ?? {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No s\'han pogut desar les dades.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className={`${card} space-y-5`}>
      <div>
        <h2 className="text-ink font-semibold">{title}</h2>
        <p className="text-ink-muted text-xs mt-1">Xifres aproximades i mensuals. Si no saps alguna dada, deixa-la en blanc.</p>
      </div>

      {hasOldTotal && (
        <p className="text-warning/80 text-xs">
          Ara tens només la despesa total ({str(data.monthlyExpenses)} €). Si separes fixes i variables, el pressupost serà més precís.
        </p>
      )}

      <div className="grid sm:grid-cols-2 gap-4">
        {MONEY_FIELDS.map(f => (
          <label key={f.key} className="block">
            <span className="text-ink-soft text-sm">{f.label} (€)</span>
            <input type="number" inputMode="decimal" min={0} step="any" className={`${input} mt-1 disabled:opacity-60`}
              disabled={computed[f.key] !== undefined}
              value={computed[f.key] !== undefined ? String(computed[f.key]) : values[f.key]} onChange={e => setValues(v => ({ ...v, [f.key]: e.target.value }))} />
            <span className="text-ink-muted text-xs">{computed[f.key] !== undefined
              ? (f.key === 'monthlyOtherIncome' ? 'Suma dels ingressos que has detallat a sota.' : 'Suma de les categories que has detallat a sota.')
              : f.hint}</span>
          </label>
        ))}
        <label className="block">
          <span className="text-ink-soft text-sm">Situació laboral</span>
          <select className={`${input} mt-1`} value={employment} onChange={e => setEmployment(e.target.value)}>
            {EMPLOYMENT.map(o => <option key={o.value} value={o.value} className="bg-surface">{o.label}</option>)}
          </select>
          <span className="text-ink-muted text-xs">Serveix per calcular quants mesos ha de cobrir el fons d&apos;emergència.</span>
        </label>
      </div>

      <div>
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-ink-soft text-sm font-semibold">D&apos;on venen els altres ingressos <span className="text-ink-muted font-normal">(opcional)</span></h3>
          {incomes.length < 8 && (
            <button type="button" onClick={() => setIncomes(r => [...r, { label: '', amount: '' }])} className="text-accent text-xs hover:underline">+ Afegir ingrés</button>
          )}
        </div>
        {incomes.length === 0 && <p className="text-ink-muted text-xs">Per exemple: un extra d&apos;entrenar a futbol, classes particulars, un lloguer. El dashboard els mostrarà per separat.</p>}
        <div className="space-y-2">
          {incomes.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_7rem_auto] gap-2 items-end">
              <label className="block"><span className="text-ink-muted text-xs">Què és</span>
                <input className={input} maxLength={60} value={r.label} onChange={e => setIncomes(rs => rs.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} /></label>
              <label className="block"><span className="text-ink-muted text-xs">€ al mes</span>
                <input type="number" inputMode="decimal" min={0} className={input} value={r.amount} onChange={e => setIncomes(rs => rs.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} /></label>
              <button type="button" onClick={() => setIncomes(rs => rs.filter((_, j) => j !== i))} className="text-ink-muted hover:text-negative text-xs py-2" aria-label={`Treure l'ingrés ${i + 1}`}>Treure</button>
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-ink-soft text-sm font-semibold">En què gastes cada mes <span className="text-ink-muted font-normal">(opcional)</span></h3>
          <button type="button" onClick={() => setShowCats(v => !v)} className="text-accent text-xs hover:underline">
            {showCats ? 'Amagar el desglossament' : 'Desglossar per categories'}
          </button>
        </div>
        {!showCats && <p className="text-ink-muted text-xs">Si ho desglosses (menjar, oci, transport…), el dashboard et mostrarà el % de cada cosa i les fixes i variables se sumaran soles.</p>}
        {showCats && (
          <>
            <p className="text-ink-muted text-xs mb-3">Una mitjana al mes. Deixa en blanc el que no tinguis. Fixes ara: {catSum('fixa').toLocaleString('ca-ES')} € · variables: {catSum('variable').toLocaleString('ca-ES')} €.</p>
            {(['fixa', 'variable'] as const).map(kind => (
              <div key={kind} className="mb-3">
                <p className="text-ink-muted text-xs uppercase tracking-wide mb-1.5">{kind === 'fixa' ? 'Necessitats (compten com a fixes)' : 'Variables'}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
                  {DECLARABLE_KEYS.filter(k => SPENDING_CATEGORIES[k].kind === kind).map(k => (
                    <label key={k} className="grid grid-cols-[1fr_7rem] items-center gap-2">
                      <span className="text-ink-soft text-sm">{SPENDING_CATEGORIES[k].label}</span>
                      <input type="number" inputMode="decimal" min={0} step="any" className={input} aria-label={`${SPENDING_CATEGORIES[k].label} (€ al mes)`}
                        value={cats[k]} onChange={e => setCats(c => ({ ...c, [k]: e.target.value }))} />
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-ink-soft text-sm font-semibold">Objectius</h3>
          {goals.length < 10 && (
            <button type="button" onClick={() => setGoals(gs => [...gs, { horizon: 'mitja', description: '', amount: '', targetYear: '' }])}
              className="text-accent text-xs hover:underline">+ Afegir objectiu</button>
          )}
        </div>
        {goals.length === 0 && <p className="text-ink-muted text-xs">Per exemple: entrada d&apos;un pis, un cotxe, un viatge, la jubilació.</p>}
        <div className="space-y-3">
          {goals.map((g, i) => (
            <div key={i} className="grid grid-cols-2 sm:grid-cols-[9rem_1fr_7rem_6rem_auto] gap-2 items-end">
              <label className="block col-span-2 sm:col-span-1">
                <span className="text-ink-muted text-xs">Termini</span>
                <select className={input} value={g.horizon} onChange={e => setGoal(i, { horizon: e.target.value as Horizon })}>
                  {HORIZONS.map(h => <option key={h.value} value={h.value} className="bg-surface">{h.label}</option>)}
                </select>
              </label>
              <label className="block col-span-2 sm:col-span-1">
                <span className="text-ink-muted text-xs">Què vols aconseguir</span>
                <input className={input} maxLength={200} value={g.description} onChange={e => setGoal(i, { description: e.target.value })} />
              </label>
              <label className="block">
                <span className="text-ink-muted text-xs">Import (€)</span>
                <input type="number" inputMode="decimal" min={0} className={input} value={g.amount} onChange={e => setGoal(i, { amount: e.target.value })} />
              </label>
              <label className="block">
                <span className="text-ink-muted text-xs">Any</span>
                <input type="number" inputMode="numeric" min={2000} max={2100} className={input} value={g.targetYear} onChange={e => setGoal(i, { targetYear: e.target.value })} />
              </label>
              <button type="button" onClick={() => setGoals(gs => gs.filter((_, j) => j !== i))}
                className="col-span-2 sm:col-span-1 text-ink-muted hover:text-negative text-xs py-2" aria-label={`Treure l'objectiu ${i + 1}`}>
                Treure
              </button>
            </div>
          ))}
        </div>
      </div>

      {error && <p className="text-negative text-sm" role="alert">{error}</p>}

      <div className="flex gap-3">
        <button type="submit" disabled={saving}
          className="px-5 py-2 rounded-lg bg-accent text-accent-ink font-semibold text-sm disabled:opacity-50">
          {saving ? 'Desant…' : 'Desar'}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="px-5 py-2 rounded-lg bg-subtle text-ink-soft text-sm hover:bg-subtle-strong">
            Cancel·lar
          </button>
        )}
      </div>
    </form>
  );
}
