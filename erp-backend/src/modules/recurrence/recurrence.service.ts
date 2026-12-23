import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Customer } from '../customers/entities/customer.entity';
import { ServiceOrderOrigin } from '../service-orders/entities/service-order.entity';
import { ServiceOrdersService } from '../service-orders/service-orders.service';
import { ModuleKey } from '../entitlements/module-keys';
import { EntitlementsService } from '../entitlements/entitlements.service';
import {
  ContractStatus,
  RecurringContract,
} from './entities/recurring-contract.entity';
import { RecurringRun, RunStatus } from './entities/recurring-run.entity';
import {
  CreateContractDto,
  ListContractsDto,
  UpdateContractDto,
} from './dto/recurrence.dto';
import { addDays } from '../finance/finance-schedule';
import { isDue, localDay, LocalDay } from './recurrence-schedule';
import {
  RECURRENCE_NFSE_EMITTER,
  RecurrenceNfseEmitter,
} from './recurrence.types';

const NFSE_OFF = 'NFS-e pendente: módulo NFS-e não contratado';
const NFSE_MISSING = 'NFS-e pendente: módulo não disponível';
const day = (s: string) => s.slice(0, 10);

@Injectable()
export class RecurrenceService {
  private readonly log = new Logger(RecurrenceService.name);

  constructor(
    @InjectRepository(RecurringContract)
    private readonly contracts: Repository<RecurringContract>,
    @InjectRepository(RecurringRun)
    private readonly runs: Repository<RecurringRun>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly orders: ServiceOrdersService,
    private readonly entitlements: EntitlementsService,
    @Optional()
    @Inject(RECURRENCE_NFSE_EMITTER)
    private readonly nfse?: RecurrenceNfseEmitter,
  ) {}

  // ---------- CRUD ----------

  async create(tenantId: string, dto: CreateContractDto, userId: string) {
    await this.assertCustomer(tenantId, dto.customerId);
    await this.assertNfseAllowed(tenantId, dto.autoNfse);
    if (dto.endDate && day(dto.endDate) < day(dto.startDate)) {
      throw new BadRequestException('endDate anterior a startDate');
    }
    const c = await this.contracts.save(
      this.contracts.create({
        tenantId,
        customerId: dto.customerId,
        description: dto.description,
        items: dto.items,
        billingDay: dto.billingDay,
        startDate: day(dto.startDate),
        endDate: dto.endDate ? day(dto.endDate) : null,
        status: ContractStatus.ATIVO,
        autoBill: dto.autoBill ?? true,
        paymentMethod: dto.paymentMethod ?? null,
        dueDays: dto.dueDays ?? 5,
        autoNfse: dto.autoNfse ?? false,
        createdBy: userId,
      }),
    );
    return this.get(tenantId, c.id);
  }

  async update(tenantId: string, id: string, dto: UpdateContractDto) {
    const c = await this.find(tenantId, id);
    if (c.status === ContractStatus.ENCERRADO) {
      throw new BadRequestException('Contrato encerrado não pode ser editado');
    }
    await this.assertNfseAllowed(tenantId, dto.autoNfse);
    const { endDate, ...rest } = dto;
    Object.assign(c, rest);
    if (endDate) c.endDate = day(endDate);
    if (c.endDate && c.endDate < c.startDate) {
      throw new BadRequestException('endDate anterior a startDate');
    }
    // customer relation (if loaded) would override customerId on save
    await this.contracts.update(
      { id },
      {
        description: c.description,
        items: c.items,
        billingDay: c.billingDay,
        endDate: c.endDate,
        autoBill: c.autoBill,
        paymentMethod: c.paymentMethod,
        dueDays: c.dueDays,
        autoNfse: c.autoNfse,
      },
    );
    return this.get(tenantId, id);
  }

  private async assertNfseAllowed(tenantId: string, autoNfse?: boolean) {
    if (
      autoNfse &&
      !(await this.entitlements.isEnabled(tenantId, ModuleKey.NFSE))
    )
      throw new BadRequestException(NFSE_OFF);
  }

