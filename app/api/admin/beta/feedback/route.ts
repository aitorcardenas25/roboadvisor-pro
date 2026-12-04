// GET → opinions dels clients de la beta, amb el resum (mitjana, disposició a pagar).
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/authOptions';
import { getAllUsers } from '@/lib/users';
import { listFeedback, summarizeFeedback } from '@/lib/betaFeedback';

type S = { user?: { role?: string } } | null;

export async function GET() {
  const session = await getServerSession(authOptions) as S;
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'No autoritzat' }, { status: 401 });
  const [rows, users] = await Promise.all([listFeedback(), getAllUsers()]);
  const names = new Map(users.map(u => [u.id, u.name]));
  return NextResponse.json({
    summary: summarizeFeedback(rows),
    items: rows.map(r => ({ ...r, name: names.get(r.userId) ?? r.userId })),
  }, { headers: { 'Cache-Control': 'no-store' } });
}
