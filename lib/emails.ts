// lib/emails.ts — correus de l'app.
//
// Dues maneres d'enviar (la primera que estigui configurada a Vercel):
//   1. Gmail: GMAIL_USER (l'adreça) + GMAIL_APP_PASSWORD (contrasenya d'aplicació de 16 lletres,
//      no la contrasenya normal). Surten des d'aquest Gmail i les respostes hi arriben.
//   2. Resend: RESEND_API_KEY (+ RESEND_FROM_EMAIL amb un domini verificat).
// Si no n'hi ha cap, no s'envia res i es retorna NO_KEY_ERROR (queda a l'audit log).
import { Resend } from 'resend';
import nodemailer from 'nodemailer';
import { alMonth, deMonth } from './monthlyDigest';

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@factorotc.com';

export interface EmailResult { success: boolean; error?: string }

/** Adreça pública de l'app per als enllaços dels correus (la de Vercel si no hi ha domini propi). */
export function appUrl(): string {
  return (process.env.APP_URL ?? process.env.NEXTAUTH_URL ?? 'https://roboadvisor-pro.vercel.app').replace(/\/$/, '');
}

/** Missatge entenedor quan no es pot enviar (es mostra a l'admin i queda a l'audit log). */
export const NO_KEY_ERROR = 'Correu no configurat: falten GMAIL_USER i GMAIL_APP_PASSWORD a Vercel';

/** Quin sistema d'enviament hi ha configurat (per mostrar-ho a l'admin). */
export function emailTransport(): 'gmail' | 'resend' | null {
  if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) return 'gmail';
  if (process.env.RESEND_API_KEY) return 'resend';
  return null;
}

let gmail: nodemailer.Transporter | null = null;

/** Envia un correu pel sistema configurat. Mai llença: retorna l'error en text. */
export interface EmailAttachment { filename: string; content: Buffer; contentType?: string }

