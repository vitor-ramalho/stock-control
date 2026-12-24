import { UnauthorizedException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { UsersService } from '../users/users.service';
import { TenantService } from '../tenant/tenant.service';
import { User, UserRole } from '../users/entities/user.entity';
import { Tenant } from '../tenant/entities/tenant.entity';
import { JwtPayload } from '../../common/interfaces/jwt-payload.interface';

const config: Record<string, string> = {
  JWT_SECRET: 'access-secret',
  JWT_EXPIRATION: '10m',
  JWT_REFRESH_SECRET: 'refresh-secret',
  JWT_REFRESH_EXPIRATION: '20d',
};

const basePayload: JwtPayload = {
  sub: 'user-1',
  email: 'admin@example.com',
  role: UserRole.ADMIN,
  tenantId: 'tenant-1',
  typ: 'refresh',
  tv: 3,
};

const dbUser = (over: Partial<User> = {}) =>
  ({
    id: 'user-1',
    email: 'admin@example.com',
    role: UserRole.ADMIN,
    tenantId: 'tenant-1',
    isActive: true,
    tokenVersion: 3,
    tenant: { id: 'tenant-1', isActive: true },
    ...over,
  }) as User;

describe('AuthService', () => {
  let service: AuthService;
  let usersService: jest.Mocked<UsersService>;
  let tenantService: jest.Mocked<TenantService>;
  let jwtService: jest.Mocked<JwtService>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: UsersService,
          useValue: {
            create: jest.fn(),
            findOne: jest.fn(),
            findActiveAuthContext: jest.fn(),
            findByEmail: jest.fn(),
            findByEmailOnly: jest.fn(),
            findManyByEmail: jest.fn(),
          },
        },
        {
          provide: TenantService,
          useValue: {
            create: jest.fn(),
            findOne: jest.fn(),
            findBySlug: jest.fn(),
            remove: jest.fn(),
          },
        },
        {
          provide: JwtService,
          useValue: {
            sign: jest.fn().mockReturnValue('token-value'),
            verify: jest.fn(),
          },
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((k: string) => config[k]),
            getOrThrow: jest.fn((k: string) => config[k]),
          },
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
    usersService = module.get(UsersService);
    tenantService = module.get(TenantService);
    jwtService = module.get(JwtService);

    jest.spyOn(bcrypt, 'compare').mockResolvedValue(true as never);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('rejects login without tenantSlug when email exists in multiple tenants', async () => {
    usersService.findManyByEmail.mockResolvedValue([
      {
        id: 'user-1',
        tenantId: 'tenant-1',
      },
      {
        id: 'user-2',
        tenantId: 'tenant-2',
      },
    ] as User[]);

    await expect(
      service.login({
        email: 'admin@example.com',
        password: 'secret123',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it.each([
    ['inactive tenant', { isActive: true }, false],
    ['inactive user', { isActive: false }, true],
  ])('rejects login for an %s (AC8)', async (_label, userState, tenantActive) => {
    const signSpy = jest.spyOn(jwtService, 'sign');
    tenantService.findBySlug.mockResolvedValue({
      id: 'tenant-1',
      slug: 'loja-a',
      isActive: tenantActive,
    } as Tenant);
    usersService.findByEmail.mockResolvedValue({
      id: 'user-1',
      email: 'admin@example.com',
      password: 'hashed-password',
      role: UserRole.ADMIN,
      tenantId: 'tenant-1',
      ...userState,
    } as User);
    tenantService.findOne.mockResolvedValue({
      id: 'tenant-1',
      slug: 'loja-a',
      isActive: tenantActive,
    } as Tenant);

    await expect(
      service.login({
        email: 'admin@example.com',
        password: 'secret123',
        tenantSlug: 'loja-a',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(signSpy).not.toHaveBeenCalled();
  });

  it('authenticates with tenantSlug and valid credentials', async () => {
    const signSpy = jest.spyOn(jwtService, 'sign');
    tenantService.findBySlug.mockResolvedValue({
      id: 'tenant-1',
      slug: 'loja-a',
      isActive: true,
    } as Tenant);

    usersService.findByEmail.mockResolvedValue({
      id: 'user-1',
      email: 'admin@example.com',
      name: 'Admin',
      password: 'hashed-password',
      role: UserRole.ADMIN,
      tenantId: 'tenant-1',
      isActive: true,
    } as User);

    tenantService.findOne.mockResolvedValue({
      id: 'tenant-1',
      slug: 'loja-a',
      isActive: true,
    } as Tenant);

    const result = await service.login({
      email: 'admin@example.com',
      password: 'secret123',
      tenantSlug: 'loja-a',
    });

    expect(result.user.tenantId).toBe('tenant-1');
    expect(signSpy).toHaveBeenCalled();
  });

  it('signs access with JWT_SECRET/JWT_EXPIRATION and refresh with the refresh secret/TTL', async () => {
    jwtService.verify.mockReturnValue(basePayload);
    usersService.findActiveAuthContext.mockResolvedValue(dbUser());
    const signSpy = jest.spyOn(jwtService, 'sign');
    const verifySpy = jest.spyOn(jwtService, 'verify');

    await service.refreshToken({ refresh_token: 'r' });

    const [access, refresh] = signSpy.mock.calls;
    expect(access[0]).toMatchObject({ typ: 'access', tv: 3 });
    expect(access[1]).toEqual({ secret: 'access-secret', expiresIn: '10m' });
    expect(refresh[0]).toMatchObject({ typ: 'refresh', tv: 3 });
    expect(refresh[1]).toEqual({ secret: 'refresh-secret', expiresIn: '20d' });
    expect(verifySpy).toHaveBeenCalledWith('r', {
      secret: 'refresh-secret',
    });
  });

  it('rejects refresh with an access-typ token', async () => {
    jwtService.verify.mockReturnValue({ ...basePayload, typ: 'access' });
    usersService.findActiveAuthContext.mockResolvedValue(dbUser());

    await expect(
      service.refreshToken({ refresh_token: 'a' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects refresh on tokenVersion mismatch', async () => {
    jwtService.verify.mockReturnValue({ ...basePayload, tv: 2 });
    usersService.findActiveAuthContext.mockResolvedValue(dbUser());

    await expect(
      service.refreshToken({ refresh_token: 'r' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  describe('assertActiveSession', () => {
    const access = { ...basePayload, typ: 'access' as const };

    it('rejects a refresh-typ token as access', async () => {
      usersService.findActiveAuthContext.mockResolvedValue(dbUser());
      await expect(
        service.assertActiveSession(basePayload, 'access'),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it.each([
      ['missing user', null],
      ['inactive user', dbUser({ isActive: false })],
      ['inactive tenant', dbUser({ tenant: { isActive: false } as Tenant })],
      ['tv mismatch', dbUser({ tokenVersion: 4 })],
    ])('rejects %s', async (_n, user) => {
      usersService.findActiveAuthContext.mockResolvedValue(user);
      await expect(
        service.assertActiveSession(access, 'access'),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('lets a superadmin through an inactive tenant and returns the DB user', async () => {
      const user = dbUser({
        role: UserRole.SUPERADMIN,
        tenant: { isActive: false } as Tenant,
      });
      usersService.findActiveAuthContext.mockResolvedValue(user);
      await expect(service.assertActiveSession(access, 'access')).resolves.toBe(
        user,
      );
    });
  });

  it('register returns no tokens and pending_activation status', async () => {
    tenantService.create.mockResolvedValue({
      id: 'tenant-1',
      name: 'Loja',
      slug: 'loja',
    } as Tenant);
    usersService.create.mockResolvedValue(dbUser());

    const result = await service.publicRegister({
      company: { name: 'Loja' },
      user: { email: 'a@b.co', password: 'secret123', fullName: 'A' },
    } as never);

    expect(result.status).toBe('pending_activation');
    expect(result).not.toHaveProperty('access_token');
    expect(result).not.toHaveProperty('refresh_token');
    expect(jest.spyOn(jwtService, 'sign')).not.toHaveBeenCalled();
  });

  it('register removes the tenant when the admin user cannot be created', async () => {
    tenantService.create.mockResolvedValue({ id: 'tenant-1', name: 'Loja', slug: 'loja' } as Tenant);
    usersService.create.mockRejectedValue(new Error('db down'));

    await expect(
      service.publicRegister({
        company: { name: 'Loja' },
        user: { email: 'a@b.co', password: 'secret123', fullName: 'A' },
      } as never),
    ).rejects.toThrow('db down');
    expect(tenantService.remove).toHaveBeenCalledWith('tenant-1');
  });

  it('register derives an accent-free slug', async () => {
    tenantService.create.mockResolvedValue({ id: 't', name: 'x', slug: 'x' } as Tenant);
    usersService.create.mockResolvedValue(dbUser());

    await service.publicRegister({
      company: { name: '  Padaria São João & Cia!' },
      user: { email: 'a@b.co', password: 'secret123', fullName: 'A' },
    } as never);

    expect(tenantService.create).toHaveBeenCalledWith(expect.objectContaining({ slug: 'padaria-sao-joao-cia' }));
  });
});
