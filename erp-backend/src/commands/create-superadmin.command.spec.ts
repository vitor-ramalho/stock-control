import { CreateSuperadminCommand } from './create-superadmin.command';
import { SeedCommand } from './seed.command';
import { UserRole } from '../modules/users/entities/user.entity';

function setup(existingUser: unknown = null, existingTenant: unknown = null) {
  const saved: any[] = [];
  const manager = {
    findOne: jest.fn((entity: any) =>
      Promise.resolve(entity.name === 'User' ? existingUser : existingTenant),
    ),
    create: jest.fn((_e: any, data: any) => ({ id: 't1', ...data })),
    save: jest.fn((x: any) => {
      saved.push(x);
      return Promise.resolve(x);
    }),
  };
  const qr = {
    connect: jest.fn(),
    startTransaction: jest.fn(),
    commitTransaction: jest.fn(),
    rollbackTransaction: jest.fn(),
    release: jest.fn(),
    manager,
  };
  const ds = { createQueryRunner: jest.fn(() => qr) } as any;
  return { ds, qr, saved };
}

describe('bootstrap commands', () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.SUPERADMIN_EMAIL = 'Boss@Example.com';
    process.env.SUPERADMIN_PASSWORD = 'a-long-password-123';
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    process.env = { ...env };
    jest.restoreAllMocks();
  });

  it('seed refuses in production and touches nothing', async () => {
    process.env.NODE_ENV = 'production';
    const { ds } = setup();
    await expect(new SeedCommand(ds).run()).rejects.toThrow(/production/);
    expect(ds.createQueryRunner).not.toHaveBeenCalled();
  });

  it('creates SUPERADMIN on an active platform tenant with hashed password', async () => {
    const { ds, qr, saved } = setup();
    await new CreateSuperadminCommand(ds).run();
    expect(saved[0]).toMatchObject({ slug: 'platform', isActive: true });
    expect(saved[1]).toMatchObject({
      email: 'boss@example.com',
      role: UserRole.SUPERADMIN,
      tenantId: 't1',
    });
    expect(saved[1].password).not.toBe('a-long-password-123');
    expect(qr.commitTransaction).toHaveBeenCalled();
  });

  it('refuses a duplicate email and writes nothing', async () => {
    const { ds, qr, saved } = setup({ id: 'u1' });
    await expect(new CreateSuperadminCommand(ds).run()).rejects.toThrow(
      /already exists/,
    );
    expect(saved).toHaveLength(0);
    expect(qr.rollbackTransaction).toHaveBeenCalled();
  });

  it('refuses a short password and invalid email before opening a transaction', async () => {
    const { ds } = setup();
    process.env.SUPERADMIN_PASSWORD = 'short';
    await expect(new CreateSuperadminCommand(ds).run()).rejects.toThrow(
      /12 characters/,
    );
    process.env.SUPERADMIN_PASSWORD = 'a-long-password-123';
    process.env.SUPERADMIN_EMAIL = 'nope';
    await expect(new CreateSuperadminCommand(ds).run()).rejects.toThrow(/EMAIL/);
    expect(ds.createQueryRunner).not.toHaveBeenCalled();
  });
});
