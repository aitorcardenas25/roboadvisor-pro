import Link from 'next/link';
import type { Metadata } from 'next';
import { consentText } from '@/lib/betaConsent';

export const metadata: Metadata = {
  title: 'Política de Privacitat — Factor OTC',
  robots: { index: false, follow: false },
};

// La política de privacitat de la beta surt del MATEIX text que el client accepta
// al primer accés (lib/betaConsent.ts), perquè no es puguin contradir. Abans
// aquesta pàgina parlava de Stripe, newsletter i "serveis contractats", que no
// formen part de la beta.
export const dynamic = 'force-dynamic';

export default function PrivacitatPage() {
  const t = consentText();
  return (
    <div className="theme-client min-h-screen bg-canvas text-ink">
      <header className="border-b border-line bg-surface">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-baseline gap-1.5">
            <span className="font-semibold text-lg text-ink">Factor</span>
            <span className="text-lg text-accent">OTC</span>
          </Link>
          <Link href="/" className="text-sm text-ink-muted hover:text-ink">← Tornar</Link>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
        <h1 className="text-2xl sm:text-3xl font-semibold mb-2">Política de privacitat</h1>
        <p className="text-sm text-ink-muted mb-10">Beta privada · versió del text {t.version}</p>

        {t.sections.map(s => (
          <section key={s.title} className="mb-8">
            <h2 className="font-semibold text-lg mb-2">{s.title}</h2>
            <p className="text-ink-soft leading-relaxed">{s.body}</p>
          </section>
        ))}

        <section className="mb-8">
          <h2 className="font-semibold text-lg mb-2">Extracte del banc (opcional)</h2>
          <p className="text-ink-soft leading-relaxed">
            Si vols veure en què gastes de debò, pots pujar els moviments del teu compte a «Les meves finances», o enviar-los a l&apos;Aitor perquè els pugi ell.
            El fitxer es llegeix al teu navegador: no se n&apos;envien números de compte ni de targeta, ni el saldo. L&apos;Aitor veu els moviments (data, concepte, import)
            per revisar-ne les categories; cap altra persona hi té accés. Quan els aprova, només es guarden els totals per mes i categoria i els moviments s&apos;esborren.
            Ho pots esborrar tot quan vulguis des de la mateixa pantalla.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="font-semibold text-lg mb-2">Cookies</h2>
          <p className="text-ink-soft leading-relaxed">
            Només fem servir cookies tècniques per mantenir la sessió oberta. No fem servir cookies de seguiment, analítica de tercers ni publicitat.
            Més detalls a la <Link href="/cookies" className="text-accent underline">política de cookies</Link>.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="font-semibold text-lg mb-2">Les teves dades des de l&apos;app</h2>
          <p className="text-ink-soft leading-relaxed">
            Si tens compte, pots descarregar les teves dades i demanar-ne l&apos;eliminació des de{' '}
            <Link href="/client/finances" className="text-accent underline">Les meves finances</Link>.
          </p>
        </section>
      </main>

      <footer className="border-t border-line px-4 py-6 text-center text-ink-muted text-xs">
        © {new Date().getFullYear()} Factor OTC · <Link href="/privacitat" className="hover:text-ink">Privacitat</Link> ·{' '}
        <Link href="/cookies" className="hover:text-ink">Cookies</Link>
      </footer>
    </div>
  );
}
