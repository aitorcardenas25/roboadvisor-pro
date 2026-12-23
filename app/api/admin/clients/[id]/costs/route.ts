// GET → cost estimat de la cartera activa d'un client (admin)
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/authOptions';
import { getPortfolioByClientId } from '@/lib/clientPortfolios';
import { loadCostReport } from '@/lib/fundCostsServer';

type S = { user?: { role?: string } } | null;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions) as S;
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'No autoritzat' }, { status: 401 });
  const { id } = await params;
  const portfolio = await getPortfolioByClientId(id);
  if (!portfolio) return NextResponse.json({ report: null });
  try {
    return NextResponse.json({ report: await loadCostReport(portfolio) });
  } catch (err) {
    console.error('[admin/clients/costs]', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'No s\'han pogut calcular els costos' }, { status: 500 });
  }
}
