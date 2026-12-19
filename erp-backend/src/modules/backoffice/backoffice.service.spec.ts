import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BackofficeService } from './backoffice.service';
import { Tenant } from '../tenant/entities/tenant.entity';
import { User, UserRole } from '../users/entities/user.entity';

describe('BackofficeService.updateTenantUser tokenVersion', () => {
  let service: BackofficeService;
  let saved: User;
  const userRepo = { findOne: jest.fn(), save: jest.fn() };
  const tenantRepo = { findOne: jest.fn() };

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
      ],
    }).compile();
    service = module.get(BackofficeService);
  });

  it.each([
    [{ role: UserRole.ADMIN }],
    [{ password: 'new-secret' }],
    [{ isActive: false }],
  ])('bumps on %o', async (dto) => {
    await service.updateTenantUser('t1', 'u1', dto);
    expect(saved.tokenVersion).toBe(6);
  });

  it('does not bump on name/email-only change', async () => {
    await service.updateTenantUser('t1', 'u1', { name: 'B' });
    expect(saved.tokenVersion).toBe(5);
  });
});
