'use client';

// Idioma triat pel client (CA | ES). Es desa al navegador perquè es mantingui
// entre visites i en totes les pàgines.
import { useSyncExternalStore } from 'react';
import type { Lang } from '@/lib/i18n/translate';

const KEY = 'factor-lang';
const EVENT = 'factor-lang-change';

export function getLang(): Lang {
  if (typeof window === 'undefined') return 'ca';
  try { return window.localStorage.getItem(KEY) === 'es' ? 'es' : 'ca'; } catch { return 'ca'; }
}

export function setLang(lang: Lang) {
  try { window.localStorage.setItem(KEY, lang); } catch { /* navegador sense localStorage */ }
  document.documentElement.dataset.lang = lang;
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', cb);
  return () => { window.removeEventListener(EVENT, cb); window.removeEventListener('storage', cb); };
}

export function useLang(): Lang {
  return useSyncExternalStore(subscribe, getLang, () => 'ca');
}

/** Script que s'executa abans de pintar: evita veure un instant el català. */
export const LANG_BOOT_SCRIPT = `(function(){try{var l=localStorage.getItem('${KEY}');if(l==='es'&&location.pathname.indexOf('/admin')!==0){var d=document.documentElement;d.dataset.lang='es';d.lang='es';setTimeout(function(){d.dataset.i18nReady='1';},1500);}}catch(e){}})();`;
