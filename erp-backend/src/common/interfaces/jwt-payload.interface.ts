import { UserRole } from '../../modules/users/entities/user.entity';

export interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
  tenantId: string;
  typ: 'access' | 'refresh';
  /** User.tokenVersion at issue time; a mismatch revokes the token. */
  tv: number;
}
