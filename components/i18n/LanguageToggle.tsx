'use client';

// Botó per triar l'idioma del portal: Català o Castellano.
import { setLang, useLang } from './language';
import type { Lang } from '@/lib/i18n/translate';

const OPTIONS: { value: Lang; label: string; title: string }[] = [
  { value: 'ca', label: 'CA', title: 'Català' },
  { value: 'es', label: 'ES', title: 'Castellano' },
];

export default function LanguageToggle({ className = '' }: { className?: string }) {
  const lang = useLang();
  return (
    <div role="group" aria-label="Idioma / Idioma" data-no-translate
      className={`inline-flex flex-shrink-0 rounded-md border border-line overflow-hidden text-xs ${className}`}>
      {OPTIONS.map(o => (
        <button key={o.value} type="button" title={o.title} aria-pressed={lang === o.value}
          onClick={() => setLang(o.value)}
          className={`px-2.5 py-1.5 min-w-[2.25rem] font-medium transition-colors ${
            lang === o.value ? 'bg-accent text-accent-ink' : 'bg-surface text-ink-muted hover:text-ink-soft'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
