import { ForbiddenException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { UsersService } from './users.service';
import { User, UserRole } from './entities/user.entity';

const admin = { userId: 'a1', role: UserRole.ADMIN };
const superadmin = { userId: 's1', role: UserRole.SUPERADMIN };

const entitlements = {
  assertCanAddUser: jest.fn().mockResolvedValue(undefined),
  withUserSlot: jest.fn(),
};
// Mirrors EntitlementsService.withUserSlot: limit check, then fn with a manager exposing the repo.
const slotMock =
  (repo: object) =>
  async (tenantId: string, fn: (m: unknown) => Promise<unknown>) => {
    await entitlements.assertCanAddUser(tenantId);
    return fn({ getRepository: () => repo });
  };

describe('UsersService.update tokenVersion', () => {
  let service: UsersService;
  const repo = { findOne: jest.fn(), save: jest.fn(), increment: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    jest.spyOn(bcrypt, 'hash').mockResolvedValue('hashed' as never);
    repo.findOne.mockResolvedValue({
      id: 'u1',
      role: UserRole.CASHIER,
      isActive: true,
    });
    repo.save.mockImplementation((u: User) => Promise.resolve(u));
    const module = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: getRepositoryToken(User), useValue: repo },
        { provide: EntitlementsService, useValue: entitlements },
      ],
    }).compile();
    service = module.get(UsersService);
  });

  it.each([
    [{ role: UserRole.MANAGER }],
    [{ password: 'new-secret' }],
    [{ isActive: false }],
  ])('bumps on %o', async (dto) => {
    await service.update('u1', dto, 't1', admin);
    expect(repo.increment).toHaveBeenCalledWith(
      { id: 'u1', tenantId: 't1' },
      'tokenVersion',
      1,
    );
  });

  it('does not bump on name/email-only change', async () => {
    await service.update('u1', { name: 'N', email: 'n@x.co' }, 't1', admin);
    expect(repo.increment).not.toHaveBeenCalled();
  });
});

describe('UsersService.findActiveAuthContext', () => {
  it('selects every field token generation needs (refresh re-signs from it)', async () => {
    const repo = { findOne: jest.fn().mockResolvedValue(null) };
    const module = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: getRepositoryToken(User), useValue: repo },
        { provide: EntitlementsService, useValue: entitlements },
      ],
    }).compile();
    await module.get(UsersService).findActiveAuthContext('u1', 't1');
    expect(repo.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          id: true,
          tenantId: true,
          email: true,
          role: true,
          isActive: true,
          tokenVersion: true,
        }) as unknown,
      }),
    );
  });
});