  pause(tenantId: string, id: string) {
    return this.setStatus(tenantId, id, ContractStatus.PAUSADO, [
      ContractStatus.ATIVO,
    ]);
  }

  resume(tenantId: string, id: string) {
    return this.setStatus(tenantId, id, ContractStatus.ATIVO, [
      ContractStatus.PAUSADO,
    ]);
  }

  end(tenantId: string, id: string) {
    return this.setStatus(tenantId, id, ContractStatus.ENCERRADO, [
      ContractStatus.ATIVO,
      ContractStatus.PAUSADO,
    ]);
  }

  async list(tenantId: string, q: ListContractsDto) {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 20;
    const qb = this.contracts
      .createQueryBuilder('c')
      .leftJoinAndSelect('c.customer', 'cu')
      .where('c.tenantId = :tenantId', { tenantId });
    if (q.status) qb.andWhere('c.status = :status', { status: q.status });
    if (q.search?.trim()) {
      qb.andWhere('cu.name ILIKE :like', { like: `%${q.search.trim()}%` });
    }
    const [items, total] = await qb
      .orderBy('c.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();
    return { items, total, page, pageSize };
  }

  async get(tenantId: string, id: string) {
    const contract = await this.find(tenantId, id, ['customer']);
    const lastRuns = await this.runs.find({
      where: { contractId: id },
      order: { competence: 'DESC' },
      take: 12,
    });
    return { ...contract, runs: lastRuns };
  }

  // ---------- job ----------

  /** Generates this month's OS for every due contract. Returns the runs processed by this call. */
  async runDue(now = new Date(), tenantId?: string): Promise<RecurringRun[]> {
    const today = localDay(now);
    const qb = this.contracts
      .createQueryBuilder('c')
      .where('c.status = :s', { s: ContractStatus.ATIVO })
      .andWhere('c.billingDay <= :d', { d: today.day })
      .andWhere('c.startDate <= :date', { date: today.date })
      .andWhere('(c.endDate IS NULL OR c.endDate >= :date)', {
        date: today.date,
      })
      .andWhere(
        `NOT EXISTS (SELECT 1 FROM recurring_runs r WHERE r."contractId" = c.id
           AND r.competence = :comp AND r.status <> :failed)`,
        { comp: today.competence, failed: RunStatus.FAILED },
      );
    if (tenantId) qb.andWhere('c.tenantId = :tenantId', { tenantId });
    const due = (await qb.getMany()).filter((c) => isDue(c, today));
    const done: RecurringRun[] = [];
    for (const c of due) {
      const run = await this.processContract(c, today);
      if (run) done.push(run);
    }
    return done;
  }

  /** Active tenants with active contracts, whose effective modules include recorrencia and whose access is full. */
  async runDueForEnabledTenants(now = new Date()) {
    const rows: { tenantId: string }[] = await this.dataSource.query(
      `SELECT DISTINCT c."tenantId" FROM recurring_contracts c JOIN tenants t ON t.id = c."tenantId"
       WHERE c.status = $1 AND t."isActive" = true`,
      [ContractStatus.ATIVO],
    );
    let total = 0;
    for (const { tenantId } of rows) {
      const { access } = await this.entitlements.access(tenantId);
      if (
        access !== 'full' ||
        !(await this.entitlements.isEnabled(tenantId, ModuleKey.RECORRENCIA))
      ) {
        continue;
      }
      total += (await this.runDue(now, tenantId)).length;
    }
    return total;
  }

  // ---------- internals ----------

  private async processContract(
    c: RecurringContract,
    today: LocalDay,
  ): Promise<RecurringRun | null> {
    const competence = today.competence;
    let orderId: string | null = null;
    let status = RunStatus.GENERATED;
    const notes: string[] = [];
    try {
      const { order } = await this.orders.createFromIntegration(
        c.tenantId,
        {
          customerId: c.customerId,
          items: c.items,
          notes: `Recorrência ${competence}: ${c.description}`,
        },
        ServiceOrderOrigin.RECORRENCIA,
        `recorrencia:${c.id}:${competence}`,
      );
      orderId = order.id;
      // resumable: a previously failed run may have stopped half-way
      let st = order.status as string;
      if (st === 'aberta')
        st = (await this.orders.start(c.tenantId, orderId)).status;
      if (st === 'em_andamento')
        st = (await this.orders.conclude(c.tenantId, orderId)).status;
      if (st === 'concluida') {
        if (c.autoBill && c.paymentMethod) {
          await this.orders.bill(
            c.tenantId,
            orderId,
            { paymentMethod: c.paymentMethod },
            c.createdBy as string,
          );
          st = 'faturada';
          const open: unknown[] = await this.dataSource.query(
            `SELECT 1 FROM cash_registers WHERE "tenantId"=$1 AND "userId"=$2 AND status='open' LIMIT 1`,
            [c.tenantId, c.createdBy],
          );
          if (!open.length) notes.push('sem caixa aberto: sem lançamento');
        } else if (
          c.autoBill &&
          (await this.entitlements.isEnabled(c.tenantId, ModuleKey.FINANCEIRO))
        ) {
          // a prazo: one receivable due run date + dueDays (the OS id keeps it one per competence)
          await this.orders.bill(
            c.tenantId,
            orderId,
            { dueDate: addDays(today.date, c.dueDays) },
            c.createdBy as string,
          );
          st = 'faturada';
        } else if (c.autoBill) {
          notes.push('Sem forma de pagamento: OS concluída, não faturada');
        }
      }
      if (st === 'faturada') {
        status = RunStatus.BILLED;
        if (c.autoNfse) {
          if (
            !(await this.entitlements.isEnabled(c.tenantId, ModuleKey.NFSE))
          ) {
            notes.push(NFSE_OFF);
          } else if (this.nfse) {
            await this.nfse.requestEmissionForOrder(
              c.tenantId,
              orderId,
              c.createdBy ?? undefined,
            );
            status = RunStatus.NFSE_REQUESTED;
          } else {
            notes.push(NFSE_MISSING);
          }
        }
      } else if (c.autoNfse) {
        notes.push(
          NFSE_MISSING.replace('módulo não disponível', 'OS não faturada'),
        );
      }
    } catch (err) {
      status = RunStatus.FAILED;
      notes.push(err instanceof Error ? err.message : String(err));
      this.log.error(`contract ${c.id} ${competence}: ${notes.join('; ')}`);
    }
    return this.saveRun(c.id, competence, orderId, status, notes.join('; '));
  }

  /** UNIQUE(contractId, competence) is the exactly-once guard; a lost race returns null. */
  private async saveRun(
    contractId: string,
    competence: string,
    serviceOrderId: string | null,
    status: RunStatus,
    note: string,
  ): Promise<RecurringRun | null> {
    const data = { serviceOrderId, status, note: note || null };
    const prev = await this.runs.findOne({ where: { contractId, competence } });
    if (prev) {
      if (prev.status !== RunStatus.FAILED) return null;
      await this.runs.update({ id: prev.id }, data);
      return { ...prev, ...data };
    }
    try {
      return await this.runs.save(
        this.runs.create({ contractId, competence, ...data }),
      );
    } catch (err) {
      if ((err as { code?: string }).code === '23505') return null;
      throw err;
    }
  }

  private async setStatus(
    tenantId: string,
    id: string,
    to: ContractStatus,
    from: ContractStatus[],
  ) {
    const c = await this.find(tenantId, id);
    if (!from.includes(c.status)) {
      throw new BadRequestException(
        `Não é possível mudar o contrato de "${c.status}" para "${to}"`,
      );
    }
    await this.contracts.update({ id }, { status: to });
    return this.get(tenantId, id);
  }

  private async find(tenantId: string, id: string, relations: string[] = []) {
    const c = await this.contracts.findOne({
      where: { id, tenantId },
      relations,
    });
    if (!c) throw new NotFoundException('Contrato não encontrado');
    return c;
  }

  private async assertCustomer(tenantId: string, id: string) {
    const ok = await this.dataSource
      .getRepository(Customer)
      .exists({ where: { id, tenantId } });
    if (!ok) throw new NotFoundException('Cliente não encontrado');
  }
}
