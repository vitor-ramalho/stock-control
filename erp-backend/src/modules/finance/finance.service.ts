import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager, In, IsNull } from 'typeorm';
import {
  CashRegister,
  CashRegisterStatus,
} from '../cash-register/entities/cash-register.entity';
import { Customer } from '../customers/entities/customer.entity';
import {
  EntryType,
  FinancialEntry,
} from '../financial-entry/entities/financial-entry.entity';
import { PaymentMethod } from '../pos/entities/sale.entity';
import { localDay, LocalDay } from '../recurrence/recurrence-schedule';
import {
  CreateCategoryDto,
  ListCategoriesDto,
  ListTitlesDto,
  UpdateCategoryDto,
  UpdateTitleDto,
} from './dto/finance.dto';
import { FinancialCategory } from './entities/financial-category.entity';
import { FinancialTitle, TitleStatus } from './entities/financial-title.entity';
import {
  FinancialTitlePayment,
  PaymentSource,
} from './entities/financial-title-payment.entity';
import { fitsBalance, titleState } from './finance-settle';
import { isOverdue, splitSchedule } from './finance-schedule';
import { fromCents, toCents } from './money';
import {
  CategoryView,
  CreateTitlesInput,
  PaymentView,
  TitleView,
} from './finance.types';

type Cls = new (body: { code: string; message: string }) => Error;
const fail = (cls: Cls, code: string, message: string): never => {
  throw new cls({ code, message });
};
const conflict = (code: string, message: string) =>
  fail(ConflictException, code, message);
const badRequest = (code: string, message: string) =>
  fail(BadRequestException, code, message);

export interface SettleInput {
  amount: number;
  paidAt?: string;
  paymentMethod: PaymentMethod;
  source?: PaymentSource;
  externalRef?: string | null;
  registerCash?: boolean;
}

export interface SettleResult {
  title: TitleView;
  payment: PaymentView;
  alreadyApplied: boolean;
}

const MAX_CENTS = 9_999_999_999; // decimal(12,2)

@Injectable()
export class FinanceService {
  constructor(@InjectDataSource() readonly dataSource: DataSource) {}

  /** Joins the caller's transaction when `manager` is given, else opens one. */
  protected run<T>(
    manager: EntityManager | undefined,
    fn: (m: EntityManager) => Promise<T>,
  ): Promise<T> {
    return manager ? fn(manager) : this.dataSource.transaction(fn);
  }

  // ---------- categories ----------

  async listCategories(
    tenantId: string,
    q: ListCategoriesDto,
  ): Promise<CategoryView[]> {
    const qb = this.dataSource
      .getRepository(FinancialCategory)
      .createQueryBuilder('c')
      .addSelect(
        `EXISTS (SELECT 1 FROM financial_titles t WHERE t."categoryId" = c.id)`,
        'inUse',
      )
      .where('c.tenantId = :tenantId', { tenantId });
    if (q.kind) qb.andWhere('c.kind = :kind', { kind: q.kind });
    if (!q.includeInactive) qb.andWhere('c.active = true');
    const { entities, raw } = await qb
      .orderBy('c.kind', 'DESC') // receita before despesa
      .addOrderBy('c.name', 'ASC')
      .getRawAndEntities<{ inUse: boolean }>();
    return entities.map((c, i) => this.categoryView(c, raw[i].inUse));
  }

  async createCategory(
    tenantId: string,
    dto: CreateCategoryDto,
  ): Promise<CategoryView> {
    const name = dto.name.trim();
    if (!name) badRequest('CATEGORY_NAME_REQUIRED', 'Informe o nome');
    await this.assertNameFree(
      this.dataSource.manager,
      tenantId,
      dto.kind,
      name,
    );
    try {
      const c = await this.dataSource.manager.save(
        FinancialCategory,
        this.dataSource.manager.create(FinancialCategory, {
          tenantId,
          name,
          kind: dto.kind,
        }),
      );
      return this.categoryView(c, false);
    } catch (err) {
      if ((err as { code?: string }).code === '23505') this.duplicate();
      throw err;
    }
  }

