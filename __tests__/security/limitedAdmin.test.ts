import { describe, it, expect, vi, beforeEach } from 'vitest';

// Admin limitat (p. ex. l'Oriol): treballa amb clients, però no pot eliminar ni
// desactivar cap compte, ni crear admins, ni canviar rols, ni tocar el compte
// del propietari. Només el propietari (users.is_owner) ho pot fer.
const session = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('next-auth', () => ({ getServerSession: async () => session.current }));
vi.mock('@/lib/authOptions', () => ({ authOptions: {} }));
vi.mock('@/lib/auditLog', () => ({ logAuditEvent: vi.fn() }));
vi.mock('@/lib/emails', () => ({
  sendBetaWelcome: vi.fn(async () => ({ success: true })),
  sendAdminInvite: vi.fn(async () => ({ success: true })),
}));
vi.mock('@/lib/passwordLinkUrl', () => ({ passwordLinkFor: async (id: string) => `https://x/contrasenya?t=${id}` }));
vi.mock('@/lib/leads', () => ({ getAllLeads: async () => [] }));
vi.mock('@/lib/proposals', () => ({ getAllProposals: async () => [] }));
vi.mock('@/lib/clientPortfolios', () => ({
  getAllClientPortfolios: async () => [],
  getPortfolioById: async () => null, updatePortfolioMeta: async () => true,
  deleteClientPortfolio: vi.fn(async () => true),
}));

type U = { id: string; role: 'admin' | 'client'; active: boolean; isOwner: boolean; name: string; email: string; username: string };
const db = vi.hoisted(() => ({ users: [] as U[] }));
vi.mock('@/lib/users', () => ({
  findUserById: async (id: string) => db.users.find(u => u.id === id) ?? null,
  getAllUsers: async () => db.users,
  createUser: vi.fn(async (i: Omit<U, 'id' | 'isOwner'>) => ({ ...i, id: 'new', isOwner: false })),
  updateUserRole: vi.fn(async () => true),
  deactivateUser: vi.fn(async (id: string) => { const u = db.users.find(x => x.id === id); if (u) u.active = false; return !!u; }),
  reactivateUser: vi.fn(async () => true),
  updateUserName: vi.fn(async () => true),
  updateUserSubscription: vi.fn(async () => true),
}));

import * as users from '@/lib/users';
import * as emails from '@/lib/emails';
import { deleteClientPortfolio } from '@/lib/clientPortfolios';
import { GET, POST, PATCH, DELETE } from '@/app/api/admin/clients/route';
import { PATCH as patchOne } from '@/app/api/admin/clients/[id]/route';
import { POST as welcome } from '@/app/api/admin/clients/[id]/welcome/route';
import { DELETE as deletePortfolio } from '@/app/api/admin/client-portfolios/[id]/route';

const req = (method: string, body?: unknown) =>
  new Request('http://x', { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }) as never;
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const as = (id: string) => { const u = db.users.find(x => x.id === id)!; session.current = { user: { id: u.id, role: u.role, email: u.email } }; };

beforeEach(() => {
  vi.clearAllMocks();
  db.users = [
    { id: 'aitor', role: 'admin', active: true, isOwner: true,  name: 'Aitor', email: 'a@x', username: 'aitor' },
    { id: 'oriol', role: 'admin', active: true, isOwner: false, name: 'Oriol', email: 'o@x', username: 'oriol' },
    { id: 'pol',   role: 'client', active: true, isOwner: false, name: 'Pol', email: 'p@x', username: 'pol' },
  ];
});

describe('admin limitat', () => {
  it('pot veure la llista de clients i sap que no és propietari', async () => {
    as('oriol');
    const r = await GET(req('GET'));
    expect(r.status).toBe(200);
    expect((await r.json()).me).toEqual({ id: 'oriol', isOwner: false });
  });

  it('pot crear clients però no admins', async () => {
    as('oriol');
    expect((await POST(req('POST', { username: 'joan.g', name: 'Joan', email: 'j@x.com', role: 'client' }))).status).toBe(201);
    expect((await POST(req('POST', { username: 'altre', name: 'Altre', email: 'al@x.com', role: 'admin' }))).status).toBe(403);
  });

  it('no pot desactivar cap client ni el propietari', async () => {
    as('oriol');
    expect((await DELETE(req('DELETE', { id: 'pol' }))).status).toBe(403);
    expect((await DELETE(req('DELETE', { id: 'aitor' }))).status).toBe(403);
    expect(users.deactivateUser).not.toHaveBeenCalled();
  });

  it('no pot canviar rols ni esborrar la cartera d\'un client', async () => {
    as('oriol');
    expect((await PATCH(req('PATCH', { id: 'oriol', role: 'admin' }))).status).toBe(403);
    expect((await PATCH(req('PATCH', { id: 'aitor', role: 'client' }))).status).toBe(403);
    expect((await deletePortfolio(req('DELETE'), params('cport-1'))).status).toBe(403);
    expect(users.updateUserRole).not.toHaveBeenCalled();
    expect(deleteClientPortfolio).not.toHaveBeenCalled();
  });

  it('no pot tocar el compte del propietari (nom ni enllaç de contrasenya)', async () => {
    as('oriol');
    expect((await patchOne(req('PATCH', { name: 'Hacker' }), params('aitor'))).status).toBe(403);
    expect((await welcome(req('POST', {}), params('aitor'))).status).toBe(403);
    // però sí que pot fer la feina amb clients
    expect((await patchOne(req('PATCH', { name: 'Pol Pous' }), params('pol'))).status).toBe(200);
    expect((await welcome(req('POST', {}), params('pol'))).status).toBe(200);
  });

  it('un cop desactivat ja no té accés (la BD mana, no la sessió)', async () => {
    as('oriol');
    db.users.find(u => u.id === 'oriol')!.active = false;
    expect((await GET(req('GET'))).status).toBe(401);
  });
});

describe('propietari', () => {
  it('crea un admin limitat i li envia la invitació d\'admin', async () => {
    as('aitor');
    const r = await POST(req('POST', { username: 'oriol.t', name: 'Oriol T', email: 'o@x.com', role: 'admin', sendWelcome: true }));
    expect(r.status).toBe(201);
    expect(emails.sendAdminInvite).toHaveBeenCalled();
    expect(emails.sendBetaWelcome).not.toHaveBeenCalled();
  });

  it('pot treure i tornar a donar l\'accés a l\'admin limitat', async () => {
    as('aitor');
    expect((await DELETE(req('DELETE', { id: 'oriol' }))).status).toBe(200);
    expect(db.users.find(u => u.id === 'oriol')!.active).toBe(false);
    expect((await PATCH(req('PATCH', { id: 'oriol', active: true }))).status).toBe(200);
  });

  it('no es pot desactivar ni treure el rol a si mateix', async () => {
    as('aitor');
    expect((await DELETE(req('DELETE', { id: 'aitor' }))).status).toBe(403);
    expect((await PATCH(req('PATCH', { id: 'aitor', role: 'client' }))).status).toBe(403);
  });

  it('pot esborrar la cartera d\'un client', async () => {
    as('aitor');
    expect((await deletePortfolio(req('DELETE'), params('cport-1'))).status).toBe(200);
  });
});
