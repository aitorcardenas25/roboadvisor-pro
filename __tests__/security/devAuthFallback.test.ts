// Regressió: sense Supabase, la contrasenya es comparava en TEXT PLA i el camí
// també funcionava en producció. Ara: bcrypt sempre i, a producció, ningú entra.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const ORIGINAL_ENV = { ...process.env };
const PWD = 'una-contrasenya-de-prova-llarga';

async function loadUsers() {
  vi.resetModules();
  return import('@/lib/users');
}

describe('login sense base de dades', () => {
  beforeEach(() => {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.VERCEL_ENV;
    process.env.ADMIN_USERNAME = 'admin';
    process.env.ADMIN_PASSWORD = PWD;
    process.env.AUTHORIZED_USERS = JSON.stringify([{ username: 'marta', password: 'marta-contrasenya-llarga', name: 'Marta', email: 'm@x.com', role: 'client', active: true }]);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    vi.restoreAllMocks();
  });

  it('en dev entra amb la contrasenya bona i no amb una dolenta', async () => {
    (process.env as Record<string, string>).NODE_ENV = 'test';
    const { findUserByCredentials } = await loadUsers();
    expect((await findUserByCredentials('admin', PWD))?.role).toBe('admin');
    expect((await findUserByCredentials('marta', 'marta-contrasenya-llarga'))?.username).toBe('marta');
    expect(await findUserByCredentials('admin', 'dolenta')).toBeNull();
  });

  it('a producció (NODE_ENV) no entra ningú, ni amb la contrasenya bona', async () => {
    (process.env as Record<string, string>).NODE_ENV = 'production';
    const { findUserByCredentials } = await loadUsers();
    expect(await findUserByCredentials('admin', PWD)).toBeNull();
    expect(await findUserByCredentials('marta', 'marta-contrasenya-llarga')).toBeNull();
  });

  it('a Vercel (production o preview) tampoc', async () => {
    const { devAuthFallbackAllowed } = await loadUsers();
    expect(devAuthFallbackAllowed({ NODE_ENV: 'development', VERCEL_ENV: 'production' })).toBe(false);
    expect(devAuthFallbackAllowed({ NODE_ENV: 'development', VERCEL_ENV: 'preview' })).toBe(false);
    expect(devAuthFallbackAllowed({ NODE_ENV: 'development' })).toBe(true);
  });

  it('el segell de l\'enllaç de contrasenya no conté la contrasenya en clar', async () => {
    (process.env as Record<string, string>).NODE_ENV = 'test';
    const { getPasswordStamp } = await loadUsers();
    const stamp = await getPasswordStamp('dev-admin-1');
    expect(stamp).toBeTruthy();
    expect(stamp).not.toContain(PWD);
  });
});
