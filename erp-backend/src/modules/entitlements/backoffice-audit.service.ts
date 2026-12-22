import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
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
    return repo.save(repo.create({ actorUserId, tenantId, action, payload }));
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
    return { items, total, page: current, pageSize: size };
  }
}
