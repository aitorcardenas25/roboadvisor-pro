'use client';
// Cost total de la cartera en euros: cost continu (TER, estimat dia a dia) i
// comissions puntuals (subscripció i reemborsament). Es fa servir a «La meva
// cartera» (pestanya Costos) i a la fitxa del client de l'admin.
import { useEffect, useState } from 'react';
import type { CostReport, FundCostRow } from '@/lib/fundCosts';
import { feeLabel } from '@/lib/fundOneOffFees';

const eur = (n: number) => n.toLocaleString('ca-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 0 });
const eur2 = (n: number) => n.toLocaleString('ca-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (n: number) => `${n.toLocaleString('ca-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`;
const fDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('ca-ES', { day: 'numeric', month: 'long', year: 'numeric' });

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="bg-surface border border-line rounded-lg p-4">
      <p className="text-ink-muted text-xs">{label}</p>
      <p className="text-ink font-semibold text-xl tabular-nums mt-1">{value}</p>
      {sub && <p className="text-ink-muted text-[11px] mt-1 leading-snug">{sub}</p>}
    </div>
  );
}

function FundDetail({ r, year }: { r: FundCostRow; year: string }) {
  const years = Object.keys(r.byYear).sort().reverse();
  return (
    <div className="px-3 pb-4 pt-1 text-xs text-ink-soft space-y-2">
      {r.terSource
        ? <p><span className="text-ink-muted">Font del TER:</span> {r.terSource}</p>
        : <p className="text-warning">Encara no tenim el TER oficial d&apos;aquest fons: no compta al total.</p>}
      {r.fees
        ? <p><span className="text-ink-muted">Font de les comissions puntuals:</span> {r.fees.source}</p>
        : <p className="text-ink-muted">Comissions de subscripció i reemborsament: pendents de verificar al document oficial (KID) del fons.</p>}
      {r.fees?.exit.exception && <p><span className="text-ink-muted">Excepció:</span> {r.fees.exit.exception}.</p>}
      {r.fees && (r.fees.entry.kind === 'maxima' && r.fees.entry.pct > 0) && (
        <p className="text-ink-muted">
          La comissió de subscripció del KID és un màxim: la decideix qui et ven el fons (banc o plataforma) i molts no la cobren.
          Si te la cobren, surt a l&apos;extracte de la compra i es compta a «Registrades a les operacions».
        </p>
      )}
      {r.pendingExit && (
        <p className="text-warning">
          Ara mateix tens {r.pendingExit.quantity.toLocaleString('ca-ES', { maximumFractionDigits: 4 })} participacions ({eur(r.pendingExit.value)}) que pagarien uns {eur2(r.pendingExit.fee)} de comissió
          de reemborsament si les venguessis avui. A partir del {fDate(r.pendingExit.until)} ja no en pagarien.
        </p>
      )}
      {r.transferSells > 0 && (
        <p className="text-ink-muted">Hi ha {r.transferSells} venda{r.transferSells > 1 ? 'es' : ''} per traspàs: no s&apos;hi compta comissió de reemborsament perquè pot estar exempta segons el fons de destinació.</p>
      )}
      {r.missingPrice && <p className="text-ink-muted">Hi ha dies sense valor liquidatiu oficial: el cost acumulat d&apos;aquest fons pot quedar una mica curt.</p>}
      {years.length > 0 && (
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {years.map(y => (
            <span key={y} className="tabular-nums">{y === year ? `${y} (fins avui)` : y}: <span className="text-ink font-medium">{eur2(r.byYear[y])}</span></span>
          ))}
        </div>
      )}
    </div>
  );
}

export default function PortfolioCosts({ url, audience = 'client' }: { url: string; audience?: 'client' | 'admin' }) {
  const [report, setReport] = useState<CostReport | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(url, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { report: CostReport | null }) => { if (alive) { setReport(d.report); setState('ok'); } })
      .catch(() => alive && setState('error'));
    return () => { alive = false; };
  }, [url]);

  if (state === 'loading') return <div className="bg-surface border border-line rounded-lg p-5 text-ink-muted text-sm">Calculant els costos…</div>;
  if (state === 'error') return <div className="bg-surface border border-line rounded-lg p-5 text-negative text-sm">No s&apos;han pogut calcular els costos. Torna-ho a provar més tard.</div>;
  if (!report || (!report.rows.length && !report.stocks.length)) {
    return <div className="bg-surface border border-line rounded-lg p-5 text-ink-muted text-sm">Encara no hi ha cap fons a la cartera.</div>;
  }

  const t = report.totals;
  const you = audience === 'client' ? 'la teva cartera' : 'la cartera del client';
  const oneOff = t.entryEstimated + t.exitEstimated + t.recordedCommissions;
  const years = Object.keys(t.byYear).sort().reverse();

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-ink font-semibold text-base">Quant costa {you}</h3>
        <p className="text-ink-muted text-xs mt-1">Cost estimat fins al {fDate(report.asOf)}, amb els valors liquidatius oficials de cada dia.</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label={`Cost estimat del ${report.year}`} value={eur(t.ytdCost)} sub={`De l'1 de gener a avui, pel TER dels fons`} />
        <Stat label="Cost d'un any al valor d'avui" value={eur(t.annualCost)}
          sub={t.weightedTer !== null ? `${pct(t.weightedTer)} de ${eur(t.value)} en fons` : undefined} />
        <Stat label="En 10 anys, si no canvies res" value={eur(t.tenYears)} sub="Amb el valor d'avui; si la cartera creix, el cost també creix" />
        <Stat label="Comissions puntuals" value={eur(oneOff)} sub="Subscripció, reemborsament i les registrades a les operacions" />
      </div>

      <div className="bg-surface border border-line rounded-lg p-5 text-xs text-ink-soft leading-relaxed space-y-2">
        <p className="text-ink font-semibold text-sm">Com es calcula</p>
        <p>
          <span className="text-ink font-medium">Cost continu (TER).</span>{' '}Cada fons cobra una comissió anual (gestió, dipositari i altres despeses).
          No la veuràs mai cobrada a l&apos;extracte: el fons la descompta <span className="text-ink font-medium">cada dia, una mica</span>, del seu valor liquidatiu.
          Per això l&apos;import és una <span className="text-ink font-medium">estimació</span>: saldo de cada dia × TER ÷ 365. No és una dada del banc.
        </p>
        <p>
          <span className="text-ink font-medium">Comissions puntuals.</span>{' '}Es cobren una sola vegada: la de subscripció quan compres i la de reemborsament quan vens,
          si el fons en té. Aquestes sí que surten a l&apos;extracte de l&apos;operació.
        </p>
        <p className="text-ink-muted">La comissió de custòdia del dipositari ja és dins del TER. Si el banc o el bròquer cobra custòdia a part, surt al seu extracte i no s&apos;inclou aquí.</p>
      </div>

      {report.rows.length > 0 && (
        <div className="bg-surface border border-line rounded-lg p-5">
          <h4 className="text-ink font-semibold text-sm mb-3">Cost per fons</h4>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-ink-muted border-b border-line text-left">
                  <th className="font-medium py-2 pr-2">Fons</th>
                  <th className="font-medium py-2 px-2 text-right">TER</th>
                  <th className="font-medium py-2 px-2 text-right hidden sm:table-cell">Valor avui</th>
                  <th className="font-medium py-2 px-2 text-right">Cost {report.year}</th>
                  <th className="font-medium py-2 px-2 text-right hidden sm:table-cell">Cost d&apos;un any</th>
                  <th className="font-medium py-2 px-2 hidden md:table-cell">Subscripció</th>
                  <th className="font-medium py-2 pl-2 hidden md:table-cell">Reemborsament</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map(r => {
                  const k = r.isin;
                  const isOpen = open === k;
                  return (
                    <FundRows key={k} r={r} year={report.year} open={isOpen} onToggle={() => setOpen(isOpen ? null : k)} />
                  );
                })}
                <tr className="font-semibold text-ink">
                  <td className="py-2 pr-2">Total amb TER conegut</td>
                  <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap">{t.weightedTer !== null ? pct(t.weightedTer) : '—'}</td>
                  <td className="py-2 px-2 text-right tabular-nums hidden sm:table-cell">{eur(t.value)}</td>
                  <td className="py-2 px-2 text-right tabular-nums">{eur2(t.ytdCost)}</td>
                  <td className="py-2 px-2 text-right tabular-nums hidden sm:table-cell">{eur2(t.annualCost)}</td>
                  <td className="hidden md:table-cell" /><td className="hidden md:table-cell" />
                </tr>
              </tbody>
            </table>
          </div>
          <p className="text-ink-muted text-[11px] mt-2">Toca un fons per veure la font oficial de cada comissió i el cost de cada any.</p>
          {report.missingPrices.length > 0 && (
            <p className="text-warning text-[11px] mt-1">Sense valors liquidatius a l&apos;app (no es pot calcular el cost; no compten al total): {report.missingPrices.join(', ')}.</p>
          )}
          {report.missingTer.length > 0 && (
            <p className="text-warning text-[11px] mt-1">Sense TER oficial encara (no compten al total): {report.missingTer.join(', ')}.</p>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {years.length > 0 && (
          <div className="bg-surface border border-line rounded-lg p-5">
            <h4 className="text-ink font-semibold text-sm mb-3">Cost estimat de cada any</h4>
            <table className="w-full text-xs">
              <tbody>
                {years.map(y => (
                  <tr key={y} className="border-b border-line last:border-0">
                    <td className="py-2 text-ink-soft">{y === report.year ? `${y} (fins avui)` : y}</td>
                    <td className="py-2 text-right text-ink font-medium tabular-nums">{eur2(t.byYear[y])}</td>
                  </tr>
                ))}
                <tr><td className="pt-2 text-ink-muted">Total des de la primera compra</td><td className="pt-2 text-right text-ink font-semibold tabular-nums">{eur2(t.totalCost)}</td></tr>
              </tbody>
            </table>
          </div>
        )}

        <div className="bg-surface border border-line rounded-lg p-5">
          <h4 className="text-ink font-semibold text-sm mb-3">Comissions puntuals</h4>
          <table className="w-full text-xs">
            <tbody>
              <tr className="border-b border-line"><td className="py-2 text-ink-soft">Subscripció estimada (comissions fixes del fons)</td><td className="py-2 text-right tabular-nums text-ink">{eur2(t.entryEstimated)}</td></tr>
              <tr className="border-b border-line"><td className="py-2 text-ink-soft">Reemborsament estimat (vendes amb comissió)</td><td className="py-2 text-right tabular-nums text-ink">{eur2(t.exitEstimated)}</td></tr>
              <tr><td className="py-2 text-ink-soft">Registrades a les operacions (bròquer o banc)</td><td className="py-2 text-right tabular-nums text-ink">{eur2(t.recordedCommissions)}</td></tr>
              {t.unallocatedCommissions > 0 && (
                <tr><td className="pb-2 pl-3 text-ink-muted text-[11px]" colSpan={2}>Inclou {eur2(t.unallocatedCommissions)} d&apos;operacions sense fons assignat.</td></tr>
              )}
            </tbody>
          </table>
          <p className="text-ink-muted text-[11px] mt-2">Si una operació ja té la comissió registrada, no se n&apos;afegeix cap estimació: no es compta dues vegades.</p>
          {t.pendingExitFee > 0 && (
            <p className="text-warning text-[11px] mt-2">
              Si avui venguessis les participacions més recents d&apos;alguns fons, pagaries uns {eur2(t.pendingExitFee)} de comissió de reemborsament. El detall és a cada fons.
            </p>
          )}
          {report.missingFees.length > 0 && (
            <p className="text-ink-muted text-[11px] mt-2">Pendents de verificar al KID: {report.missingFees.join(', ')}.</p>
          )}
        </div>
      </div>

      {report.stocks.length > 0 && (
        <p className="text-ink-muted text-xs">
          Les accions ({report.stocks.length}) no tenen comissió de gestió: només paguen la comissió del bròquer en comprar o vendre, que ja és a «Registrades a les operacions».
        </p>
      )}

      {report.reference.annualCost !== null && t.value > 0 && (
        <div className="border border-line rounded-lg p-4 text-xs text-ink-soft leading-relaxed">
          <p className="text-ink font-medium mb-1">Referència informativa</p>
          <p>
            Els fons indexats del catàleg de FACTOR OTC costen de mitjana un {pct(report.reference.equityTer)} (renda variable) i un {pct(report.reference.bondTer)} (renda fixa).
            Amb aquests costos mitjans, un saldo com el de {you} costaria uns {eur(report.reference.annualCost)}{' '}l&apos;any.
            És una dada de context per entendre el cost, no una recomanació de canviar de fons.
          </p>
        </div>
      )}
    </div>
  );
}

function FundRows({ r, year, open, onToggle }: { r: FundCostRow; year: string; open: boolean; onToggle: () => void }) {
  return (
    <>
      <tr className="border-b border-line cursor-pointer hover:bg-subtle/50" onClick={onToggle}>
        <td className="py-2 pr-2 text-ink">
          <span className="inline-flex items-start gap-1.5">
            <svg className={`w-3 h-3 mt-0.5 flex-shrink-0 text-ink-muted transition-transform ${open ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
            <span>{r.name}</span>
          </span>
          {r.noPrices ? <span className="text-warning"> (sense preus)</span> : r.value <= 0 && <span className="text-ink-muted"> (venut)</span>}
        </td>
        <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap">{r.ter !== null ? pct(r.ter) : <span className="text-warning">Pendent</span>}</td>
        <td className="py-2 px-2 text-right tabular-nums hidden sm:table-cell">{r.noPrices ? '—' : eur(r.value)}</td>
        <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap">{r.ytdCost !== null ? eur2(r.ytdCost) : '—'}</td>
        <td className="py-2 px-2 text-right tabular-nums hidden sm:table-cell">{r.annualCost !== null ? eur2(r.annualCost) : '—'}</td>
        <td className="py-2 px-2 hidden md:table-cell">{r.fees ? feeLabel(r.fees.entry) : <span className="text-ink-muted">Pendent</span>}</td>
        <td className="py-2 pl-2 hidden md:table-cell">{r.fees ? feeLabel(r.fees.exit) : <span className="text-ink-muted">Pendent</span>}</td>
      </tr>
      {open && (
        <tr className="border-b border-line bg-subtle/30">
          <td colSpan={7}>
            <div className="md:hidden px-3 pt-2 text-xs text-ink-soft">
              Subscripció: {r.fees ? feeLabel(r.fees.entry) : 'Pendent'} · Reemborsament: {r.fees ? feeLabel(r.fees.exit) : 'Pendent'}
            </div>
            <FundDetail r={r} year={year} />
          </td>
        </tr>
      )}
    </>
  );
}

/** Versió plegable (fitxa del client a l'admin): només calcula quan s'obre. */
export function CollapsibleCosts({ url }: { url: string }) {
  const [opened, setOpened] = useState(false);
  return (
    <details className="bg-surface border border-line rounded-lg p-5" onToggle={e => { if ((e.target as HTMLDetailsElement).open) setOpened(true); }}>
      <summary className="text-ink font-semibold text-sm cursor-pointer">Costos de la cartera (TER i comissions puntuals)</summary>
      {opened && <div className="mt-4"><PortfolioCosts url={url} audience="admin" /></div>}
    </details>
  );
}