  async updateCategory(
    tenantId: string,
    id: string,
    dto: UpdateCategoryDto,
  ): Promise<CategoryView> {
    const m = this.dataSource.manager;
    const c = await this.findCategory(m, tenantId, id);
    const name = dto.name?.trim();
    if (c.isSystem && ((name && name !== c.name) || dto.active === false)) {
      conflict(
        'CATEGORY_SYSTEM',
        'Categorias do sistema não podem ser renomeadas ou desativadas',
      );
    }
    if (name && name.toLowerCase() !== c.name.toLowerCase()) {
      await this.assertNameFree(m, tenantId, c.kind, name);
    }
    if (name) c.name = name;
    if (dto.active !== undefined) c.active = dto.active;
    try {
      await m.save(c);
    } catch (err) {
      if ((err as { code?: string }).code === '23505') this.duplicate();
      throw err;
    }
    return this.categoryView(c, await this.categoryInUse(m, c.id));
  }

  async deleteCategory(
    tenantId: string,
    id: string,
  ): Promise<{ deleted: true } | { deactivated: true }> {
    const m = this.dataSource.manager;
    const c = await this.findCategory(m, tenantId, id);
    if (c.isSystem) {
      conflict(
        'CATEGORY_SYSTEM',
        'Categorias do sistema não podem ser removidas',
      );
    }
    if (await this.categoryInUse(m, id)) {
      await m.update(FinancialCategory, { id }, { active: false });
      return { deactivated: true };
    }
    await m.delete(FinancialCategory, { id });
    return { deleted: true };
  }

  // ---------- titles ----------

  /** Pure schedule preview (the frontend never re-implements the split). */
  previewTitles(
    input: Pick<CreateTitlesInput, 'amount' | 'dueDate' | 'schedule'>,
  ) {
    return splitSchedule(
      this.cents(input.amount),
      input.dueDate,
      input.schedule,
    ).map((i) => ({
      dueDate: i.dueDate,
      amount: fromCents(i.amountCents),
      installmentNumber: i.installmentNumber,
      installmentCount: i.installmentCount,
    }));
  }

  async createTitles(
    tenantId: string,
    dto: CreateTitlesInput,
    actorUserId: string | null,
    manager?: EntityManager,
  ): Promise<TitleView[]> {
    const parts = splitSchedule(
      this.cents(dto.amount),
      dto.dueDate,
      dto.schedule,
    );
    const groupId = dto.schedule ? randomUUID() : null;
    const ids = await this.run(manager, async (m) => {
      await this.assertCategoryFor(m, tenantId, dto.categoryId, dto.type);
      if (dto.customerId)
        await this.assertCustomer(m, tenantId, dto.customerId);
      const rows = await m.save(
        FinancialTitle,
        parts.map((p) =>
          m.create(FinancialTitle, {
            tenantId,
            type: dto.type,
            description: dto.description.trim(),
            categoryId: dto.categoryId,
            customerId: dto.customerId ?? null,
            counterpartyName: dto.counterpartyName?.trim() || null,
            dueDate: p.dueDate,
            amount: fromCents(p.amountCents).toFixed(2),
            paidAmount: '0.00',
            status: 'aberto',
            origin: dto.origin ?? 'manual',
            originId: dto.originId ?? null,
            notes: dto.notes ?? null,
            groupId,
            installmentNumber: p.installmentNumber,
            installmentCount: p.installmentCount,
            createdBy: actorUserId,
          }),
        ),
      );
      return rows.map((r) => r.id);
    });
    return this.presentByIds(tenantId, ids, manager);
  }

  async getTitle(
    tenantId: string,
    id: string,
    manager?: EntityManager,
  ): Promise<TitleView & { payments: PaymentView[] }> {
    const m = manager ?? this.dataSource.manager;
    const [title] = await this.presentByIds(tenantId, [id], m);
    if (!title) throw new NotFoundException('Título não encontrado');
    const payments = await m.find(FinancialTitlePayment, {
      where: { tenantId, titleId: id },
      order: { createdAt: 'ASC' },
    });
    return { ...title, payments: payments.map((p) => this.paymentView(p)) };
  }

  /** Batched read by ids (cobrança lists), same shape as getTitle without payments. */
  getTitles(
    tenantId: string,
    ids: string[],
    manager?: EntityManager,
  ): Promise<TitleView[]> {
    return ids.length
      ? this.presentByIds(tenantId, ids, manager)
      : Promise.resolve([]);
  }

