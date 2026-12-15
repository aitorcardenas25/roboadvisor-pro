// GET → fitxa de tots els fons que es poden triar (i dels que ja tenen clients),
// calculades fins al mateix final de mes.
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/authOptions';
import { getAllFactsheets } from '@/lib/fundFactsheetServer';

type S = { user?: { role?: string } } | null;

export async function GET() {
  const session = await getServerSession(authOptions) as S;
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'No autoritzat' }, { status: 401 });
  try {
    return NextResponse.json(await getAllFactsheets(), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[fund-factsheets]', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Dades no disponibles ara mateix' }, { status: 503 });
  }
}
