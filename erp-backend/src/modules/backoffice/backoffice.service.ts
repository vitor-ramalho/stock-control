import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, In, Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { Tenant } from '../tenant/entities/tenant.entity';
import { User, UserRole } from '../users/entities/user.entity';
import { revokesSessions } from '../users/session-revocation';
import { BackofficeAuditService } from '../entitlements/backoffice-audit.service';
import { UpdateTenantStatusDto } from '../entitlements/dto/subscription.dto';
import { TenantSubscription } from '../entitlements/entities/tenant-subscription.entity';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { SubscriptionService } from '../entitlements/subscription.service';
import { subscriptionAccess } from '../entitlements/subscription-access';
import { localDay } from '../recurrence/recurrence-schedule';
import { CreateTenantUserDto } from './dto/create-tenant-user.dto';
import { UpdateTenantUserDto } from './dto/update-tenant-user.dto';

@Injectable()
export class BackofficeService {
  constructor(
    @InjectRepository(Tenant)
    private readonly tenantRepository: Repository<Tenant>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly audit: BackofficeAuditService,
    private readonly subscriptions: SubscriptionService,
    private readonly entitlements: EntitlementsService,
  ) {}

  async findAllTenants(page = 1, pageSize = 20, search?: string) {
    const size = Math.min(Math.max(pageSize, 1), 100);
    const current = Math.max(page, 1);
    const term = search?.trim();
    // ILIKE wildcards in user input are escaped so search stays a plain substring match.
    const like = term ? `%${term.replace(/[\\%_]/g, '\\$&')}%` : undefined;
    const [tenants, total] = await this.tenantRepository.findAndCount({
      where: like ? [{ name: ILike(like) }, { slug: ILike(like) }] : {},
      order: { createdAt: 'DESC' },
      skip: (current - 1) * size,
      take: size,
    });

    const subs = tenants.length
      ? await this.tenantRepository.manager
          .getRepository(TenantSubscription)
          .find({
            where: { tenantId: In(tenants.map((t) => t.id)) },
            relations: { plan: true },
          })
      : [];
    const subByTenant = new Map(subs.map((s) => [s.tenantId, s]));
    const today = localDay(new Date()).date;

    return {
      items: tenants.map((tenant) => {
        const sub = subByTenant.get(tenant.id);
        return {
          id: tenant.id,
          name: tenant.name,
          slug: tenant.slug,
          isActive: tenant.isActive,
          createdAt: tenant.createdAt,
          updatedAt: tenant.updatedAt,
          planName: sub?.plan.name ?? null,
          subscriptionStatus: sub?.status ?? null,
          accessState: sub ? subscriptionAccess(sub, today).state : null,
        };
      }),
      total,
      page: current,
      pageSize: size,
    };
  }

  async findOneTenant(id: string) {
    const tenant = await this.tenantRepository.findOne({
      where: { id },
    });

    if (!tenant) {
      throw new NotFoundException(`Tenant with ID ${id} not found`);
    }

    return {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      isActive: tenant.isActive,
      createdAt: tenant.createdAt,
      updatedAt: tenant.updatedAt,
    };
  }

  async findTenantUsers(tenantId: string) {
    await this.ensureTenantExists(tenantId);

    const users = await this.userRepository.find({
      where: { tenantId },
      order: {
        createdAt: 'DESC',
      },
    });

    return users.map((user) => this.sanitizeUser(user));
  }

  async createTenantUser(
    tenantId: string,
    dto: CreateTenantUserDto,
    actorUserId: string,
  ) {
    await this.ensureTenantExists(tenantId);

    const existingUser = await this.userRepository.findOne({
      where: { tenantId, email: dto.email },
    });

    if (existingUser) {
      throw new ConflictException(
        'Já existe um usuário com este e-mail nesta empresa',
      );
    }

    const hashedPassword = await bcrypt.hash(dto.password, 10);
    const build = (repo: Repository<User>) =>
      repo.save(
        repo.create({
          tenantId,
          email: dto.email,
          name: dto.name,
          role: dto.role,
          isActive: true,
          password: hashedPassword,
        }),
      );
    const savedUser =
      dto.role !== UserRole.SUPERADMIN && !dto.ignoreLimit
        ? await this.entitlements.withUserSlot(tenantId, (m) =>
            build(m.getRepository(User)),
          )
        : await build(this.userRepository);
    await this.audit.record(actorUserId, tenantId, 'user.create', {
      userId: savedUser.id,
      email: savedUser.email,
      role: savedUser.role,
      ignoredLimit: !!dto.ignoreLimit,
    });
    return this.sanitizeUser(savedUser);
  }