  async listTitles(tenantId: string, q: ListTitlesDto) {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 20;
    const today = localDay(new Date());
    const qb = this.dataSource
      .getRepository(FinancialTitle)
      .createQueryBuilder('t')
      .leftJoin(Customer, 'cu', 'cu.id = t.customerId')
      .where('t.tenantId = :tenantId AND t.type = :type', {
        tenantId,
        type: q.type,
      });
    if (q.status?.length) {
      const stored = q.status.filter((s) => s !== 'vencido');
      const parts: string[] = [];
      if (stored.length) parts.push('t.status IN (:...stored)');
      if (q.status.includes('vencido')) {
        parts.push(`(t.status IN ('aberto','parcial') AND t.dueDate < :today)`);
      }
      qb.andWhere(`(${parts.join(' OR ')})`, { stored, today: today.date });
    }
    if (q.dueFrom) qb.andWhere('t.dueDate >= :dueFrom', { dueFrom: q.dueFrom });
    if (q.dueTo) qb.andWhere('t.dueDate <= :dueTo', { dueTo: q.dueTo });
    if (q.categoryId) {
      qb.andWhere('t.categoryId = :categoryId', { categoryId: q.categoryId });
    }
    if (q.search?.trim()) {
      qb.andWhere(
        `(t.description ILIKE :like OR t.counterpartyName ILIKE :like OR cu.name ILIKE :like)`,
        { like: `%${q.search.trim()}%` },
      );
    }
    const total = await qb.getCount();
    const rows = await qb
      .orderBy('t.dueDate', 'ASC')
      .addOrderBy('t.createdAt', 'ASC')
      .addOrderBy('t.installmentNumber', 'ASC')
      .offset((page - 1) * pageSize)
      .limit(pageSize)
      .getMany();
    return {
      items: await this.present(tenantId, rows, this.dataSource.manager, today),
      total,
      page,
      pageSize,
    };
  }

  /** Receivables for cobrança: type receber only, dueDate ASC, capped at 500. */
  async listReceivables(
    tenantId: string,
    f: {
      status?: TitleStatus[];
      dueFrom?: string;
      dueTo?: string;
      overdue?: boolean;
    } = {},
  ): Promise<TitleView[]> {
    const today = localDay(new Date());
    const qb = this.dataSource
      .getRepository(FinancialTitle)
      .createQueryBuilder('t')
      .where('t.tenantId = :tenantId AND t.type = :type', {
        tenantId,
        type: 'receber',
      });
    if (f.status?.length) qb.andWhere('t.status IN (:...st)', { st: f.status });
    if (f.dueFrom) qb.andWhere('t.dueDate >= :dueFrom', { dueFrom: f.dueFrom });
    if (f.dueTo) qb.andWhere('t.dueDate <= :dueTo', { dueTo: f.dueTo });
    if (f.overdue) {
      qb.andWhere(`t.status IN ('aberto','parcial') AND t.dueDate < :today`, {
        today: today.date,
      });
    }
    const rows = await qb
      .orderBy('t.dueDate', 'ASC')
      .addOrderBy('t.createdAt', 'ASC')
      .limit(500)
      .getMany();
    return this.present(tenantId, rows, this.dataSource.manager, today);
  }

  async updateTitle(
    tenantId: string,
    id: string,
    dto: UpdateTitleDto,
  ): Promise<TitleView> {
    await this.dataSource.transaction(async (m) => {
      const t = await this.lockTitle(m, tenantId, id);
      if (t.status === 'cancelado') {
        conflict('TITLE_NOT_OPEN', 'Título cancelado não pode ser editado');
      }
      const changesLocked =
        (dto.amount !== undefined &&
          toCents(dto.amount) !== toCents(t.amount)) ||
        (dto.dueDate !== undefined && dto.dueDate !== t.dueDate) ||
        (dto.customerId !== undefined && dto.customerId !== t.customerId) ||
        (dto.counterpartyName !== undefined &&
          (dto.counterpartyName?.trim() || null) !== t.counterpartyName);
      if (changesLocked && toCents(t.paidAmount) > 0) {
        conflict(
          'TITLE_LOCKED_FIELDS',
          'Após um pagamento só é possível editar descrição, categoria e observações',
        );
      }
      if (dto.categoryId && dto.categoryId !== t.categoryId) {
        await this.assertCategoryFor(m, tenantId, dto.categoryId, t.type);
        t.categoryId = dto.categoryId;
      }
      if (dto.customerId)
        await this.assertCustomer(m, tenantId, dto.customerId);
      if (dto.description !== undefined) t.description = dto.description.trim();
      if (dto.notes !== undefined) t.notes = dto.notes;
      if (dto.customerId !== undefined) t.customerId = dto.customerId;
      if (dto.counterpartyName !== undefined) {
        t.counterpartyName = dto.counterpartyName?.trim() || null;
      }
      if (dto.dueDate !== undefined) t.dueDate = dto.dueDate;
      if (dto.amount !== undefined) {
        t.amount = fromCents(this.cents(dto.amount)).toFixed(2);
      }
      await m.save(FinancialTitle, t);
    });
    return (await this.presentByIds(tenantId, [id]))[0];
  }

