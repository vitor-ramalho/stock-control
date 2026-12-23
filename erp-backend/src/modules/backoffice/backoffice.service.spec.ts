import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { SubscriptionService } from '../entitlements/subscription.service';
import { BackofficeService } from './backoffice.service';
import { BackofficeAuditService } from '../entitlements/backoffice-audit.service';
import { Tenant } from '../tenant/entities/tenant.entity';
import { User, UserRole } from '../users/entities/user.entity';

describe('BackofficeService.updateTenantUser tokenVersion', () => {
  let service: BackofficeService;
  let saved: User;
  const userRepo = { findOne: jest.fn(), save: jest.fn() };
  const tenantRepo = { findOne: jest.fn() };
  const audit = { record: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    tenantRepo.findOne.mockResolvedValue({ id: 't1' });
    userRepo.findOne.mockResolvedValue({
      id: 'u1',
      email: 'a@x.co',
      name: 'A',
      role: UserRole.CASHIER,
      isActive: true,
      tokenVersion: 5,
    });
    userRepo.save.mockImplementation((u: User) => {
      saved = u;
      return Promise.resolve(u);
    });
    const module = await Test.createTestingModule({
      providers: [
        BackofficeService,
        { provide: getRepositoryToken(Tenant), useValue: tenantRepo },
        { provide: getRepositoryToken(User), useValue: userRepo },
        { provide: BackofficeAuditService, useValue: audit },
        { provide: SubscriptionService, useValue: {} },
        { provide: EntitlementsService, useValue: {} },
      ],
    }).compile();
    service = module.get(BackofficeService);
  });

  it.each([
    [{ role: UserRole.ADMIN }],
    [{ password: 'new-secret' }],
    [{ isActive: false }],
  ])('bumps on %o', async (dto) => {
    await service.updateTenantUser('t1', 'u1', dto, 'actor');
    expect(saved.tokenVersion).toBe(6);
  });

  it('does not bump on name/email-only change', async () => {
    await service.updateTenantUser('t1', 'u1', { name: 'B' }, 'actor');
    expect(saved.tokenVersion).toBe(5);
  });
});

describe('BackofficeService audit', () => {
  it('never writes the password into the audit payload', async () => {
    const audit = { record: jest.fn() };
    const userRepo = {
      findOne: jest.fn().mockResolvedValue({
        id: 'u1',
        email: 'a@x.co',
        role: UserRole.CASHIER,
        isActive: true,
        tokenVersion: 0,
      }),
      save: jest.fn((u: User) => Promise.resolve(u)),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        BackofficeService,
        {
          provide: getRepositoryToken(Tenant),
          useValue: { findOne: jest.fn().mockResolvedValue({ id: 't1' }) },
        },
        { provide: getRepositoryToken(User), useValue: userRepo },
        { provide: BackofficeAuditService, useValue: audit },
        { provide: SubscriptionService, useValue: {} },
        { provide: EntitlementsService, useValue: {} },
      ],
    }).compile();
    await moduleRef
      .get(BackofficeService)
      .updateTenantUser(
        't1',
        'u1',
        { password: 'secret1', name: 'N' },
        'actor',
      );
    expect(audit.record).toHaveBeenCalledWith('actor', 't1', 'user.update', {
      userId: 'u1',
      name: 'N',
      passwordChanged: true,
    });
  });
});
