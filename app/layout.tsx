import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import './globals.css';
import { SessionProviderWrapper } from '@/components/SessionProviderWrapper';
import CookieBanner from '@/components/CookieBanner';
import AutoTranslate from '@/components/i18n/AutoTranslate';
import { LANG_BOOT_SCRIPT } from '@/components/i18n/language';

// Fonts desades al repositori (subconjunt llatí de Google Fonts, llicència OFL):
// amb next/font/google el build depèn de fonts.googleapis.com i a vegades falla
// a Vercel (va passar el 15 i el 16/12/2026 i no es va publicar la versió nova).
const inter = localFont({ src: './fonts/Inter-latin.woff2', weight: '100 900', variable: '--font-inter', display: 'swap' });
// Sistema de disseny A+B (2026-11-18): IBM Plex per a l'admin i les dades.
const plex      = localFont({ src: './fonts/IBMPlexSans-latin.woff2', weight: '400 600', variable: '--font-plex', display: 'swap' });
const plexMono  = localFont({
  src: [
    { path: './fonts/IBMPlexMono-400-latin.woff2', weight: '400' },
    { path: './fonts/IBMPlexMono-500-latin.woff2', weight: '500' },
  ],
  variable: '--font-plex-mono', display: 'swap',
});

export const metadata: Metadata = {
  title: 'Factor OTC — Les teves finances i inversions, en un sol lloc',
  description: "Beta privada per invitació. Consolida el teu patrimoni i segueix la rendibilitat real dels teus fons amb dades oficials. No és un servei d'assessorament financer regulat.",
  // Beta tancada: que no surti a Google fins al llançament.
  robots: { index: false, follow: false },
  openGraph: {
    title: 'Factor OTC — Les teves finances i inversions, en un sol lloc',
    description: "Beta privada per invitació. Consolida el teu patrimoni i segueix la rendibilitat real dels teus fons amb dades oficials. No és un servei d'assessorament financer regulat.",
    type: 'website',
    locale: 'ca_ES',
    siteName: 'Factor OTC',
  },
  twitter: {
    card: 'summary',
    title: 'Factor OTC',
    description: "Beta privada per invitació. Consolida el teu patrimoni i segueix la rendibilitat real dels teus fons amb dades oficials. No és un servei d'assessorament financer regulat.",
  },
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Factor OTC',
  },
  icons: {
    icon: '/icons/icon.svg',
    apple: '/icons/icon.svg',
  },
};

export const viewport: Viewport = {
  themeColor: '#c9a84c',
  width: 'device-width',
  initialScale: 1,
  minimumScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ca" suppressHydrationWarning className={`${inter.variable} ${plex.variable} ${plexMono.variable}`}>
      <head>
        {/* Idioma triat (CA | ES): s'aplica abans de pintar per no veure el català un instant */}
        <script dangerouslySetInnerHTML={{ __html: LANG_BOOT_SCRIPT }} />
      </head>
      <body className="font-sans antialiased">
        <SessionProviderWrapper>{children}</SessionProviderWrapper>
        <CookieBanner />
        <AutoTranslate />
        <script dangerouslySetInnerHTML={{ __html: `
          (function() {
            if (!('serviceWorker' in navigator)) return;
            // Skip SW registration on localhost — avoids Safari issues with
            // cached stale HTML during development and HMR interference.
            var h = location.hostname;
            if (h === 'localhost' || h === '127.0.0.1' || /^192\\.168\\./.test(h) || /^10\\./.test(h)) return;
            navigator.serviceWorker.register('/sw.js').then(function(reg) {
              reg.addEventListener('updatefound', function() {
                var newWorker = reg.installing;
                if (!newWorker) return;
                newWorker.addEventListener('statechange', function() {
                  if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                    newWorker.postMessage({ type: 'SKIP_WAITING' });
                    navigator.serviceWorker.addEventListener('controllerchange', function() {
                      window.location.reload();
                    }, { once: true });
                  }
                });
              });
            }).catch(function() {});
          })();
        `}} />
      </body>
    </html>
  );
}