  async cancelTitle(tenantId: string, id: string): Promise<TitleView> {
    await this.dataSource.transaction(async (m) => {
      const t = await this.lockTitle(m, tenantId, id);
      if (t.status === 'cancelado') {
        conflict('TITLE_NOT_OPEN', 'Título já está cancelado');
      }
      if (toCents(t.paidAmount) > 0) {
        conflict(
          'TITLE_HAS_PAYMENTS',
          'Título com pagamentos: estorne os pagamentos antes de cancelar',
        );
      }
      await m.update(FinancialTitle, { id }, { status: 'cancelado' });
    });
    return (await this.presentByIds(tenantId, [id]))[0];
  }

  // ---------- settle / estorno ----------

  /**
   * One transaction (the caller's when `manager` is given): lock title -> idempotency on
   * (tenantId, externalRef) -> balance check -> payment (+ cash entry) -> recompute.
   */
  async settle(
    tenantId: string,
    titleId: string,
    dto: SettleInput,
    actorUserId: string | null,
    manager?: EntityManager,
  ): Promise<SettleResult> {
    try {
      return await this.run(manager, (m) =>
        this.settleIn(m, tenantId, titleId, dto, actorUserId),
      );
    } catch (err) {
      // Concurrent same-ref settle on ANOTHER title raced past the check: re-read the winner.
      // (Only reachable when we own the transaction; inside a caller's tx the error propagates.)
      if (
        !manager &&
        dto.externalRef &&
        (err as { code?: string }).code === '23505'
      ) {
        const hit = await this.findByRef(
          this.dataSource.manager,
          tenantId,
          dto.externalRef,
        );
        if (hit) return this.applied(this.dataSource.manager, tenantId, hit);
      }
      throw err;
    }
  }

  async reversePayment(
    tenantId: string,
    titleId: string,
    paymentId: string,
    actorUserId: string | null,
    manager?: EntityManager,
  ): Promise<TitleView> {
    await this.run(manager, async (m) => {
      const title = await this.lockTitle(m, tenantId, titleId);
      const p = await m.findOne(FinancialTitlePayment, {
        where: { id: paymentId, tenantId, titleId },
      });
      if (!p) throw new NotFoundException('Pagamento não encontrado');
      if (p.reversedAt) {
        conflict('PAYMENT_ALREADY_REVERSED', 'Pagamento já foi estornado');
      }
      if (p.cashEntryId) {
        const entry = await m.findOne(FinancialEntry, {
          where: { id: p.cashEntryId, tenantId },
          relations: ['cashRegister'],
        });
        if (entry) {
          if (entry.cashRegister.status !== CashRegisterStatus.OPEN) {
            conflict(
              'CASH_REGISTER_CLOSED',
              'O caixa deste pagamento já foi fechado; não é possível estornar',
            );
          }
          await m.delete(FinancialEntry, { id: entry.id });
        }
      }
      await m.update(
        FinancialTitlePayment,
        { id: p.id },
        { reversedAt: new Date(), reversedBy: actorUserId, cashEntryId: null },
      );
      await this.recompute(m, title);
    });
    return (await this.presentByIds(tenantId, [titleId], manager))[0];
  }

