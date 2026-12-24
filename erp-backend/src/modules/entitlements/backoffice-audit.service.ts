import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { adminActorContext } from './admin-actor-context';
import { BackofficeAuditLog } from './entities/backoffice-audit-log.entity';

@Injectable()
export class BackofficeAuditService {
  constructor(
    @InjectRepository(BackofficeAuditLog)
    private readonly repo: Repository<BackofficeAuditLog>,
  ) {}

  /** Pass `manager` to write inside the caller's transaction. */
  record(
    actorUserId: string,
    tenantId: string | null,
    action: string,
    payload: Record<string, unknown> = {},
    manager?: EntityManager,
  ) {
    const repo = manager
      ? manager.getRepository(BackofficeAuditLog)
      : this.repo;
    const actorEmail = adminActorContext.getStore() ?? null;
    return repo.save(
      repo.create({ actorUserId, actorEmail, tenantId, action, payload }),
    );
  }

  async list(tenantId: string, page = 1, pageSize = 20) {
    const size = Math.min(Math.max(pageSize, 1), 100);
    const current = Math.max(page, 1);
    const [items, total] = await this.repo.findAndCount({
      where: { tenantId },
      order: { createdAt: 'DESC' },
      skip: (current - 1) * size,
      take: size,
    });
    const actorIds = [...new Set(items.map((i) => i.actorUserId))];
    const users = actorIds.length
      ? await this.repo.manager
          .getRepository(User)
          .find({ where: { id: In(actorIds) }, select: ['id', 'name'] })
      : [];
    const names = new Map(users.map((u) => [u.id, u.name]));
    return {
      items: items.map((i) => ({
        ...i,
        actorName: names.get(i.actorUserId) ?? i.actorEmail ?? null,
      })),
      total,
      page: current,
      pageSize: size,
    };
  }
}
