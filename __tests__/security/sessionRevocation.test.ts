import { describe, it, expect, vi } from 'vitest';

// Treure l'accés ha de tallar també la sessió oberta (JWT de 8 h).
const status = vi.hoisted(() => ({ byId: {} as Record<string, 'ok' | 'revoked' | 'unknown'> }));
vi.mock('@/lib/users', () => ({
  findUserByCredentials: async () => null, getTotpSecret: async () => null,
  getAccountStatus: async (id: string) => status.byId[id] ?? 'unknown',
}));
vi.mock('@/lib/auditLog', () => ({ logAuditEvent: vi.fn() }));
vi.mock('@/lib/betaActivity', () => ({ recordActivity: vi.fn() }));

import { authOptions } from '@/lib/authOptions';

const jwt = (token: Record<string, unknown>) =>
  authOptions.callbacks!.jwt!({ token, user: undefined, account: null } as never) as unknown as Promise<Record<string, unknown>>;

describe('sessió d\'un compte desactivat', () => {
  it('es tanca del tot (NextAuth esborra la galeta quan el callback falla)', async () => {
    status.byId.oriol = 'revoked';
    await expect(jwt({ id: 'oriol', role: 'admin', name: 'Oriol' })).rejects.toThrow('SESSION_REVOKED');
  });

  it('un compte actiu es manté igual', async () => {
    status.byId.aitor = 'ok';
    expect(await jwt({ id: 'aitor', role: 'admin' })).toMatchObject({ id: 'aitor', role: 'admin' });
  });

  it('un error de BD no fa fora ningú', async () => {
    expect(await jwt({ id: 'pol', role: 'client' })).toMatchObject({ id: 'pol', role: 'client' });
  });
});
