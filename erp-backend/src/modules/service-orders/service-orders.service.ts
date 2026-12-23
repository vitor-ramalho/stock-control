import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { Customer } from '../customers/entities/customer.entity';
import { Product } from '../products/entities/product.entity';
import { assertQuantity, formatQty, round3 } from '../../common/quantity';
import {
  MovementType,
  StockMovement,
} from '../stock/entities/stock-movement.entity';
import {
  CashRegister,
  CashRegisterStatus,
} from '../cash-register/entities/cash-register.entity';
import {
  EntryType,
  FinancialEntry,
} from '../financial-entry/entities/financial-entry.entity';
import {
  formatOsNumber,
  ServiceOrder,
  ServiceOrderOrigin,
  ServiceOrderStatus,
} from './entities/service-order.entity';
import {
  ServiceOrderItem,
  ServiceOrderItemType,
} from './entities/service-order-item.entity';
import {
  BillServiceOrderDto,
  CreateServiceOrderDto,
  IntegrationOrderInput,
  ListServiceOrdersDto,
  ServiceOrderItemDto,
  UpdateServiceOrderDto,
} from './dto/service-order.dto';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { ModuleKey } from '../entitlements/module-keys';
import { ensureSystemCategory } from '../finance/finance-categories.seed';
import { FinanceService } from '../finance/finance.service';
import { localDay } from '../recurrence/recurrence-schedule';
import { nextStatus } from './service-order-state';
import { computeTotals } from './service-order-totals';
import { SequenceService } from './sequence.service';

const SEQ_KEY = 'service_order';
const STOCK_ORIGIN = 'os';
const digits = (s?: string | null) => (s ?? '').replace(/\D/g, '');

