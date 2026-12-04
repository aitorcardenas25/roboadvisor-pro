'use client';

// Opinions dels clients de la beta (botó "Dóna'ns la teva opinió" del portal).
// Per a la decisió del mes 3 i el TFG: com d'útil la troben i si hi pagarien.
import { useEffect, useState } from 'react';
import type { FeedbackRow, FeedbackSummary, WillingToPay } from '@/lib/betaFeedback';

const card = 'bg-surface border border-line rounded-lg p-5';
const WTP: Record<WillingToPay, string> = {
  'no': 'No hi pagaria', 'fins-5': 'Fins a 5 €/mes', 'fins-10': 'Fins a 10 €/mes',
  'mes-10': 'Més de 10 €/mes', 'no-ho-se': 'Encara no ho sé',
};
const PAGE: Record<string, string> = {
  '/client/patrimoni': 'Patrimoni', '/client/cartera': 'Cartera', '/client/finances': 'Finances',
  '/client/informe-inicial': 'Informe', '/client/informes': 'Informes', '/client/guia': 'Guia',
};
const fmtDate = (iso: string) => new Date(iso).toLocaleString('ca-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

type Item = FeedbackRow & { name: string };

export default function FeedbackPanel() {
  const [data, setData]       = useState<{ summary: FeedbackSummary; items: Item[] } | null>(null);
  const [error, setError]     = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/admin/beta/feedback', { cache: 'no-store' })
      .then(async r => { if (!r.ok) throw new Error('No s\'han pogut carregar les opinions.'); return r.json(); })
      .then(setData)
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="flex justify-center py-16" role="status" aria-label="Carregant"><div className="w-5 h-5 border-2 border-accent border-t-transparent rounded-full animate-spin" /></div>;
  if (error || !data) return <p className="text-negative py-16 text-center">{error || 'Sense dades'}</p>;

  const { summary: s, items } = data;
  const answeredPay = Object.values(s.willingToPay).reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-ink font-bold text-xl">Beta · opinions dels clients</h2>
        <p className="text-ink-muted text-sm">El que envien els clients amb el botó &quot;Dóna&apos;ns la teva opinió&quot;. També t&apos;arriba cada opinió per correu.</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          ['Opinions rebudes', `${s.count}${s.count ? ` (de ${s.clients} client${s.clients === 1 ? '' : 's'})` : ''}`],
          ['Utilitat mitjana', s.avgRating !== null ? `${s.avgRating.toLocaleString('ca-ES')} de 5` : '—'],
          ['Pagarien 5 €/mes o més', s.payShare !== null ? `${s.payShare} %` : '—'],
          ['Han contestat si pagarien', `${answeredPay} client${answeredPay === 1 ? '' : 's'}`],
        ].map(([l, v]) => (
          <div key={l} className={card}><p className="text-ink-muted text-xs">{l}</p><p className="text-ink text-lg font-bold mt-1">{v}</p></div>
        ))}
      </div>

      {s.count > 0 && (
        <div className="grid md:grid-cols-2 gap-3">
          <div className={card}>
            <h3 className="text-ink-soft text-xs font-medium mb-3">Puntuacions (totes les opinions)</h3>
            {([5, 4, 3, 2, 1] as const).map(n => (
              <div key={n} className="flex items-center gap-3 text-sm py-0.5">
                <span className="w-4 text-ink-soft">{n}</span>
                <div className="flex-1 h-2 rounded bg-subtle overflow-hidden">
                  <div className="h-full bg-accent" style={{ width: `${s.count ? (s.ratings[n] / s.count) * 100 : 0}%` }} />
                </div>
                <span className="w-6 text-right text-ink-muted">{s.ratings[n]}</span>
              </div>
            ))}
          </div>
          <div className={card}>
            <h3 className="text-ink-soft text-xs font-medium mb-3">Si hi pagarien (darrera resposta de cada client)</h3>
            {(Object.keys(WTP) as WillingToPay[]).map(k => (
              <div key={k} className="flex justify-between text-sm py-0.5 border-b border-line last:border-0">
                <span className="text-ink-soft">{WTP[k]}</span><span className="text-ink font-medium">{s.willingToPay[k]}</span>
              </div>
            ))}
            <p className="text-ink-muted text-xs mt-3">El percentatge de dalt compta qui diu 5 €, 10 € o més, sobre tots els que han contestat la pregunta (també els &quot;no ho sé&quot;).</p>
          </div>
        </div>
      )}

      {items.length === 0 ? (
        <div className={`${card} text-center text-ink-muted`}>Encara no ha arribat cap opinió. El botó surt a baix a la dreta de totes les pàgines del portal del client.</div>
      ) : (
        <div className="space-y-3">
          {items.map(it => (
            <article key={it.id} className={card}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-ink font-medium">{it.name}</p>
                <p className="text-ink-muted text-xs">{fmtDate(it.createdAt)}{it.page ? ` · des de ${PAGE[it.page] ?? it.page}` : ''}</p>
              </div>
              <p className="text-ink-soft text-sm mt-1">
                Utilitat <strong className="text-ink">{it.rating} de 5</strong>
                {it.willingToPay && <> · Pagaria: <strong className="text-ink">{WTP[it.willingToPay]}</strong></>}
              </p>
              {it.useful && (<><p className="text-ink-muted text-xs mt-3">El que li és més útil</p><p className="text-ink-soft text-sm whitespace-pre-wrap">{it.useful}</p></>)}
              {it.confusing && (<><p className="text-ink-muted text-xs mt-3">El que no entén o milloraria</p><p className="text-ink-soft text-sm whitespace-pre-wrap">{it.confusing}</p></>)}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