  private async settleIn(
    m: EntityManager,
    tenantId: string,
    titleId: string,
    dto: SettleInput,
    actorUserId: string | null,
  ): Promise<SettleResult> {
    const title = await this.lockTitle(m, tenantId, titleId);
    if (dto.externalRef) {
      const prior = await this.findByRef(m, tenantId, dto.externalRef);
      if (prior) {
        if (prior.titleId !== titleId) {
          conflict(
            'EXTERNAL_REF_REUSED',
            'Esta referência externa já foi usada em outro título',
          );
        }
        return this.applied(m, tenantId, prior);
      }
    }
    if (title.status === 'pago' || title.status === 'cancelado') {
      conflict('TITLE_NOT_OPEN', 'Título não está aberto para baixa');
    }
    const cents = this.cents(dto.amount);
    const amountCents = toCents(title.amount);
    const paidCents = toCents(title.paidAmount);
    if (!fitsBalance(cents, amountCents, paidCents)) {
      throw new UnprocessableEntityException({
        code: 'AMOUNT_EXCEEDS_BALANCE',
        balance: fromCents(amountCents - paidCents),
        message: 'O valor excede o saldo em aberto do título',
      });
    }
    const today = localDay(new Date()).date;
    const paidAt = dto.paidAt ?? today;
    if (paidAt > today) {
      badRequest(
        'PAID_AT_IN_FUTURE',
        'A data do pagamento não pode ser futura',
      );
    }
    // Cash records by default; any other method only on an explicit registerCash (e.g. OS billed à vista).
    const toRegister =
      dto.paymentMethod === PaymentMethod.CASH
        ? dto.registerCash !== false
        : dto.registerCash === true;
    const cashEntryId =
      toRegister && actorUserId
        ? await this.cashEntry(
            m,
            tenantId,
            actorUserId,
            title,
            cents,
            dto.paymentMethod,
          )
        : null;
    const payment = await m.save(
      FinancialTitlePayment,
      m.create(FinancialTitlePayment, {
        tenantId,
        titleId,
        amount: fromCents(cents).toFixed(2),
        paidAt,
        paymentMethod: dto.paymentMethod,
        source: dto.source ?? 'manual',
        externalRef: dto.externalRef ?? null,
        cashEntryId,
        createdBy: actorUserId,
      }),
    );
    await this.recompute(m, title);
    return {
      title: (await this.presentByIds(tenantId, [titleId], m))[0],
      payment: this.paymentView(payment),
      alreadyApplied: false,
    };
  }

  /** Cash entry only when the actor has an open register; none otherwise (settle still succeeds). */
  private async cashEntry(
    m: EntityManager,
    tenantId: string,
    userId: string,
    title: FinancialTitle,
    cents: number,
    method: PaymentMethod,
  ): Promise<string | null> {
    const register = await m.findOne(CashRegister, {
      where: { tenantId, userId, status: CashRegisterStatus.OPEN },
    });
    if (!register) return null;
    const category = await m.findOne(FinancialCategory, {
      where: { id: title.categoryId },
    });
    const entry = await m.save(
      FinancialEntry,
      m.create(FinancialEntry, {
        tenantId,
        cashRegisterId: register.id,
        type: title.type === 'receber' ? EntryType.IN : EntryType.OUT,
        value: fromCents(cents),
        description: title.description,
        category: category?.name,
        paymentMethod: method,
        titleId: title.id,
      }),
    );
    return entry.id;
  }

  /** paidAmount / status / paidAt from the non-reversed payments. */
  private async recompute(m: EntityManager, title: FinancialTitle) {
    const active = await m.find(FinancialTitlePayment, {
      where: {
        tenantId: title.tenantId,
        titleId: title.id,
        reversedAt: IsNull(),
      },
    });
    const s = titleState(
      toCents(title.amount),
      active.map((p) => ({ amountCents: toCents(p.amount), paidAt: p.paidAt })),
    );
    await m.update(
      FinancialTitle,
      { id: title.id },
      {
        paidAmount: fromCents(s.paidCents).toFixed(2),
        status: s.status,
        paidAt: s.paidAt,
      },
    );
  }

  private findByRef(m: EntityManager, tenantId: string, externalRef: string) {
    return m.findOne(FinancialTitlePayment, {
      where: { tenantId, externalRef },
    });
  }

  private async applied(
    m: EntityManager,
    tenantId: string,
    p: FinancialTitlePayment,
  ): Promise<SettleResult> {
    return {
      title: (await this.presentByIds(tenantId, [p.titleId], m))[0],
      payment: this.paymentView(p),
      alreadyApplied: true,
    };
  }

  // ---------- internals ----------