  async updateTenantUser(
    tenantId: string,
    userId: string,
    dto: UpdateTenantUserDto,
    actorUserId: string,
  ) {
    const saved = await this.applyUserUpdate(tenantId, userId, dto);
    // Never log the password value, only that it changed.
    const { password, ...rest } = dto;
    await this.audit.record(actorUserId, tenantId, 'user.update', {
      userId,
      ...rest,
      ...(password ? { passwordChanged: true } : {}),
    });
    return saved;
  }

  private async applyUserUpdate(
    tenantId: string,
    userId: string,
    dto: UpdateTenantUserDto,
  ) {
    await this.ensureTenantExists(tenantId);

    const user = await this.userRepository.findOne({
      where: { id: userId, tenantId },
    });

    if (!user) {
      throw new NotFoundException('Usuário não encontrado');
    }

    if (dto.email && dto.email.toLowerCase() !== user.email.toLowerCase()) {
      const existingEmail = await this.userRepository.findOne({
        where: { tenantId, email: dto.email },
      });

      if (existingEmail && existingEmail.id !== userId) {
        throw new ConflictException(
          'Já existe um usuário com este e-mail nesta empresa',
        );
      }
    }

    const reactivates =
      dto.isActive === true &&
      !user.isActive &&
      user.role !== UserRole.SUPERADMIN;

    if (revokesSessions(user, dto)) {
      user.tokenVersion += 1;
    }

    if (dto.password) {
      user.password = await bcrypt.hash(dto.password, 10);
    }

    if (dto.name !== undefined) user.name = dto.name;
    if (dto.email !== undefined) user.email = dto.email;
    if (dto.role !== undefined) user.role = dto.role;
    if (dto.isActive !== undefined) user.isActive = dto.isActive;

    const savedUser = reactivates
      ? await this.entitlements.withUserSlot(tenantId, (m) =>
          m.getRepository(User).save(user),
        )
      : await this.userRepository.save(user);
    return this.sanitizeUser(savedUser);
  }

  async updateTenantUserStatus(
    tenantId: string,
    userId: string,
    isActive: boolean,
    actorUserId: string,
  ) {
    const updated = await this.applyUserUpdate(tenantId, userId, { isActive });
    await this.audit.record(actorUserId, tenantId, 'user.status', {
      userId,
      isActive,
    });

    return {
      ...updated,
      message: `User ${isActive ? 'activated' : 'deactivated'} successfully`,
    };
  }

  async updateTenantStatus(
    id: string,
    dto: UpdateTenantStatusDto,
    actorUserId: string,
    reason?: string,
  ) {
    const { isActive } = dto;
    const tenant = await this.tenantRepository.findOne({
      where: { id },
    });

    if (!tenant) {
      throw new NotFoundException(`Tenant with ID ${id} not found`);
    }

    // Activation with a plan starts the trial (before the flag flips, so an unknown plan changes nothing).
    if (isActive && dto.planId) {
      await this.subscriptions.activateTrial(
        actorUserId,
        id,
        dto.planId,
        dto.trialDays,
      );
    }
    tenant.isActive = isActive;
    await this.tenantRepository.save(tenant);
    await this.audit.record(actorUserId, id, 'tenant.status', {
      isActive,
      ...(reason ? { reason } : {}),
    });

    return {
      id: tenant.id,
      name: tenant.name,
      isActive: tenant.isActive,
      message: `Tenant ${isActive ? 'activated' : 'deactivated'} successfully`,
    };
  }

  async ensureTenantExists(tenantId: string) {
    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
    });

    if (!tenant) {
      throw new NotFoundException(`Tenant with ID ${tenantId} not found`);
    }
  }

  private sanitizeUser(user: User) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }
}