async function deliver(to: string, subject: string, html: string, attachments?: EmailAttachment[]): Promise<EmailResult> {
  const t = emailTransport();
  if (!t) { console.log('[email] no configurat:', subject); return { success: false, error: NO_KEY_ERROR }; }
  try {
    if (t === 'gmail') {
      const user = process.env.GMAIL_USER!;
      gmail ??= nodemailer.createTransport({
        host: 'smtp.gmail.com', port: 465, secure: true,
        auth: { user, pass: process.env.GMAIL_APP_PASSWORD!.replace(/\s+/g, '') },
      });
      await gmail.sendMail({ from: `Factor OTC <${user}>`, to, subject, html, attachments });
      return { success: true };
    }
    const from = `Factor OTC <${process.env.RESEND_FROM_EMAIL ?? process.env.FROM_EMAIL ?? 'onboarding@resend.dev'}>`;
    const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({ from, to, subject, html, attachments: attachments?.map(a => ({ filename: a.filename, content: a.content })) });
    return error ? { success: false, error: error.message } : { success: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // Gmail retorna 535 si la contrasenya d'aplicació no és bona
    return { success: false, error: /535|Invalid login|BadCredentials/i.test(msg)
      ? 'Gmail ha rebutjat la contrasenya d\'aplicació (GMAIL_APP_PASSWORD)' : msg };
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** Plantilla clara (mateixa paleta que el portal del client). */
function base(title: string, body: string): string {
  return `<!DOCTYPE html><html lang="ca"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
<body style="margin:0;padding:0;background:#f4f6f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1f2a26;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f5;padding:32px 16px;">
<tr><td align="center">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e3e8e5;border-radius:12px;overflow:hidden;">
<tr><td style="padding:24px 28px;border-bottom:1px solid #eef1ef;">
  <span style="font-size:16px;font-weight:700;color:#1e4d3f;">Factor</span>
  <span style="font-size:16px;font-weight:400;color:#5f6b66;margin-left:4px;">OTC</span>
</td></tr>
<tr><td style="padding:28px;font-size:15px;line-height:1.6;color:#33403b;">${body}</td></tr>
<tr><td style="padding:18px 28px;border-top:1px solid #eef1ef;font-size:11px;line-height:1.5;color:#7a8681;">
  Factor OTC · Planificació i seguiment financer. Factor OTC no és un banc i no mou els teus diners.
</td></tr>
</table>
</td></tr>
</table>
</body></html>`;
}

const h2 = (t: string) => `<h2 style="color:#1e4d3f;font-size:20px;margin:0 0 14px;">${t}</h2>`;
const p_ = (t: string) => `<p style="margin:0 0 12px;">${t}</p>`;
const small = (t: string) => `<p style="margin:16px 0 0;font-size:13px;color:#7a8681;">${t}</p>`;
const button = (href: string, label: string) =>
  `<a href="${href}" style="display:inline-block;margin:12px 0 4px;padding:12px 24px;background:#1e4d3f;color:#ffffff;font-weight:600;border-radius:8px;text-decoration:none;">${label}</a>`;

export async function sendWelcomeEmail(to: string, name: string): Promise<EmailResult> {
  const subject = 'Benvingut/da a Factor OTC';
  const body = `
    <h2 style="color:#1e4d3f;margin:0 0 16px;">Benvingut/da, ${name}!</h2>
    <p style="color:#33403b;line-height:1.6;">El teu compte a Factor OTC ja és actiu. Ara pots accedir a la teva zona privada i consultar la teva cartera d'inversió.</p>
    <a href="${appUrl()}/login" style="display:inline-block;margin:24px 0;padding:12px 28px;background:#1e4d3f;color:#ffffff;font-weight:700;border-radius:10px;text-decoration:none;">Accedir ara</a>
    <p style="color:#7a8681;font-size:13px;">Si tens qualsevol dubte, respon a aquest email.</p>`;
  return deliver(to, subject, base(subject, body));
}

export async function sendPaymentConfirmation(to: string, name: string, product: string, amount: number): Promise<EmailResult> {
  const subject = `Confirmació de pagament — ${product}`;
  const body = `
    <h2 style="color:#1e4d3f;margin:0 0 16px;">Pagament confirmat</h2>
    <p style="color:#33403b;line-height:1.6;">Hola ${name}, hem rebut el teu pagament correctament.</p>
    <table style="width:100%;border:1px solid #e3e8e5;border-radius:10px;padding:20px;margin:20px 0;background:#f7f9f8;">
      <tr><td style="color:#7a8681;font-size:13px;">Producte</td><td style="color:#1f2a26;text-align:right;font-weight:600;">${product}</td></tr>
      <tr><td style="color:#7a8681;font-size:13px;padding-top:8px;">Import</td><td style="color:#1e4d3f;text-align:right;font-weight:700;padding-top:8px;">${amount.toFixed(2)} €</td></tr>
    </table>
    <p style="color:#7a8681;font-size:13px;">Guarda aquest email com a comprovant del pagament.</p>`;
  return deliver(to, subject, base(subject, body));
}

/**
 * Enllaç a una pàgina del portal passant per l'inici de sessió, amb l'usuari ja escrit.
 * Si el client ja té la sessió oberta, /login el porta directament a la pàgina.
 */
export function portalLink(path: string, username?: string): string {
  const q = new URLSearchParams({ callbackUrl: path });
  if (username) q.set('usuari', username);
  return `${appUrl()}/login?${q.toString()}`;
}

/** Recordatori d'accés al peu dels avisos: amb quin usuari s'entra i què fer si no recorda la contrasenya. */
function accessHint(username?: string): string {
  return small(`${username ? `Per entrar, el teu usuari és <strong>${esc(username)}</strong>. ` : ''}Si no recordes la contrasenya, <a href="${appUrl()}/recuperar" style="color:#1e4d3f;">tria'n una de nova aquí</a>.`);
}

/** L'assessor ha enviat l'informe inicial: ja el pot veure al portal. */
export async function sendReportReady(to: string, name: string, username?: string): Promise<EmailResult> {
  const subject = 'El teu informe inicial ja està llest';
  const first = esc(name.split(' ')[0] || name);
  const body = `${h2(`Hola, ${first}`)}
    ${p_('L\'Aitor t\'ha preparat l\'informe inicial: la foto de la teva situació, els teus objectius i la proposta de cartera.')}
    ${p_('A partir d\'ara també tens accés a tot el teu portal.')}
    ${button(portalLink('/client/informe-inicial', username), 'Veure l\'informe')}
    ${accessHint(username)}
    ${small('Si tens cap dubte, respon a aquest correu i en parlem abans que decideixis res.')}`;
  return deliver(to, subject, base(subject, body));
}
export async function sendAccessRequestConfirmation(to: string, name: string): Promise<EmailResult> {
  const subject = 'Hem rebut la teva sol·licitud d\'accés';
  const body = `
    <h2 style="color:#1e4d3f;margin:0 0 16px;">Sol·licitud rebuda, ${name}!</h2>
    <p style="color:#33403b;line-height:1.6;">Hem rebut la teva sol·licitud d'accés a Factor OTC. El nostre equip la revisarà aviat i et contactarà en les properes 24–48 hores.</p>
    <div style="margin:24px 0;padding:16px;background:#eef5f1;border:1px solid #cfe1d8;border-radius:10px;">
      <p style="color:#7a8681;font-size:13px;margin:0;">Mentre tant, pots consultar les nostres <strong style="color:#1e4d3f;">carteres model</strong> i els darrers <strong style="color:#1e4d3f;">informes de mercat</strong> a la nostra web.</p>
    </div>
    <p style="color:#7a8681;font-size:13px;">Si tens qualsevol dubte, respon directament a aquest email.</p>`;
  return deliver(to, subject, base(subject, body));
}

export async function sendQuestionnaireReceivedToAdmin(lead: {
  name: string;
  email: string;
  profile?: string;
  leadId: string;
}): Promise<EmailResult> {
  const subject = `Qüestionari completat: ${lead.name}`;
  const row = (label: string, val: string, highlight = false) =>
    `<tr><td style="color:#7a8681;font-size:12px;padding:5px 8px;white-space:nowrap;">${label}</td><td style="color:${highlight ? '#1e4d3f' : '#1f2a26'};padding:5px 8px;">${val}</td></tr>`;
  const body = `
    <h2 style="color:#1e4d3f;margin:0 0 16px;">Qüestionari de perfil completat</h2>
    <table style="width:100%;border:1px solid #e3e8e5;border-radius:10px;overflow:hidden;background:#f7f9f8;">
      ${row('Nom', lead.name)}
      ${row('Email', `<a href="mailto:${lead.email}" style="color:#1e4d3f;">${lead.email}</a>`, true)}
      ${lead.profile ? row('Perfil calculat', lead.profile, true) : ''}
      ${row('ID Lead', lead.leadId)}
    </table>
    <a href="${appUrl()}/admin" style="display:inline-block;margin:24px 0;padding:10px 24px;background:#1e4d3f;border:1px solid #1e4d3f;color:#ffffff;font-weight:600;border-radius:10px;text-decoration:none;">Veure al panell admin →</a>`;
  return deliver(ADMIN_EMAIL, subject, base(subject, body));
}

export async function sendMonthlyReportAvailable(to: string, name: string, period: string, username?: string): Promise<EmailResult> {
  const subject = `El teu informe mensual ja és disponible (${period})`;
  const first = esc(name.split(' ')[0] || name);
  const body = `${h2(`Hola, ${first}`)}
    ${p_(`Ja tens l'informe mensual (<strong>${esc(period)}</strong>): quant val la teva cartera, com ha anat el mes i el comentari de l'Aitor.`)}
    ${button(portalLink('/client/cartera', username), 'Veure l\'informe')}
    ${accessHint(username)}
    ${small('Si tens cap pregunta sobre l\'informe, respon a aquest correu.')}`;
  return deliver(to, subject, base(subject, body));
}
export async function sendLeadNotification(lead: {
  name: string;
  lastName?: string;
  email: string;
  phone?: string;
  interest: string;
  type?: string;
  profile?: string;
  source?: string;
}): Promise<EmailResult> {
  const fullName = [lead.name, lead.lastName].filter(Boolean).join(' ');
  const subject  = `Nou lead: ${fullName}`;
  const originLabel = lead.type === 'questionnaire'   ? 'Qüestionari completat'
    : lead.type === 'report-request' ? "Sol·licitud d'informe"
    : lead.source ?? lead.type ?? 'Formulari';
  const row = (label: string, val: string, highlight = false) =>
    `<tr><td style="color:#7a8681;font-size:12px;padding:5px 8px;white-space:nowrap;">${label}</td><td style="color:${highlight ? '#1e4d3f' : '#1f2a26'};padding:5px 8px;">${val}</td></tr>`;
  const body = `
    <h2 style="color:#1e4d3f;margin:0 0 16px;">Nou lead capturat</h2>
    <table style="width:100%;border:1px solid #e3e8e5;border-radius:10px;overflow:hidden;background:#f7f9f8;">
      ${row('Nom', fullName)}
      ${row('Email', `<a href="mailto:${lead.email}" style="color:#1e4d3f;">${lead.email}</a>`, true)}
      ${lead.phone ? row('Telèfon', lead.phone) : ''}
      ${row('Origen', originLabel)}
      ${lead.profile ? row('Perfil', lead.profile) : ''}
      ${row('Interès', lead.interest)}
    </table>
    <a href="${appUrl()}/admin" style="display:inline-block;margin:24px 0;padding:10px 24px;background:#1e4d3f;border:1px solid #1e4d3f;color:#ffffff;font-weight:600;border-radius:10px;text-decoration:none;">Gestionar al panell admin →</a>`;
  return deliver(ADMIN_EMAIL, subject, base(subject, body));
}

export async function sendDeletionRequestToAdmin(req: { userId: string; email: string; name: string; reason?: string }): Promise<EmailResult> {
  const subject = `Sol·licitud d'eliminació de dades: ${req.name}`;
  const body = `
    <h2 style="color:#1e4d3f;margin:0 0 16px;">Sol·licitud d'eliminació de dades (RGPD art. 17)</h2>
    <p style="color:#33403b;">El client <strong>${esc(req.name)}</strong> (${esc(req.email)}, usuari ${esc(req.userId)}) demana esborrar les seves dades.</p>
    ${req.reason ? `<p style="color:#33403b;">Motiu: ${esc(req.reason)}</p>` : ''}
    <p style="color:#7a8681;font-size:13px;">Termini per respondre: 1 mes (RGPD art. 12.3). Comprova abans si alguna llei obliga a conservar part de les dades.</p>`;
  return deliver(ADMIN_EMAIL, subject, base(subject, body));
}

/** Benvinguda amb l'enllaç per crear la contrasenya (el client la tria; ningú més la sap). */
export async function sendBetaWelcome(to: string, name: string, username: string, activationUrl?: string): Promise<EmailResult> {
  const subject = 'Benvingut/da a la beta de Factor OTC';
  const first = esc(name.split(' ')[0] || name);
  const body = `${h2(`Hola, ${first}!`)}
    ${p_('Ja tens el compte a la beta privada de Factor OTC. Primer explica\'ns la teva situació a «Les meves finances» (o envia\'ns l\'Excel): amb això et preparem l\'informe inicial.')}
    ${p_(`El teu usuari és <strong>${esc(username)}</strong>.`)}
    ${activationUrl
      ? `${p_('Per entrar, primer tria la teva contrasenya amb aquest botó. L\'enllaç és personal, val 7 dies i només es pot fer servir una vegada.')}
         ${button(activationUrl, 'Crear la meva contrasenya')}`
      : button(`${appUrl()}/login`, 'Entrar a l\'app')}
    ${small('Pots entrar des de l\'ordinador o el mòbil. Comprova sempre que l\'adreça del navegador és la de Factor OTC i que hi surt el cadenat. Nosaltres mai et demanarem la contrasenya.')}
    ${small('El primer cop et demanarem que acceptis com tractem les teves dades. Si tens dubtes, respon a aquest correu.')}`;
  return deliver(to, subject, base(subject, body));
}

/** Invitació a un administrador (accés limitat: no pot eliminar clients ni altres admins). */
export async function sendAdminInvite(to: string, name: string, username: string, activationUrl?: string): Promise<EmailResult> {
  const subject = 'Accés a l\'administració de Factor OTC';
  const first = esc(name.split(' ')[0] || name);
  const body = `${h2(`Hola, ${first}!`)}
    ${p_('Ja tens un usuari d\'administrador a Factor OTC. Hi podràs veure i treballar les fitxes dels clients, les propostes, els informes i els preus dels fons.')}
    ${p_(`El teu usuari és <strong>${esc(username)}</strong>.`)}
    ${activationUrl
      ? `${p_('Primer tria la teva contrasenya amb aquest botó. L\'enllaç és personal, val 7 dies i només es pot fer servir una vegada.')}
         ${button(activationUrl, 'Crear la meva contrasenya')}`
      : button(`${appUrl()}/admin`, 'Entrar a l\'administració')}
    ${p_(`Després entra per <a href="${appUrl()}/admin">${esc(appUrl().replace(/^https?:\/\//, ''))}/admin</a>. Et recomanem activar la verificació en dos passos a Sistema → Seguretat.`)}
    ${small('Aquest accés és personal: no el comparteixis. Hi ha dades financeres de persones reals; tracta-les amb discreció. Les accions queden registrades.')}`;
  return deliver(to, subject, base(subject, body));
}

/** Enllaç per canviar la contrasenya oblidada (val 1 hora). */
export async function sendPasswordReset(to: string, name: string, resetUrl: string): Promise<EmailResult> {
  const subject = 'Canvia la teva contrasenya de Factor OTC';
  const first = esc(name.split(' ')[0] || name);
  const body = `${h2(`Hola, ${first}`)}
    ${p_('Hem rebut una petició per canviar la contrasenya del teu compte. Si l\'has feta tu, prem el botó. L\'enllaç val 1 hora i només es pot fer servir una vegada.')}
    ${button(resetUrl, 'Triar una contrasenya nova')}
    ${small('Si no has demanat res, ignora aquest correu: la teva contrasenya no canviarà.')}`;
  return deliver(to, subject, base(subject, body));
}

// ─── Avisos interns a l'admin (operació) ──────────────────────────────────────

/** Avís a l'admin: preus de fons que no s'han pogut actualitzar o que s'han d'entrar a mà. */
export async function sendNavAlertToAdmin(alert: {
  date: string;
  problems: { isin: string; name: string; status: string; lastDate: string | null; message?: string }[];
  error?: string;
}): Promise<EmailResult> {
  const subject = alert.error
    ? `Preus dels fons: la tasca diària ha fallat (${alert.date})`
    : `Preus dels fons: ${alert.problems.length} ${alert.problems.length === 1 ? 'fons necessita' : 'fons necessiten'} atenció (${alert.date})`;
  const rows = alert.problems.map(p => `<tr>
      <td style="padding:6px 8px;border-bottom:1px solid #eef1ef;">${esc(p.name)}<br><span style="font-size:12px;color:#7a8681;">${esc(p.isin)}</span></td>
      <td style="padding:6px 8px;border-bottom:1px solid #eef1ef;white-space:nowrap;">${esc(p.lastDate ?? '—')}</td>
      <td style="padding:6px 8px;border-bottom:1px solid #eef1ef;">${esc(p.message ?? p.status)}</td></tr>`).join('');
  const body = `${h2(subject)}
    ${alert.error ? p_(`Error: ${esc(alert.error)}`) : ''}
    ${rows ? `<table width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;border-collapse:collapse;">
      <tr><th align="left" style="padding:6px 8px;">Fons</th><th align="left" style="padding:6px 8px;">Últim preu</th><th align="left" style="padding:6px 8px;">Què passa</th></tr>${rows}</table>` : ''}
    ${p_('Mentre un fons no tingui preu, les carteres que el tenen es valoren amb l\'últim preu conegut.')}
    ${button(`${appUrl()}/admin/funds`, 'Obrir els preus dels fons')}`;
  return deliver(ADMIN_EMAIL, subject, base(subject, body));
}

/** Còpia de seguretat setmanal de les dades dels clients, com a fitxer adjunt. */
export async function sendBackupToAdmin(b: { date: string; filename: string; content: Buffer; counts: Record<string, number> }): Promise<EmailResult> {
  const subject = `Còpia de seguretat setmanal (${b.date})`;
  const list = Object.entries(b.counts).map(([t, n]) => `<li>${esc(t)}: ${n}</li>`).join('');
  const body = `${h2(subject)}
    ${p_('Adjunt tens una còpia de les dades dels clients (sense contrasenyes ni secrets de la verificació en 2 passos). Desa-la en una carpeta teva i esborra aquest correu.')}
    <ul style="margin:0 0 12px;padding-left:20px;font-size:14px;">${list}</ul>
    ${small('Per restaurar-la: <code>node scripts/restore-backup.mjs fitxer.json.gz</code> (ho explica el mateix script). Els preus dels fons no hi són: es tornen a descarregar de les gestores.')}`;
  return deliver(ADMIN_EMAIL, subject, base(subject, body), [{ filename: b.filename, content: b.content, contentType: 'application/gzip' }]);
}

/** Nova opinió d'un client de la beta (botó "Dóna'ns la teva opinió"). */
export async function sendFeedbackToAdmin(f: {
  name: string; email: string | null; rating: number;
  useful: string | null; confusing: string | null; willingToPay: string | null; page: string | null;
}): Promise<EmailResult> {
  const subject = `Opinió de la beta: ${f.name} (${f.rating}/5)`;
  const para = (label: string, v: string | null) => v
    ? `<p style="margin:14px 0 4px;color:#7a8681;font-size:13px;">${label}</p><p style="margin:0;color:#33403b;white-space:pre-wrap;">${esc(v)}</p>` : '';
  const body = `
    <h2 style="color:#1e4d3f;margin:0 0 16px;">Nova opinió de la beta</h2>
    <p style="color:#33403b;margin:0;"><strong>${esc(f.name)}</strong>${f.email ? ` (${esc(f.email)})` : ''}</p>
    <p style="color:#33403b;margin:8px 0 0;">Com d'útil li és: <strong>${f.rating} de 5</strong></p>
    ${f.willingToPay ? `<p style="color:#33403b;margin:4px 0 0;">Pagaria: <strong>${esc(f.willingToPay)}</strong></p>` : ''}
    ${para('El que li és més útil', f.useful)}
    ${para('El que no entén o milloraria', f.confusing)}
    ${f.page ? `<p style="margin:16px 0 0;color:#7a8681;font-size:12px;">Ho ha enviat des de ${esc(f.page)}</p>` : ''}
    <a href="${appUrl()}/admin" style="display:inline-block;margin:24px 0 0;padding:10px 24px;background:#1e4d3f;border:1px solid #1e4d3f;color:#ffffff;font-weight:600;border-radius:10px;text-decoration:none;">Veure totes les opinions</a>`;
  return deliver(ADMIN_EMAIL, subject, base(subject, body));
}

/**
 * Un client demana una revisió de la cartera o d'un fons (lib/reviewRequests.ts).
 * Només s'avisa l'Aitor: és ell qui contacta el client per confirmar la cita.
 */
export async function sendReviewRequestToAdmin(r: {
  name: string; email: string | null; what: string; date: string; slot: string; contact: string; message: string | null;
}): Promise<EmailResult> {
  const subject = `Revisió demanada: ${r.name} (${r.date})`;
  const row = (label: string, v: string) =>
    `<tr><td style="padding:6px 12px 6px 0;color:#7a8681;font-size:13px;vertical-align:top;">${label}</td><td style="padding:6px 0;color:#1f2a26;font-weight:600;">${esc(v)}</td></tr>`;
  const body = `
    <h2 style="color:#1e4d3f;margin:0 0 16px;">Un client demana una revisió</h2>
    <table style="border-collapse:collapse;">
      ${row('Client', r.name + (r.email ? ` (${r.email})` : ''))}
      ${row('Què vol revisar', r.what)}
      ${row('Dia preferit', r.date)}
      ${row('Franja', r.slot)}
      ${row('Com', r.contact)}
    </table>
    ${r.message ? `<p style="margin:16px 0 4px;color:#7a8681;font-size:13px;">El seu comentari</p><p style="margin:0;color:#33403b;white-space:pre-wrap;">${esc(r.message)}</p>` : ''}
    <p style="margin:18px 0 0;color:#33403b;">El client ha vist que el contactaràs per confirmar la cita. L'app no li envia cap correu.</p>
    <a href="${appUrl()}/admin" style="display:inline-block;margin:24px 0 0;padding:10px 24px;background:#1e4d3f;border:1px solid #1e4d3f;color:#ffffff;font-weight:600;border-radius:10px;text-decoration:none;">Veure les sol·licituds</a>`;
  return deliver(ADMIN_EMAIL, subject, base(subject, body));
}

// ── Correu mensual automàtic al client (lib/monthlyDigest.ts) ─────────────────

const eurFmt = (n: number, sign = false) => {
  const s = Math.abs(n).toLocaleString('ca-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  return sign ? (n > 0 ? `+${s}` : n < 0 ? `−${s}` : s) : (n < 0 ? `−${s}` : s);
};
const pctFmt = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('ca-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`;
const dateFmt = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('ca-ES', { timeZone: 'UTC', day: 'numeric', month: 'numeric', year: 'numeric' });

export interface MonthlyDigestEmail {
  month: string; monthLabel: string; date: string; value: number; flow: number; gain: number;
  monthReturn: number | null; invested: number; totalGain: number; totalReturn: number | null;
}

/** Assumpte i HTML del correu mensual (també per a la vista prèvia de l'admin). */
export function monthlyDigestEmail(name: string, d: MonthlyDigestEmail, username?: string): { subject: string; html: string } {
  const subject = `Com ha anat la teva cartera ${alMonth(d.month)}`;
  const first = esc(name.split(' ')[0] || name);
  const color = (n: number) => (n > 0 ? '#1e7a4f' : n < 0 ? '#b3402e' : '#33403b');
  const line = (label: string, value: string, c = '#1f2a26', note = '') => `<tr>
      <td style="padding:10px 0;border-bottom:1px solid #eef1ef;color:#5f6b66;font-size:14px;">${label}${note ? `<br><span style="font-size:12px;color:#7a8681;">${note}</span>` : ''}</td>
      <td style="padding:10px 0;border-bottom:1px solid #eef1ef;text-align:right;font-weight:600;color:${c};white-space:nowrap;">${value}</td></tr>`;
  const flowLabel = d.flow >= 0 ? 'Diners que hi has posat aquest mes' : 'Diners que n\'has tret aquest mes';
  const rows = [
    line(`Valor a ${dateFmt(d.date)}`, eurFmt(d.value)),
    Math.abs(d.flow) >= 0.01 ? line(flowLabel, eurFmt(Math.abs(d.flow))) : line('Diners que hi has posat aquest mes', '0,00 €'),
    line('Guany o pèrdua del mes', `${eurFmt(d.gain, true)}${d.monthReturn !== null ? ` (${pctFmt(d.monthReturn)})` : ''}`, color(d.gain),
      'Només el que han fet els mercats: no compta els diners que hi has posat.'),
    line('Guany o pèrdua des del principi', `${eurFmt(d.totalGain, true)}${d.totalReturn !== null ? ` (${pctFmt(d.totalReturn)})` : ''}`, color(d.totalGain),
      `Sobre ${eurFmt(d.invested)} que hi has posat en total.`),
  ].join('');
  const calm = d.gain < 0
    ? p_('Un mes en negatiu és normal quan s\'inverteix: el que compta és el termini que vas triar, no un mes sol.')
    : '';
  const body = `${h2(`Hola, ${first}`)}
    ${p_(`Així ha anat la teva cartera el mes ${deMonth(d.month)} del ${d.month.slice(0, 4)}:`)}
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:4px 0 16px;">${rows}</table>
    ${calm}
    ${button(portalLink('/client/patrimoni', username), 'Veure el meu patrimoni')}
    ${accessHint(username)}
    ${small('Calculat amb els valors liquidatius oficials dels teus fons. És informació sobre la teva cartera, no una recomanació de comprar o vendre res. Si tens cap pregunta, respon a aquest correu.')}`;
  return { subject, html: base(subject, body) };
}

export async function sendMonthlyDigest(to: string, name: string, d: MonthlyDigestEmail, username?: string): Promise<EmailResult> {
  const { subject, html } = monthlyDigestEmail(name, d, username);
  return deliver(to, subject, html);
}

/** Prova de l'admin: el correu d'un client, però enviat a l'admin. */
export async function sendMonthlyDigestTestToAdmin(clientName: string, d: MonthlyDigestEmail, username?: string): Promise<EmailResult> {
  const { subject, html } = monthlyDigestEmail(clientName, d, username);
  return deliver(ADMIN_EMAIL, `[PROVA · ${clientName}] ${subject}`, html);
}

/** Resum a l'admin del que s'ha enviat aquest mes. */
export async function sendMonthlyDigestSummaryToAdmin(month: string, sent: string[], failed: { name: string; error: string }[]): Promise<EmailResult> {
  const subject = `Correu mensual als clients (${month}): ${sent.length} enviat${sent.length === 1 ? '' : 's'}${failed.length ? `, ${failed.length} amb error` : ''}`;
  const body = `${h2(subject)}
    ${sent.length ? p_(`Enviat a: ${sent.map(esc).join(', ')}.`) : ''}
    ${failed.length ? `<ul style="margin:0 0 12px;padding-left:20px;font-size:14px;">${failed.map(f => `<li>${esc(f.name)}: ${esc(f.error)}</li>`).join('')}</ul>` : ''}
    ${small('Per apagar aquest correu: MONTHLY_CLIENT_EMAIL=off a Vercel.')}`;
  return deliver(ADMIN_EMAIL, subject, base(subject, body));
}

/**
 * Un client ha pujat l'extracte del banc: l'Aitor l'ha de revisar i aprovar
 * abans que el client vegi la despesa real. El correu no porta cap moviment.
 */
export async function sendBankImportToAdmin(r: { name: string; email: string | null; txCount: number; period: string }): Promise<EmailResult> {
  const subject = `Extracte del banc per revisar: ${r.name}`;
  const body = `
    ${h2('Un client ha pujat l\'extracte del banc')}
    ${p_(`<strong>${esc(r.name)}</strong>${r.email ? ` (${esc(r.email)})` : ''} ha pujat ${r.txCount} moviments (${esc(r.period)}).`)}
    ${p_('Revisa les categories i aprova-ho. Fins llavors el client només veu «pendent de revisió».')}
    ${button(`${appUrl()}/admin`, 'Revisar l\'extracte')}
    ${small('Per privacitat, aquest correu no inclou cap moviment.')}`;
  return deliver(ADMIN_EMAIL, subject, base(subject, body));
}
