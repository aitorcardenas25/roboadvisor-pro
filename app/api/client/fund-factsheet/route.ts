// GET ?isin=… → fitxa d'un fons: TER, rendibilitat 1/3/5 anys, volatilitat,
// Sharpe i caiguda màxima (preus oficials), caigudes històriques i diversificació.
// Per al client (portal) i per a l'admin. Només lectura.
import { NextResponse } from 'next/server';
import { getClientTarget, consentRequiredResponse } from '@/lib/clientTarget';
import { getFactsheet } from '@/lib/fundFactsheetServer';
import { isIsin } from '@/lib/navMath';
import { rateLimit } from '@/lib/rateLimiter';

export async function GET(req: Request) {
  const t = await getClientTarget();
  if (!t) return NextResponse.json({ error: 'No autoritzat' }, { status: 401 });
  const noConsent = await consentRequiredResponse(t);
  if (noConsent) return noConsent;
  if (!rateLimit(`fund-factsheet:${t.id}`, 60, 60_000).ok) {
    return NextResponse.json({ error: 'Massa consultes seguides. Torna-ho a provar d\'aquí un minut.' }, { status: 429 });
  }
  const isin = (new URL(req.url).searchParams.get('isin') ?? '').trim().toUpperCase();
  if (!isIsin(isin)) return NextResponse.json({ error: 'ISIN no vàlid' }, { status: 400 });
  try {
    return NextResponse.json(await getFactsheet(isin), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[fund-factsheet]', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Dades no disponibles ara mateix' }, { status: 503 });
  }
}