@Injectable()
export class ServiceOrdersService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(ServiceOrder)
    private readonly orders: Repository<ServiceOrder>,
    private readonly sequences: SequenceService,
    private readonly entitlements: EntitlementsService,
    private readonly finance: FinanceService,
  ) {}

  // ---------- queries ----------

  async list(tenantId: string, q: ListServiceOrdersDto) {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 20;
    const qb = this.orders
      .createQueryBuilder('o')
      .leftJoinAndSelect('o.customer', 'c')
      .where('o.tenantId = :tenantId', { tenantId });
    if (q.status) qb.andWhere('o.status = :status', { status: q.status });
    if (q.origin) qb.andWhere('o.origin = :origin', { origin: q.origin });
    if (q.search?.trim()) {
      const term = q.search.trim();
      const num = /^(?:OS-?)?0*(\d{1,9})$/i.exec(term);
      qb.andWhere(`(c.name ILIKE :like${num ? ' OR o.number = :num' : ''})`, {
        like: `%${term}%`,
        num: num ? Number(num[1]) : undefined,
      });
    }
    const [items, total] = await qb
      .orderBy('o.number', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();
    return { items, total, page, pageSize };
  }

  async get(tenantId: string, id: string): Promise<ServiceOrder> {
    const order = await this.orders.findOne({
      where: { id, tenantId },
      relations: ['items', 'customer'],
    });
    if (!order) throw new NotFoundException('Ordem de serviço não encontrada');
    return order;
  }

  // ---------- create / update ----------

  async create(
    tenantId: string,
    dto: CreateServiceOrderDto,
    userId: string | null,
  ): Promise<ServiceOrder> {
    const id = await this.dataSource.transaction(async (m) => {
      await this.assertCustomer(m, tenantId, dto.customerId);
      await this.assertItems(m, tenantId, dto.items);
      return this.insertOrder(m, tenantId, {
        customerId: dto.customerId,
        items: dto.items,
        discount: dto.discount ?? 0,
        notes: dto.notes,
        scheduledAt: dto.scheduledAt,
        professionalName: dto.professionalName,
        origin: ServiceOrderOrigin.MANUAL,
        createdBy: userId,
      });
    });
    return this.get(tenantId, id);
  }

  async update(
    tenantId: string,
    id: string,
    dto: UpdateServiceOrderDto,
  ): Promise<ServiceOrder> {
    await this.dataSource.transaction(async (m) => {
      const order = await this.lock(m, tenantId, id);
      if (order.status !== ServiceOrderStatus.ABERTA) {
        throw new ConflictException(
          'Somente OS com status "aberta" pode ser editada',
        );
      }
      if (dto.customerId) {
        await this.assertCustomer(m, tenantId, dto.customerId);
        order.customerId = dto.customerId;
      }
      if (dto.notes !== undefined) order.notes = dto.notes;
      if (dto.scheduledAt !== undefined)
        order.scheduledAt = new Date(dto.scheduledAt);
      if (dto.professionalName !== undefined)
        order.professionalName = dto.professionalName;
      if (dto.discount !== undefined) order.discount = dto.discount;

      const itemDtos = dto.items;
      if (itemDtos) await this.assertItems(m, tenantId, itemDtos);
      const lines =
        itemDtos ??
        (await m.find(ServiceOrderItem, { where: { orderId: id } }));
      const totals = computeTotals(lines, order.discount);
      this.assertTotal(totals.total);
      order.subtotal = totals.subtotal;
      order.total = totals.total;
      if (itemDtos) {
        await m.delete(ServiceOrderItem, { orderId: id });
        await m.save(
          ServiceOrderItem,
          itemDtos.map((i, idx) => this.toItem(id, i, totals.itemTotals[idx])),
        );
      }
      // customer relation object would override customerId on save
      await m.update(
        ServiceOrder,
        { id },
        {
          customerId: order.customerId,
          notes: order.notes,
          scheduledAt: order.scheduledAt,
          professionalName: order.professionalName,
          discount: order.discount,
          subtotal: order.subtotal,
          total: order.total,
        },
      );
    });
    return this.get(tenantId, id);
  }

  // ---------- transitions ----------

  start(tenantId: string, id: string) {
    return this.transition(tenantId, id, 'start', (_m, o) => {
      o.status = nextStatus(o.status, 'start');
    });
  }

  conclude(tenantId: string, id: string) {
    return this.transition(tenantId, id, 'conclude', async (m, o) => {
      o.status = nextStatus(o.status, 'conclude');
      o.concludedAt = new Date();
      await this.moveStock(m, o, 'out');
    });
  }

  cancel(tenantId: string, id: string) {
    return this.transition(tenantId, id, 'cancel', async (m, o) => {
      const wasConcluded = o.status === ServiceOrderStatus.CONCLUIDA;
      o.status = nextStatus(o.status, 'cancel');
      o.cancelledAt = new Date();
      if (wasConcluded) await this.moveStock(m, o, 'in');
    });
  }

  async bill(
    tenantId: string,
    id: string,
    dto: BillServiceOrderDto,
    userId: string,
  ): Promise<ServiceOrder> {
    const financeOn = await this.entitlements.isEnabled(
      tenantId,
      ModuleKey.FINANCEIRO,
    );
    const today = localDay(new Date()).date;
    if (dto.dueDate && !financeOn) {
      throw new BadRequestException(
        'Faturamento a prazo exige o módulo financeiro',
      );
    }
    if (dto.dueDate && dto.dueDate < today) {
      throw new BadRequestException('O vencimento não pode estar no passado');
    }
    if (!dto.dueDate && !dto.paymentMethod) {
      throw new BadRequestException(
        'Informe a forma de pagamento ou o vencimento',
      );
    }
    // Status flip, title/settle and cash entry commit together.
    return this.transition(tenantId, id, 'bill', async (m, o) => {
      o.status = nextStatus(o.status, 'bill');
      o.paymentMethod = dto.dueDate ? null : (dto.paymentMethod ?? null);
      o.billedAt = new Date();
      // A zero-value OS has nothing to receive: it keeps the legacy path (no title).
      if (financeOn && o.total > 0) {
        const [title] = await this.finance.createTitles(
          tenantId,
          {
            type: 'receber',
            description: formatOsNumber(o.number),
            categoryId: await ensureSystemCategory(m, tenantId, 'Serviços'),
            customerId: o.customerId,
            dueDate: dto.dueDate ?? today,
            amount: o.total,
            origin: 'os',
            originId: o.id,
          },
          userId,
          m,
        );
        if (!dto.dueDate) {
          await this.finance.settle(
            tenantId,
            title.id,
            {
              amount: o.total,
              paymentMethod: dto.paymentMethod!,
              source: 'manual',
              registerCash: true,
            },
            userId,
            m,
          );
        }
        return;
      }
      const register = await m.findOne(CashRegister, {
        where: { tenantId, userId, status: CashRegisterStatus.OPEN },
      });
      if (register && dto.paymentMethod) {
        await m.save(
          FinancialEntry,
          m.create(FinancialEntry, {
            type: EntryType.IN,
            value: o.total,
            description: formatOsNumber(o.number),
            category: 'servicos',
            paymentMethod: dto.paymentMethod,
            tenantId,
            cashRegisterId: register.id,
          }),
        );
      }
    });
  }

  // ---------- integration (inbound agendador / recurrence) ----------

  async createFromIntegration(
    tenantId: string,
    dto: IntegrationOrderInput,
    origin: ServiceOrderOrigin,
    externalRef: string,
  ): Promise<{ order: ServiceOrder; created: boolean }> {
    const existing = await this.findByExternalRef(
      tenantId,
      origin,
      externalRef,
    );
    if (existing) return { order: existing, created: false };
    try {
      const id = await this.dataSource.transaction(async (m) => {
        let customerId = dto.customerId;
        if (customerId) {
          await this.assertCustomer(m, tenantId, customerId);
        } else {
          if (!dto.client) {
            throw new BadRequestException('client ou customerId é obrigatório');
          }
          customerId = (
            await this.matchOrCreateCustomer(m, tenantId, dto.client)
          ).id;
        }
        const items: ServiceOrderItemDto[] = dto.items.map((i) => ({
          type: ServiceOrderItemType.SERVICE,
          description: i.description,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
        }));
        return this.insertOrder(m, tenantId, {
          customerId,
          items,
          discount: dto.discount ?? 0,
          notes: dto.notes,
          scheduledAt: dto.scheduledAt,
          professionalName: dto.professionalName,
          origin,
          externalRef,
          createdBy: null,
        });
      });
      return { order: await this.get(tenantId, id), created: true };
    } catch (err) {
      // Concurrent duplicate hit the partial unique index: the other request won.
      if ((err as { code?: string }).code === '23505') {
        const winner = await this.findByExternalRef(
          tenantId,
          origin,
          externalRef,
        );
        if (winner) return { order: winner, created: false };
      }
      throw err;
    }
  }

  // ---------- internals ----------

  private findByExternalRef(
    tenantId: string,
    origin: ServiceOrderOrigin,
    externalRef: string,
  ) {
    return this.orders.findOne({
      where: { tenantId, origin, externalRef },
      relations: ['items', 'customer'],
    });
  }

  private async matchOrCreateCustomer(
    m: EntityManager,
    tenantId: string,
    client: NonNullable<IntegrationOrderInput['client']>,
  ): Promise<Customer> {
    const find = (col: 'document' | 'phone', value: string) =>
      m
        .createQueryBuilder(Customer, 'c')
        .where('c.tenantId = :tenantId', { tenantId })
        .andWhere(`regexp_replace(c.${col}, '\\D', '', 'g') = :value`, {
          value,
        })
        .orderBy('c.createdAt', 'ASC')
        .getOne();
    const doc = digits(client.document);
    const phone = digits(client.phone);
    const found =
      (doc && (await find('document', doc))) ||
      (phone && (await find('phone', phone)));
    if (found) return found;
    return m.save(
      Customer,
      m.create(Customer, {
        tenantId,
        name: client.name,
        phone: client.phone,
        email: client.email,
        document: client.document,
        isActive: true,
      }),
    );
  }

  private async transition(
    tenantId: string,
    id: string,
    _action: string,
    apply: (m: EntityManager, order: ServiceOrder) => void | Promise<void>,
  ): Promise<ServiceOrder> {
    await this.dataSource.transaction(async (m) => {
      const order = await this.lock(m, tenantId, id);
      await apply(m, order);
      await m.update(
        ServiceOrder,
        { id },
        {
          status: order.status,
          concludedAt: order.concludedAt,
          cancelledAt: order.cancelledAt,
          paymentMethod: order.paymentMethod,
          billedAt: order.billedAt,
        },
      );
    });
    return this.get(tenantId, id);
  }

  /** Row-lock the order (tenant-scoped => cross-tenant is 404) with its items. */
  private async lock(m: EntityManager, tenantId: string, id: string) {
    const order = await m.findOne(ServiceOrder, {
      where: { id, tenantId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!order) throw new NotFoundException('Ordem de serviço não encontrada');
    return order;
  }

  /** Part lines out of / back into stock, as StockMovements with origin "os". */
  private async moveStock(
    m: EntityManager,
    order: ServiceOrder,
    dir: 'in' | 'out',
  ) {
    const parts = await m.find(ServiceOrderItem, {
      where: { orderId: order.id, type: ServiceOrderItemType.PART },
    });
    const byProduct = new Map<string, number>();
    for (const p of parts) {
      byProduct.set(
        p.productId!,
        round3((byProduct.get(p.productId!) ?? 0) + p.quantity),
      );
    }
    const ref = formatOsNumber(order.number);
    const short: string[] = [];
    for (const [productId, qty] of byProduct) {
      const res = await m
        .createQueryBuilder()
        .update(Product)
        .set({
          quantity: () =>
            dir === 'out' ? 'quantity - :qty' : 'quantity + :qty',
        })
        .where('id = :id AND "tenantId" = :tenantId', {
          id: productId,
          tenantId: order.tenantId,
        })
        .andWhere(dir === 'out' ? 'quantity >= :qty' : '1=1')
        .setParameter('qty', qty)
        .execute();
      if (!res.affected) {
        const p = await m.findOne(Product, { where: { id: productId } });
        short.push(
          `${p?.name ?? productId} (solicitado: ${formatQty(qty, p?.unit)}, disponível: ${formatQty(p?.quantity ?? 0, p?.unit)})`,
        );
        continue;
      }
      await m.save(
        StockMovement,
        m.create(StockMovement, {
          tenantId: order.tenantId,
          productId,
          type: dir === 'out' ? MovementType.OUT : MovementType.IN,
          quantity: qty,
          origin: STOCK_ORIGIN,
          reason: dir === 'out' ? ref : `Cancelamento ${ref}`,
        }),
      );
    }
    if (short.length) {
      throw new ConflictException(
        `Estoque insuficiente para: ${short.join('; ')}`,
      );
    }
  }

  private async insertOrder(
    m: EntityManager,
    tenantId: string,
    o: {
      customerId: string;
      items: ServiceOrderItemDto[];
      discount: number;
      notes?: string;
      scheduledAt?: string;
      professionalName?: string;
      origin: ServiceOrderOrigin;
      externalRef?: string;
      createdBy: string | null;
    },
  ): Promise<string> {
    const totals = computeTotals(o.items, o.discount);
    this.assertTotal(totals.total);
    const number = await this.sequences.next(m, tenantId, SEQ_KEY);
    const order = await m.save(
      ServiceOrder,
      m.create(ServiceOrder, {
        tenantId,
        number,
        customerId: o.customerId,
        status: ServiceOrderStatus.ABERTA,
        origin: o.origin,
        externalRef: o.externalRef ?? null,
        notes: o.notes ?? null,
        scheduledAt: o.scheduledAt ? new Date(o.scheduledAt) : null,
        professionalName: o.professionalName ?? null,
        subtotal: totals.subtotal,
        discount: o.discount,
        total: totals.total,
        createdBy: o.createdBy,
      }),
    );
    await m.save(
      ServiceOrderItem,
      o.items.map((i, idx) => this.toItem(order.id, i, totals.itemTotals[idx])),
    );
    return order.id;
  }

  private toItem(orderId: string, i: ServiceOrderItemDto, total: number) {
    return Object.assign(new ServiceOrderItem(), {
      orderId,
      type: i.type,
      productId: i.type === ServiceOrderItemType.PART ? i.productId : null,
      description: i.description,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      total,
    });
  }

  private assertTotal(total: number) {
    if (total < 0) {
      throw new BadRequestException('O desconto não pode exceder o subtotal');
    }
  }

  private async assertCustomer(m: EntityManager, tenantId: string, id: string) {
    const c = await m.findOne(Customer, { where: { id, tenantId } });
    if (!c) throw new NotFoundException('Cliente não encontrado');
  }

  private async assertItems(
    m: EntityManager,
    tenantId: string,
    items: ServiceOrderItemDto[],
  ) {
    const parts = items.filter((i) => i.type === ServiceOrderItemType.PART);
    const ids = [...new Set(parts.map((p) => p.productId!))];
    if (!ids.length) return;
    const found = await m.find(Product, {
      where: { id: In(ids), tenantId },
      select: { id: true, unit: true },
    });
    if (found.length !== ids.length) {
      throw new BadRequestException('Produto não encontrado para este tenant');
    }
    const unitById = new Map(found.map((p) => [p.id, p.unit]));
    for (const p of parts) {
      if (Math.abs(round3(p.quantity) - p.quantity) > 1e-9) {
        throw new BadRequestException(
          `Quantidade aceita no máximo 3 casas decimais: ${p.description}`,
        );
      }
      assertQuantity(unitById.get(p.productId!)!, p.quantity);
    }
  }
}
