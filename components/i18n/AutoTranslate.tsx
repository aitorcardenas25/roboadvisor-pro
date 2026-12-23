'use client';

/**
 * Tradueix la pàgina al castellà quan el client tria «ES».
 *
 * L'app està escrita en català. En comptes de reescriure cada pantalla, aquest
 * component canvia el text visible pel del diccionari (lib/i18n/es.ts) i el
 * torna a canviar cada vegada que React actualitza la pàgina. Si es torna a
 * «CA», es restaura el text original. No toca el que escriu l'usuari als camps.
 * L'admin queda fora: continua sempre en català.
 */
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useLang } from './language';
import { toSpanish } from '@/lib/i18n/translate';

const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'] as const;
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'CODE', 'PRE']);

type TextState = { original: string; shown: string };
type AttrState = Record<string, TextState>;

export default function AutoTranslate() {
  const lang = useLang();
  const path = usePathname() ?? '';
  const active = lang === 'es' && !path.startsWith('/admin');

  useEffect(() => {
    const html = document.documentElement;
    html.lang = active ? 'es' : 'ca';
    if (!active) { html.dataset.i18nReady = '1'; return; }

    const texts = new Map<Text, TextState>();
    const attrs = new Map<Element, AttrState>();

    const skip = (el: Element | null): boolean => {
      for (let e = el; e; e = e.parentElement) {
        if (SKIP_TAGS.has(e.tagName) || e.hasAttribute('data-no-translate') || (e as HTMLElement).isContentEditable) return true;
      }
      return false;
    };

    const doText = (node: Text) => {
      const value = node.nodeValue ?? '';
      const prev = texts.get(node);
      if (prev && value === prev.shown) return;       // ja traduït per nosaltres
      if (skip(node.parentElement)) return;
      const shown = toSpanish(value);
      texts.set(node, { original: value, shown });
      if (shown !== value) node.nodeValue = shown;
    };

    const doAttrs = (el: Element) => {
      if (skip(el)) return;
      let state = attrs.get(el);
      for (const a of ATTRS) {
        const value = el.getAttribute(a);
        if (value == null) continue;
        const prev = state?.[a];
        if (prev && value === prev.shown) continue;
        const shown = toSpanish(value);
        if (!state) { state = {}; attrs.set(el, state); }
        state[a] = { original: value, shown };
        if (shown !== value) el.setAttribute(a, shown);
      }
    };

    const walk = (root: Node) => {
      if (root.nodeType === Node.TEXT_NODE) { doText(root as Text); return; }
      if (root.nodeType !== Node.ELEMENT_NODE) return;
      const el = root as Element;
      if (SKIP_TAGS.has(el.tagName)) return;
      doAttrs(el);
      const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        if (n.nodeType === Node.TEXT_NODE) doText(n as Text);
        else doAttrs(n as Element);
      }
    };

    walk(document.body);
    if (document.title) document.title = toSpanish(document.title);
    html.dataset.i18nReady = '1';

    // Treure de la memòria els nodes que ja no són a la pàgina (en canviar de
    // pàgina o tancar finestres), perquè les llistes no creixin sense parar.
    const prune = () => {
      texts.forEach((_, node) => { if (!node.isConnected) texts.delete(node); });
      attrs.forEach((_, el) => { if (!el.isConnected) attrs.delete(el); });
    };
    let sawRemoval = false;
    let lastPrune = 0;

    const observer = new MutationObserver(records => {
      for (const r of records) {
        if (r.removedNodes.length) sawRemoval = true;
        if (r.type === 'characterData') doText(r.target as Text);
        else if (r.type === 'attributes') doAttrs(r.target as Element);
        else r.addedNodes.forEach(walk);
      }
      const now = Date.now();
      if (sawRemoval && now - lastPrune > 5000) { prune(); sawRemoval = false; lastPrune = now; }
    });
    observer.observe(document.body, {
      subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: [...ATTRS],
    });

    // Finestres del navegador (confirmar esborrar, avisos)
    const { confirm, alert } = window;
    window.confirm = (msg?: string) => confirm.call(window, msg == null ? msg : toSpanish(String(msg)));
    window.alert = (msg?: unknown) => alert.call(window, msg == null ? msg : toSpanish(String(msg)));

    return () => {
      observer.disconnect();
      window.confirm = confirm;
      window.alert = alert;
      // Tornar al català: restaurar el text original on encara és el traduït
      texts.forEach((s, node) => { if (node.isConnected && node.nodeValue === s.shown) node.nodeValue = s.original; });
      attrs.forEach((state, el) => {
        for (const [a, s] of Object.entries(state)) if (el.getAttribute(a) === s.shown) el.setAttribute(a, s.original);
      });
    };
  }, [active]);

  return null;
}
