import { User } from './entities/user.entity';

/** True when applying `changes` to `current` must invalidate the user's issued tokens. */
export function revokesSessions(
  current: Pick<User, 'role' | 'isActive'>,
  changes: { role?: User['role']; isActive?: boolean; password?: string },
): boolean {
  return (
    !!changes.password ||
    (changes.role !== undefined && changes.role !== current.role) ||
    (changes.isActive !== undefined && changes.isActive !== current.isActive)
  );
}