describe('UsersService privilege rules', () => {
  let service: UsersService;
  const repo = {
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    remove: jest.fn(),
    increment: jest.fn(),
  };
  const target = (role: UserRole, id = 'u1') => ({ id, role, isActive: true });
  const newUser = (role: UserRole) => ({
    email: 'n@x.co',
    password: 'secret123',
    name: 'N',
    role,
  });

  beforeEach(async () => {
    jest.resetAllMocks();
    jest.spyOn(bcrypt, 'hash').mockResolvedValue('hashed' as never);
    repo.create.mockImplementation((u: object) => u);
    repo.save.mockImplementation((u: User) => Promise.resolve(u));
    entitlements.withUserSlot.mockImplementation(slotMock(repo));
    const module = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: getRepositoryToken(User), useValue: repo },
        { provide: EntitlementsService, useValue: entitlements },
      ],
    }).compile();
    service = module.get(UsersService);
  });

  it('AC1: admin cannot create a superadmin', async () => {
    repo.findOne.mockResolvedValue(null);
    await expect(
      service.create(newUser(UserRole.SUPERADMIN), 't1', admin),
    ).rejects.toThrow(ForbiddenException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('AC1: admin cannot promote to superadmin', async () => {
    repo.findOne.mockResolvedValue(target(UserRole.CASHIER));
    await expect(
      service.update('u1', { role: UserRole.SUPERADMIN }, 't1', admin),
    ).rejects.toThrow(ForbiddenException);
    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.increment).not.toHaveBeenCalled();
  });

  it('superadmin can create and assign superadmin', async () => {
    repo.findOne.mockResolvedValueOnce(null);
    await service.create(newUser(UserRole.SUPERADMIN), 't1', superadmin);
    repo.findOne.mockResolvedValue(target(UserRole.CASHIER));
    await service.update('u1', { role: UserRole.SUPERADMIN }, 't1', superadmin);
    expect(repo.save).toHaveBeenCalledTimes(2);
  });

  it.each([UserRole.ADMIN, UserRole.MANAGER, UserRole.CASHIER, UserRole.USER])(
    'AC2: admin can create and assign %s',
    async (role) => {
      repo.findOne.mockResolvedValueOnce(null);
      await service.create(newUser(role), 't1', admin);
      repo.findOne.mockResolvedValue(target(UserRole.CASHIER));
      await service.update('u1', { role }, 't1', admin);
      expect(repo.save).toHaveBeenCalledTimes(2);
    },
  );

  it('AC3: cannot change own role, same role or other fields are fine', async () => {
    repo.findOne.mockResolvedValue(target(UserRole.ADMIN, 'a1'));
    await expect(
      service.update('a1', { role: UserRole.MANAGER }, 't1', admin),
    ).rejects.toThrow(ForbiddenException);
    expect(repo.save).not.toHaveBeenCalled();
    await service.update(
      'a1',
      { name: 'New', role: UserRole.ADMIN },
      't1',
      admin,
    );
    expect(repo.save).toHaveBeenCalledTimes(1);
  });

  it('admin cannot update or remove a superadmin; superadmin can', async () => {
    repo.findOne.mockResolvedValue(target(UserRole.SUPERADMIN));
    await expect(
      service.update('u1', { name: 'X' }, 't1', admin),
    ).rejects.toThrow(ForbiddenException);
    await expect(service.remove('u1', 't1', admin)).rejects.toThrow(
      ForbiddenException,
    );
    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.remove).not.toHaveBeenCalled();
    await service.update('u1', { name: 'X' }, 't1', superadmin);
    await service.remove('u1', 't1', superadmin);
    expect(repo.save).toHaveBeenCalledTimes(1);
    expect(repo.remove).toHaveBeenCalledTimes(1);
  });

  describe('plan maxUsers limit', () => {
    const limit = () =>
      new ForbiddenException({ code: 'PLAN_LIMIT_REACHED', limit: 'maxUsers' });

    it('create is blocked when the plan limit is reached', async () => {
      repo.findOne.mockResolvedValue(null);
      entitlements.assertCanAddUser.mockRejectedValueOnce(limit());
      await expect(
        service.create(newUser(UserRole.CASHIER), 't1', admin),
      ).rejects.toThrow(ForbiddenException);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('reactivating an inactive user is checked; other updates are not', async () => {
      repo.findOne.mockResolvedValue({
        ...target(UserRole.CASHIER),
        isActive: false,
      });
      entitlements.assertCanAddUser.mockRejectedValueOnce(limit());
      await expect(
        service.update('u1', { isActive: true }, 't1', admin),
      ).rejects.toThrow(ForbiddenException);
      expect(repo.save).not.toHaveBeenCalled();
      entitlements.assertCanAddUser.mockClear();
      repo.findOne.mockResolvedValue({
        ...target(UserRole.CASHIER),
        isActive: true,
      });
      await service.update('u1', { name: 'N2' }, 't1', admin);
      expect(entitlements.assertCanAddUser).not.toHaveBeenCalled();
    });

    it('a superadmin user does not consume a slot', async () => {
      repo.findOne.mockResolvedValue(null);
      await service.create(newUser(UserRole.SUPERADMIN), 't1', superadmin);
      expect(entitlements.assertCanAddUser).not.toHaveBeenCalled();
    });
  });
});