  async lockTitle(m: EntityManager, tenantId: string, id: string) {
    const t = await m.findOne(FinancialTitle, {
      where: { id, tenantId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!t) throw new NotFoundException('Título não encontrado');
    return t;
  }

  /** Validates the amount in cents (callers other than the HTTP DTO reach this too). */
  private cents(amount: number): number {
    const c = toCents(amount);
    if (!Number.isFinite(c) || c < 1 || c > MAX_CENTS) {
      badRequest('INVALID_AMOUNT', 'Valor inválido');
    }
    return c;
  }

  private duplicate(): never {
    return conflict(
      'CATEGORY_DUPLICATE',
      'Já existe uma categoria com este nome',
    );
  }

  private async assertNameFree(
    m: EntityManager,
    tenantId: string,
    kind: string,
    name: string,
  ) {
    const [hit] = await m.query<unknown[]>(
      `SELECT 1 FROM financial_categories WHERE "tenantId" = $1 AND kind = $2 AND lower(name) = lower($3)`,
      [tenantId, kind, name],
    );
    if (hit) this.duplicate();
  }

  private async findCategory(m: EntityManager, tenantId: string, id: string) {
    const c = await m.findOne(FinancialCategory, { where: { id, tenantId } });
    if (!c) throw new NotFoundException('Categoria não encontrada');
    return c;
  }

  private async categoryInUse(m: EntityManager, id: string) {
    return m.exists(FinancialTitle, { where: { categoryId: id } });
  }

  private async assertCategoryFor(
    m: EntityManager,
    tenantId: string,
    categoryId: string,
    type: 'pagar' | 'receber',
  ) {
    const c = await this.findCategory(m, tenantId, categoryId);
    if (c.kind !== (type === 'receber' ? 'receita' : 'despesa')) {
      badRequest(
        'CATEGORY_KIND_MISMATCH',
        type === 'receber'
          ? 'Contas a receber exigem uma categoria de receita'
          : 'Contas a pagar exigem uma categoria de despesa',
      );
    }
    if (!c.active) badRequest('CATEGORY_INACTIVE', 'Categoria inativa');
  }

  private async assertCustomer(m: EntityManager, tenantId: string, id: string) {
    if (!(await m.exists(Customer, { where: { id, tenantId } }))) {
      throw new NotFoundException('Cliente não encontrado');
    }
  }

  protected async presentByIds(
    tenantId: string,
    ids: string[],
    manager?: EntityManager,
  ): Promise<TitleView[]> {
    const m = manager ?? this.dataSource.manager;
    const rows = await m.find(FinancialTitle, {
      where: { tenantId, id: In(ids) },
      order: { dueDate: 'ASC', installmentNumber: 'ASC' },
    });
    return this.present(tenantId, rows, m, localDay(new Date()));
  }

  /** Two batched lookups (categories, customers) instead of per-row queries. */
  protected async present(
    tenantId: string,
    rows: FinancialTitle[],
    m: EntityManager,
    today: LocalDay,
  ): Promise<TitleView[]> {
    if (!rows.length) return [];
    const catIds = [...new Set(rows.map((r) => r.categoryId))];
    const custIds = [
      ...new Set(rows.map((r) => r.customerId).filter((x): x is string => !!x)),
    ];
    const [cats, custs] = await Promise.all([
      m.find(FinancialCategory, { where: { tenantId, id: In(catIds) } }),
      custIds.length
        ? m.find(Customer, {
            where: { tenantId, id: In(custIds) },
            select: ['id', 'name'],
          })
        : Promise.resolve([] as Customer[]),
    ]);
    const catName = new Map(cats.map((c) => [c.id, c.name]));
    const custName = new Map(custs.map((c) => [c.id, c.name]));
    return rows.map((r) => ({
      id: r.id,
      type: r.type,
      description: r.description,
      categoryId: r.categoryId,
      categoryName: catName.get(r.categoryId) ?? '',
      customerId: r.customerId,
      customerName: r.customerId ? (custName.get(r.customerId) ?? null) : null,
      counterpartyName: r.counterpartyName,
      dueDate: r.dueDate,
      amount: fromCents(toCents(r.amount)),
      paidAmount: fromCents(toCents(r.paidAmount)),
      balance: fromCents(toCents(r.amount) - toCents(r.paidAmount)),
      status: r.status,
      overdue: isOverdue(r, today),
      paidAt: r.paidAt,
      origin: r.origin,
      originId: r.originId,
      notes: r.notes,
      groupId: r.groupId,
      installmentNumber: r.installmentNumber,
      installmentCount: r.installmentCount,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));
  }

  protected paymentView(p: FinancialTitlePayment): PaymentView {
    return {
      id: p.id,
      titleId: p.titleId,
      amount: fromCents(toCents(p.amount)),
      paidAt: p.paidAt,
      paymentMethod: p.paymentMethod,
      source: p.source,
      externalRef: p.externalRef,
      cashEntryId: p.cashEntryId,
      reversedAt: p.reversedAt,
      createdBy: p.createdBy,
      createdAt: p.createdAt,
    };
  }

  private categoryView(c: FinancialCategory, inUse: boolean): CategoryView {
    return {
      id: c.id,
      name: c.name,
      kind: c.kind,
      active: c.active,
      isSystem: c.isSystem,
      inUse,
    };
  }
}
