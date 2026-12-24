import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { UsersService } from '../users/users.service';
import { TenantService } from '../tenant/tenant.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { User, UserRole } from '../users/entities/user.entity';
import { CreateUserDto } from '../users/dto/create-user.dto';
import { JwtPayload } from '../../common/interfaces/jwt-payload.interface';

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly tenantService: TenantService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async publicRegister(registerDto: RegisterDto) {
    // Create tenant first (inactive by default)
    const slug = slugify(registerDto.company.name);

    const tenant = await this.tenantService.create({
      name: registerDto.company.name,
      slug: slug,
      isActive: false, // Tenant starts inactive, must be activated by superadmin
    });

    const createUserDto: CreateUserDto = {
      email: registerDto.user.email,
      password: registerDto.user.password,
      name: registerDto.user.fullName,
      role: UserRole.ADMIN,
    };

    // Create admin user for the tenant
    // Unauthenticated self-registration: non-privileged system actor (dto role is fixed to ADMIN).
    // shortcut: compensating delete, not one DB transaction (user creation opens its own,
    // locking the tenant row); a crash between the two writes can still orphan the tenant.
    let user: User;
    try {
      user = await this.usersService.create(createUserDto, tenant.id, {
        userId: 'system:public-register',
        role: UserRole.ADMIN,
      });
    } catch (error) {
      await this.tenantService.remove(tenant.id); // subscription row cascades
      throw error;
    }

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        tenantId: user.tenantId,
      },
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
      },
      status: 'pending_activation' as const,
    };
  }

  async login(loginDto: LoginDto) {
    let user: User | null = null;

    const tenantSlug = loginDto.tenantSlug?.trim().toLowerCase();
    if (tenantSlug) {
      try {
        const tenant = await this.tenantService.findBySlug(tenantSlug);
        user = await this.usersService.findByEmail(loginDto.email, tenant.id);
      } catch {
        throw new UnauthorizedException('E-mail ou senha inválidos');
      }
    } else {
      const users = await this.usersService.findManyByEmail(loginDto.email);

      // Without tenant context, login is allowed only when the email maps to a single account.
      if (users.length === 1) {
        user = users[0];
      }
    }

    if (!user) {
      throw new UnauthorizedException('E-mail ou senha inválidos');
    }

    const isPasswordValid = await bcrypt.compare(
      loginDto.password,
      user.password,
    );

    if (!isPasswordValid) {
      throw new UnauthorizedException('E-mail ou senha inválidos');
    }

    if (!user.isActive) {
      throw new UnauthorizedException('Usuário inativo');
    }

    // Check if tenant is active (skip for superadmin)
    if (user.role !== UserRole.SUPERADMIN) {
      const tenant = await this.tenantService.findOne(user.tenantId);
      if (!tenant.isActive) {
        // code lets the client offer the sales WhatsApp; the copy also fits a later deactivation.
        throw new UnauthorizedException({
          message:
            'O acesso da sua empresa ainda não foi liberado. Se você acabou de se cadastrar, estamos conferindo seus dados.',
          code: 'TENANT_INACTIVE',
        });
      }
    }

    const tokens = this.generateTokens(user);

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        tenantId: user.tenantId,
      },
      ...tokens,
    };
  }

  async refreshToken(refreshTokenDto: RefreshTokenDto) {
    try {
      const payload = this.jwtService.verify<JwtPayload>(
        refreshTokenDto.refresh_token,
        {
          secret: this.configService.getOrThrow<string>('JWT_REFRESH_SECRET'),
        },
      );

      // shortcut: rotated-out refresh tokens stay valid until expiry or a tokenVersion bump; upgrade to a server-side refresh-token family store if reuse detection is needed.
      const user = await this.assertActiveSession(payload, 'refresh');

      return this.generateTokens(user);
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }
  }

  /** Single rule set for access (JwtStrategy) and refresh: returns the DB user or throws 401. */
  async assertActiveSession(
    payload: JwtPayload,
    expectedTyp: JwtPayload['typ'],
  ): Promise<User> {
    if (payload.typ !== expectedTyp) {
      throw new UnauthorizedException();
    }

    const user = await this.usersService.findActiveAuthContext(
      payload.sub,
      payload.tenantId,
    );

    if (
      !user ||
      !user.isActive ||
      user.tokenVersion !== payload.tv ||
      (user.role !== UserRole.SUPERADMIN && !user.tenant?.isActive)
    ) {
      throw new UnauthorizedException();
    }

    return user;
  }

  private ttl(name: string, fallback: string): JwtSignOptions['expiresIn'] {
    // Config strings like '15m' are valid ms-format values; the lib type is a template literal.
    return (this.configService.get<string>(name) ??
      fallback) as JwtSignOptions['expiresIn'];
  }

  private generateTokens(user: User): {
    access_token: string;
    refresh_token: string;
  } {
    const payload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      tenantId: user.tenantId,
      tv: user.tokenVersion,
    };

    const access_token = this.jwtService.sign(
      { ...payload, typ: 'access' as const },
      {
        secret: this.configService.getOrThrow<string>('JWT_SECRET'),
        expiresIn: this.ttl('JWT_EXPIRATION', '15m'),
      },
    );
    const refresh_token = this.jwtService.sign(
      { ...payload, typ: 'refresh' as const },
      {
        secret: this.configService.getOrThrow<string>('JWT_REFRESH_SECRET'),
        expiresIn: this.ttl('JWT_REFRESH_EXPIRATION', '30d'),
      },
    );

    return { access_token, refresh_token };
  }
}

/** "Padaria São João!" -> "padaria-sao-joao": accents transliterated, other runs become one hyphen. */
export function slugify(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
