// lib/betaConsent.ts
// Consentiment de la beta privada (RGPD art. 6.1.a i 7): el client l'accepta
// al primer accés i queda registrat amb data i versió del text.
// Text basat en l'esborrany per a l'advocat (9/11/2026). PENDENT DE REVISIÓ LEGAL:
// responsable amb NIF i termini de conservació es configuren per variables d'entorn.
import { getDb } from './supabase';

/** Canviar la versió obliga tots els clients a tornar a acceptar. */
export const CONSENT_VERSION = 'beta-2026-12-v3';   // v3: explica la proposta de fons i qui som (v2: correu via Gmail)

export interface ConsentSection { title: string; body: string }

/**
 * Correu on el client exerceix els seus drets RGPD. Abans, si no hi havia
 * PRIVACY_CONTACT_EMAIL, sortia privacitat@factorotc.com, un domini que no
 * sabem si rep correus (auditoria 2026-12-01, punt 4). Ara, per ordre:
 * PRIVACY_CONTACT_EMAIL → ADMIN_EMAIL → GMAIL_USER (la bústia que l'Aitor llegeix).
 */
export function privacyContactEmail(env: Record<string, string | undefined> = process.env): string {
  for (const v of [env.PRIVACY_CONTACT_EMAIL, env.ADMIN_EMAIL, env.GMAIL_USER]) {
    const e = v?.trim();
    if (e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return e;
  }
  return 'privacitat@factorotc.com';
}

export function consentText(env: Record<string, string | undefined> = process.env): {
  version: string; title: string; sections: ConsentSection[]; dataLabel: string; surveyLabel: string;
} {
  const controller = env.PRIVACY_CONTROLLER?.trim() || 'Aitor Cárdenas Castillo, que opera amb el nom FACTOR OTC';
  const contact    = privacyContactEmail(env);
  const retention  = env.BETA_RETENTION_TEXT?.trim()
    || 'Mentre duri la beta (3 mesos). Si no continues, les esborrem en acabar-la.';
  return {
    version: CONSENT_VERSION,
    title: 'Beta privada · Informació sobre protecció de dades',
    sections: [
      { title: 'Qui és el responsable', body: `${controller}. Contacte: ${contact}.` },
      { title: 'Per a què farem servir les teves dades', body: 'Per mostrar-te una anàlisi del teu pressupost, del fons d\'emergència, del patrimoni i dels teus objectius dins l\'app, per preparar-te una proposta de cartera orientativa, i per demanar-te la teva opinió sobre l\'eina durant la beta. També registrem quan entres a l\'app per saber si l\'eina és útil.' },
      { title: 'Quines dades', body: 'Identificació i contacte; les dades econòmiques que tu ens facilitis (ingressos, despeses, estalvis, deutes, objectius, inversions); quan entres a l\'app; les teves respostes a l\'enquesta mensual.' },
      { title: 'Base legal', body: 'El teu consentiment, que pots retirar quan vulguis sense cap conseqüència.' },
      { title: 'Qui més hi té accés', body: 'Proveïdors tecnològics que guarden o envien les dades per encàrrec nostre: Supabase (base de dades), Vercel (allotjament) i Google (Gmail, per enviar-te correus). Alguns poden tractar dades fora de la UE, amb les garanties previstes al RGPD. No venem ni cedim les teves dades a ningú.' },
      { title: 'Quant de temps', body: retention },
      { title: 'Els teus drets', body: `Accés, rectificació, supressió, oposició, limitació i portabilitat, escrivint a ${contact} o des de "Les meves finances". També pots reclamar a l'Agència Espanyola de Protecció de Dades (aepd.es).` },
      { title: 'Què fem i què no fem', body: 'Factor OTC és un projecte personal d\'Aitor Cárdenas, estudiant d\'ADE, en fase de beta gratuïta. Amb les teves dades et mostrem el pressupost, el fons d\'emergència i el patrimoni, i et podem preparar una proposta de cartera de fons concrets com a document de treball orientatiu. Factor OTC no és una entitat autoritzada per la CNMV, no és assessorament financer regulat, no custodia diners ni executa operacions. La decisió d\'invertir, i en quins fons, és sempre teva; abans de decidir pots consultar un assessor autoritzat.' },
      { title: 'Important', body: 'Les xifres són càlculs amb les dades que tu ens dones i amb preus oficials dels fons. Les rendibilitats passades i les estimacions no garanteixen resultats futurs: pots perdre part dels diners invertits.' },
    ],
    dataLabel:   'He llegit aquesta informació i accepto que FACTOR OTC tracti les meves dades per a la beta.',
    surveyLabel: 'Accepto rebre l\'enquesta mensual per correu o WhatsApp (opcional).',
  };
}

export interface ConsentRecord { userId: string; version: string; acceptedAt: string; surveyOptIn: boolean }

const _mem = new Map<string, ConsentRecord>();

/** Darrer consentiment del client per a la versió vigent, o null. */
export async function getConsent(userId: string, version = CONSENT_VERSION): Promise<ConsentRecord | null> {
  const db = getDb();
  if (!db) {
    const r = _mem.get(userId);
    return r && r.version === version ? r : null;
  }
  const { data, error } = await db.from('client_consents').select('*')
    .eq('user_id', userId).eq('version', version).order('accepted_at', { ascending: false }).limit(1).maybeSingle();
  if (error || !data) return null;
  return { userId, version, acceptedAt: String(data.accepted_at), surveyOptIn: Boolean(data.survey_opt_in) };
}

export async function saveConsent(rec: ConsentRecord & { ip?: string | null }): Promise<boolean> {
  const db = getDb();
  if (!db) { _mem.set(rec.userId, { userId: rec.userId, version: rec.version, acceptedAt: rec.acceptedAt, surveyOptIn: rec.surveyOptIn }); return true; }
  const { error } = await db.from('client_consents').insert({
    id: `consent-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    user_id: rec.userId, version: rec.version, accepted_at: rec.acceptedAt,
    survey_opt_in: rec.surveyOptIn, ip: rec.ip ?? null,
  });
  return !error;
}

/** Data d'acceptació per client (versió vigent), per al panell de la beta. */
export async function getConsentDates(version = CONSENT_VERSION): Promise<Record<string, string>> {
  const db = getDb();
  if (!db) {
    const out: Record<string, string> = {};
    for (const r of _mem.values()) if (r.version === version) out[r.userId] = r.acceptedAt;
    return out;
  }
  const { data, error } = await db.from('client_consents').select('user_id,accepted_at').eq('version', version);
  if (error || !data) return {};
  const out: Record<string, string> = {};
  for (const r of data) {
    const id = String(r.user_id), at = String(r.accepted_at);
    if (!out[id] || at < out[id]) out[id] = at;
  }
  return out;
}

/** Consentiment vigent per client (data més antiga i si accepta l'enquesta), per a l'exportació. */
export async function getConsents(version = CONSENT_VERSION): Promise<Record<string, { acceptedAt: string; surveyOptIn: boolean }>> {
  const out: Record<string, { acceptedAt: string; surveyOptIn: boolean }> = {};
  const db = getDb();
  if (!db) {
    for (const r of _mem.values()) if (r.version === version) out[r.userId] = { acceptedAt: r.acceptedAt, surveyOptIn: r.surveyOptIn };
    return out;
  }
  const { data, error } = await db.from('client_consents').select('user_id,accepted_at,survey_opt_in').eq('version', version);
  if (error || !data) return out;
  // L'opció de l'enquesta que val és la de l'acceptació més recent.
  const rows = [...data].sort((a, b) => String(a.accepted_at).localeCompare(String(b.accepted_at)));
  for (const r of rows) {
    const id = String(r.user_id);
    out[id] = { acceptedAt: out[id]?.acceptedAt ?? String(r.accepted_at), surveyOptIn: Boolean(r.survey_opt_in) };
  }
  return out;
}

export function __resetConsentsForTests() { _mem.clear(); }
