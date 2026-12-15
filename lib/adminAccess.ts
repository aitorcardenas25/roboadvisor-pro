// lib/adminAccess.ts
// Dos nivells d'administrador:
//  - Propietari (users.is_owner = true, l'Aitor): ho pot fer tot.
//  - Admin limitat (qualsevol altre admin, p. ex. l'Oriol): treballa amb els
//    clients, però NO pot eliminar/desactivar cap usuari, canviar rols, crear
//    admins, esborrar carteres senceres ni tocar el compte d'un altre admin.
// Es mira sempre a la BD (no a la sessió), perquè un canvi tingui efecte al moment.
import { findUserById, type AppUser } from './users';

type SessionLike = { user?: { id?: string; role?: string; email?: string } } | null;

export interface AdminActor {
  id:      string;
  email?:  string;
  isOwner: boolean;
}

/** Admin actiu que fa la petició (llegit de la BD), o null. */
export async function getAdminActor(session: SessionLike): Promise<AdminActor | null> {
  const id = session?.user?.id;
  if (!id || session?.user?.role !== 'admin') return null;
  const u = await findUserById(id);
  if (!u || !u.active || u.role !== 'admin') return null;
  return { id: u.id, email: u.email || session?.user?.email, isOwner: u.isOwner };
}

export const OWNER_ONLY_ERROR = 'Només el propietari del compte pot fer aquesta acció';

/**
 * Pot aquest admin actuar sobre el compte `target`?
 * Un admin limitat només pot tocar clients (o el seu propi compte); mai el d'un altre admin.
 */
export function canManageAccount(actor: AdminActor, target: Pick<AppUser, 'id' | 'role'>): boolean {
  if (actor.isOwner) return true;
  return target.role !== 'admin' || target.id === actor.id;
}
