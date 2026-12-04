// Avisos d'operació i còpia de seguretat (revisió 2026-12-01).
import { describe, it, expect, vi } from 'vitest';
vi.mock('@/lib/supabase', () => ({ getDb: () => null }));
import { navProblems, stripSecrets, BACKUP_TABLES } from '@/lib/opsAlerts';
import type { FundUpdate } from '@/lib/navAutoUpdate';

const f = (p: Partial<FundUpdate>): FundUpdate => ({ isin: 'X', name: 'Fons', status: 'up_to_date', source: 's', added: 0, lastDate: '2026-11-27', ...p });

describe('navProblems', () => {
  it('avisa dels fons que fallen o porten dies sense preu', () => {
    const s = { today: '2026-12-02', funds: [f({ isin: 'A' }), f({ isin: 'B', status: 'failed' }), f({ isin: 'C', status: 'stale' })] };
    expect(navProblems(s).map(x => x.isin)).toEqual(['B', 'C']);
  });
  it('els fons entrats a mà només s\'avisen els dilluns', () => {
    const manual = f({ isin: 'M', status: 'manual', lastDate: '2026-11-24' });
    expect(navProblems({ today: '2026-12-01', funds: [manual] }).map(x => x.isin)).toEqual([]);   // dimarts
    expect(navProblems({ today: '2026-11-30', funds: [manual] }).map(x => x.isin)).toEqual(['M']); // dilluns
  });
  it('un fons a mà al dia no s\'avisa ni en dilluns', () => {
    expect(navProblems({ today: '2026-11-30', funds: [f({ status: 'manual', lastDate: '2026-11-27' })] })).toEqual([]);
  });
});

describe('còpia de seguretat', () => {
  it('no hi surten mai contrasenyes ni secrets 2FA', () => {
    const rows = stripSecrets('users', [{ id: 'u1', email: 'a@b.c', password_hash: 'x', totp_secret: 'y' }]);
    expect(rows).toEqual([{ id: 'u1', email: 'a@b.c' }]);
  });
  it('inclou les taules dels clients', () => {
    expect(BACKUP_TABLES).toEqual(expect.arrayContaining(['users', 'leads', 'client_holdings', 'client_transactions', 'client_proposals', 'client_consents', 'client_feedback']));
  });
});
