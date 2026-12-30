import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Repository,
  Between,
  MoreThanOrEqual,
  LessThanOrEqual,
  DataSource,
  FindOptionsSelect,
  FindOptionsWhere,
} from 'typeorm';
import {
  Sale,
  SaleStatus,
  PaymentMethod,
  saleRef,
} from './entities/sale.entity';
import { SaleItem } from './entities/sale-item.entity';
import { Product } from '../products/entities/product.entity';
import {
  CashRegister,
  CashRegisterStatus,
} from '../cash-register/entities/cash-register.entity';
import { CreateSaleDto } from './dto/create-sale.dto';
import { AddSaleItemDto } from './dto/add-sale-item.dto';
import { CloseSaleDto } from './dto/close-sale.dto';
import { CheckoutDto } from './dto/checkout.dto';
import { Tenant } from '../tenant/entities/tenant.entity';
import { ScaleLabelConfigDto } from './dto/scale-label-config.dto';
import {
  parseScaleLabel,
  resolveScaleLabel,
  ScaleLabelConfig,
} from '../products/scale-label';
import {
  assertQuantity,
  formatQty,
  itemCount,
  ProductUnit,
  lineSubtotal,
  round2,
} from '../../common/quantity';
import { StockService } from '../stock/stock.service';
import { FinancialEntryService } from '../financial-entry/financial-entry.service';
import {
  StockMovement,
  MovementType,
} from '../stock/entities/stock-movement.entity';
import {
  FinancialEntry,
  EntryType,
} from '../financial-entry/entities/financial-entry.entity';
import { Customer } from '../customers/entities/customer.entity';
import { Establishment } from '../fiscal-config/entities/establishment.entity';
import {
  FiscalDocumentModel,
  FiscalEnvironment,
} from '../fiscal-config/enums/fiscal.enums';
import { FiscalDocumentsService } from '../fiscal-documents/fiscal-documents.service';
import { LoyaltyHooksService } from '../loyalty/loyalty-hooks.service';

/** Sale responses carry only the customer's id and name (no document/contact data). */
const CUSTOMER_SUMMARY: FindOptionsSelect<Sale> = {
  customer: { id: true, name: true },
};

@Injectable()
export class PosService {
  private readonly logger = new Logger(PosService.name);

  constructor(
    @InjectRepository(Sale)
    private saleRepository: Repository<Sale>,
    @InjectRepository(SaleItem)
    private saleItemRepository: Repository<SaleItem>,
    @InjectRepository(Product)
    private productRepository: Repository<Product>,
    @InjectRepository(CashRegister)
    private cashRegisterRepository: Repository<CashRegister>,
    @InjectRepository(Establishment)
    private establishmentRepository: Repository<Establishment>,
    @InjectRepository(Tenant)
    private tenantRepository: Repository<Tenant>,
    private stockService: StockService,
    private financialEntryService: FinancialEntryService,
    private readonly fiscalDocumentsService: FiscalDocumentsService,
    private dataSource: DataSource,
    private readonly loyalty: LoyaltyHooksService,
  ) {}

  /**
   * Create a new sale
   * Validates that cash register exists and is open
   */
  async createSale(
    createSaleDto: CreateSaleDto,
    tenantId: string,
  ): Promise<Sale> {
    const { cashRegisterId } = createSaleDto;

    // Validate cash register exists, belongs to tenant, and is open
    const cashRegister = await this.cashRegisterRepository.findOne({
      where: {
        id: cashRegisterId,
        tenantId,
        status: CashRegisterStatus.OPEN,
      },
    });

    if (!cashRegister) {
      throw new BadRequestException(
        'Caixa não encontrado ou fechado. Abra o caixa primeiro.',
      );
    }

    const sale = this.saleRepository.create({
      tenantId,
      cashRegisterId,
      userId: cashRegister.userId,
      total: 0,
      status: SaleStatus.PENDING,
    });

    return this.saleRepository.save(sale);
  }

  /**
   * Add item to sale
   * Automatically deducts stock
   * Recalculates sale total
   */
  async addItem(
    saleId: string,
    addSaleItemDto: AddSaleItemDto,
    tenantId: string,
  ): Promise<SaleItem> {
    const { productId, quantity } = addSaleItemDto;

    // Find sale and verify it belongs to tenant and is still pending
    const sale = await this.saleRepository.findOne({
      where: { id: saleId, tenantId, status: SaleStatus.PENDING },
    });

    if (!sale) {
      throw new NotFoundException('Venda não encontrada ou já concluída');
    }

    // Find product and verify it belongs to tenant
    const product = await this.productRepository.findOne({
      where: { id: productId, tenantId },
    });

    if (!product) {
      throw new NotFoundException('Produto não encontrado');
    }

    // Check if product is active
    if (!product.isActive) {
      throw new BadRequestException(`O produto "${product.name}" está inativo`);
    }

    // Validate sufficient stock
    assertQuantity(product.unit, quantity);
    // Non-UN (weighed) products may go negative; only UN is blocked.
    if (product.unit === ProductUnit.UN && product.quantity < quantity) {
      throw new BadRequestException(
        `Estoque insuficiente para "${product.name}". Disponível: ${formatQty(product.quantity, product.unit)}, solicitado: ${formatQty(quantity, product.unit)}`,
      );
    }

    // Calculate subtotal
    const unitPrice = Number(product.price);
    const subtotal = lineSubtotal(quantity, unitPrice);

    // Create sale item
    const saleItem = this.saleItemRepository.create({
      tenantId,
      saleId,
      productId,
      quantity,
      unit: product.unit,
      unitPrice,
      subtotal,
    });

    const savedItem = await this.saleItemRepository.save(saleItem);

    // Deduct stock automatically using StockService
    await this.stockService.automaticOutput(
      productId,
      quantity,
      tenantId,
      'pos',
    );

    // Recalculate sale total
    await this.recalculateSaleTotal(saleId, tenantId);

    // Return item with product relation
    const itemWithProduct = await this.saleItemRepository.findOne({
      where: { id: savedItem.id, tenantId },
      relations: ['product'],
    });

    if (!itemWithProduct) {
      throw new NotFoundException('Item da venda não encontrado');
    }

    return itemWithProduct;
  }

  /**
   * Close sale and create financial entry
   * Sets payment method and changes status to CLOSED
   */
  async closeSale(
    saleId: string,
    closeSaleDto: CloseSaleDto,
    tenantId: string,
  ): Promise<Sale> {
    const { paymentMethod } = closeSaleDto;

    // Find sale with items
    const sale = await this.saleRepository.findOne({
      where: { id: saleId, tenantId, status: SaleStatus.PENDING },
      relations: ['items'],
    });

    if (!sale) {
      throw new NotFoundException('Venda não encontrada ou já concluída');
    }

    // Validate sale has items
    if (!sale.items || sale.items.length === 0) {
      throw new BadRequestException(
        'Não é possível concluir uma venda sem itens',
      );
    }

    // Update sale status and payment method
    sale.status = SaleStatus.CLOSED;
    sale.paymentMethod = paymentMethod;

    const closedSale = await this.saleRepository.save(sale);

    // Create financial entry automatically with payment method
    await this.financialEntryService.autoEntryForSale(
      saleId,
      Number(sale.total),
      sale.cashRegisterId,
      tenantId,
      `Venda #${saleRef(saleId)}`,
      paymentMethod,
    );

    await this.triggerAutoFiscalEmission(closedSale.id, tenantId, sale.userId);
    await this.loyalty.onSaleClosed(
      tenantId,
      closedSale.id,
      Number(sale.total),
      sale.customerId,
    );

    return closedSale;
  }

  /**
   * Get sale by ID with all items and products
   */
  async findOne(saleId: string, tenantId: string): Promise<Sale> {
    const sale = await this.saleRepository.findOne({
      where: { id: saleId, tenantId },
      relations: ['items', 'items.product', 'cashRegister', 'customer'],
      select: CUSTOMER_SUMMARY,
    });

    if (!sale) {
      throw new NotFoundException('Venda não encontrada');
    }

    return sale;
  }

  /**
   * Get all sales for tenant (with pagination)
   */
  async findAll(
    tenantId: string,
    limit = 100,
    offset = 0,
    startDate?: string,
    endDate?: string,
  ): Promise<{
    data: Sale[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    // Build where clause with date filters if provided
    const whereClause: FindOptionsWhere<Sale> = { tenantId };

    if (startDate && endDate) {
      const start = new Date(startDate);
      start.setHours(0, 0, 0, 0);
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);

      whereClause.createdAt = Between(start, end);
    } else if (startDate) {
      const start = new Date(startDate);
      start.setHours(0, 0, 0, 0);
      whereClause.createdAt = MoreThanOrEqual(start);
    } else if (endDate) {
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      whereClause.createdAt = LessThanOrEqual(end);
    }

    const [data, total] = await this.saleRepository.findAndCount({
      where: whereClause,
      relations: ['items', 'cashRegister', 'customer'],
      select: CUSTOMER_SUMMARY,
      order: { createdAt: 'DESC' },
      take: limit,
      skip: offset,
    });

    const page = Math.floor(offset / limit) + 1;
    const totalPages = Math.ceil(total / limit);

    return {
      data,
      total,
      page,
      limit,
      totalPages,
    };
  }

  /**
   * Simplified checkout - Creates sale with items and closes it in one operation
   * Requires an open cash register for the current user
   */
  async checkout(
    checkoutDto: CheckoutDto,
    userId: string,
    tenantId: string,
  ): Promise<{
    saleId: string;
    receiptNumber: string;
    total: number;
    subtotal: number;
    discount: number;
    tax: number;
    change?: number;
    createdAt: string;
    paymentMethod: string;
    customerName?: string;
    customerId?: string;
  }> {
    const {
      items,
      paymentMethod,
      customerName,
      customerId,
      amountReceived,
      discount = 0,
      tax = 0,
      total: requestedTotal,
    } = checkoutDto;

    const result = await this.dataSource.transaction(async (manager) => {
      const cashRegister = await manager.findOne(CashRegister, {
        where: {
          userId,
          tenantId,
          status: CashRegisterStatus.OPEN,
        },
      });

      if (!cashRegister) {
        throw new BadRequestException(
          'Nenhum caixa aberto. Abra o caixa primeiro.',
        );
      }

      let customer: Customer | null = null;
      if (customerId) {
        customer = await manager.findOne(Customer, {
          where: { id: customerId, tenantId, isActive: true },
        });

        if (!customer) {
          throw new NotFoundException('Cliente não encontrado');
        }
      }

      const sale = manager.create(Sale, {
        tenantId,
        cashRegisterId: cashRegister.id,
        userId,
        customerId: customer ? customer.id : undefined,
        total: 0,
        subtotal: 0,
        discount,
        tax,
        status: SaleStatus.PENDING,
      });
      const savedSale = await manager.save(sale);

      let runningSubtotal = 0;
      let labelCfg: ScaleLabelConfig | undefined; // loaded once, on the first label line

      for (const item of items) {
        const product = await manager.findOne(Product, {
          where: { id: item.productId, tenantId },
        });

        if (!product) {
          throw new NotFoundException('Produto não encontrado');
        }

        if (!product.isActive) {
          throw new BadRequestException(
            `O produto "${product.name}" está inativo`,
          );
        }

        let quantity = item.quantity;
        let subtotal: number;
        if (item.scaleLabel) {
          const cfg = (labelCfg ??=
            await this.requireScaleLabelConfig(tenantId));
          const parsed = parseScaleLabel(item.scaleLabel, cfg);
          if (parsed.scaleCode !== product.scaleCode) {
            throw new BadRequestException(
              'Etiqueta não corresponde ao produto',
            );
          }
          const resolved = resolveScaleLabel(
            parsed,
            Number(product.price),
            cfg,
          );
          if (Math.abs(resolved.quantity - item.quantity) > 0.0005) {
            throw new BadRequestException(
              'Quantidade não confere com a etiqueta de balança',
            );
          }
          quantity = resolved.quantity;
          subtotal = resolved.subtotal;
        } else {
          subtotal = lineSubtotal(quantity, Number(product.price));
        }
        assertQuantity(product.unit, quantity);

        // Exact numeric arithmetic in SQL with a bound parameter
        const update = manager
          .createQueryBuilder()
          .update(Product)
          .set({ quantity: () => 'quantity - :qty' })
          .where('id = :id', { id: item.productId })
          .andWhere('"tenantId" = :tenantId', { tenantId })
          .setParameter('qty', quantity);
        // Only UN is guarded; weighed products may go negative.
        if (product.unit === ProductUnit.UN)
          update.andWhere('quantity >= :qty');
        const updateResult = await update.execute();

        if (!updateResult.affected || updateResult.affected === 0) {
          throw new BadRequestException(
            `Estoque insuficiente para "${product.name}". Disponível: ${formatQty(product.quantity, product.unit)}, solicitado: ${formatQty(quantity, product.unit)}`,
          );
        }

        const unitPrice = Number(product.price);
        runningSubtotal = round2(runningSubtotal + subtotal);

        const saleItem = manager.create(SaleItem, {
          tenantId,
          saleId: savedSale.id,
          productId: item.productId,
          quantity,
          unit: product.unit,
          unitPrice,
          subtotal,
        });
        await manager.save(saleItem);

        const stockMovement = manager.create(StockMovement, {
          tenantId,
          productId: item.productId,
          type: MovementType.OUT,
          quantity,
          origin: 'pos',
        });
        await manager.save(stockMovement);
      }

      if (discount > runningSubtotal) {
        throw new BadRequestException(
          'O desconto não pode ser maior que o subtotal',
        );
      }

      const calculatedTotal = round2(runningSubtotal - discount + tax);

      if (calculatedTotal < 0) {
        throw new BadRequestException('O total não pode ser negativo');
      }

      if (Math.abs(requestedTotal - calculatedTotal) > 0.01) {
        throw new BadRequestException(
          'O total da venda não confere com o cálculo do servidor',
        );
      }

      savedSale.subtotal = runningSubtotal;
      savedSale.discount = discount;
      savedSale.tax = tax;
      savedSale.total = calculatedTotal;
      savedSale.status = SaleStatus.CLOSED;
      savedSale.paymentMethod = paymentMethod;
      const closedSale = await manager.save(savedSale);

      const financialEntry = manager.create(FinancialEntry, {
        tenantId,
        cashRegisterId: cashRegister.id,
        saleId: closedSale.id,
        type: EntryType.IN,
        value: calculatedTotal,
        description: `Venda #${saleRef(closedSale.id)}`,
        category: 'sales',
        paymentMethod,
      });
      await manager.save(financialEntry);

      const total = Number(closedSale.total);
      const subtotal = Number(closedSale.subtotal);
      const appliedDiscount = Number(closedSale.discount);
      const appliedTax = Number(closedSale.tax);
      const change =
        paymentMethod === PaymentMethod.CASH && amountReceived !== undefined
          ? amountReceived - total
          : undefined;

      const checkoutResult = {
        saleId: closedSale.id,
        receiptNumber: saleRef(closedSale.id),
        total,
        subtotal,
        discount: appliedDiscount,
        tax: appliedTax,
        change,
        createdAt: closedSale.createdAt.toISOString(),
        paymentMethod,
        customerName,
        customerId: customer ? customer.id : undefined,
      };

      await this.triggerAutoFiscalEmission(closedSale.id, tenantId, userId);

      return checkoutResult;
    });
    await this.loyalty.onSaleClosed(
      tenantId,
      result.saleId,
      result.total,
      result.customerId,
    );
    return result;
  }

  /**
   * Minimal cancellation of a closed sale (admin/manager), only while its cash register is still open
   * and with no live NFC-e (cancelling the NFC-e itself stays in Fiscal). Returns the stock (IN
   * 'pos-cancel') and books a reversal OUT in the same register; records who/when/why.
   */
  async cancelSale(
    saleId: string,
    tenantId: string,
    userId: string,
    reason?: string,
  ): Promise<Sale> {
    const cancelled = await this.dataSource.transaction(async (manager) => {
      const sale = await manager
        .createQueryBuilder(Sale, 's')
        .setLock('pessimistic_write')
        .where('s.id = :saleId AND s.tenantId = :tenantId', {
          saleId,
          tenantId,
        })
        .getOne();
      if (!sale) throw new NotFoundException('Venda não encontrada');
      if (sale.status !== SaleStatus.CLOSED) {
        throw new ConflictException({
          code: 'SALE_NOT_CLOSED',
          message: 'Só uma venda concluída pode ser cancelada',
        });
      }
      const register = await manager.findOne(CashRegister, {
        where: { id: sale.cashRegisterId, tenantId },
      });
      if (register?.status !== CashRegisterStatus.OPEN) {
        throw new ConflictException({
          code: 'CASH_REGISTER_CLOSED',
          message: 'O caixa desta venda já foi fechado',
        });
      }
      const [fiscal] = await manager.query<unknown[]>(
        `SELECT 1 FROM fiscal_documents WHERE "tenantId" = $1 AND "saleId" = $2
           AND state NOT IN ('REJECTED','CANCELED','VOIDED') LIMIT 1`,
        [tenantId, saleId],
      );
      if (fiscal) {
        throw new ConflictException({
          code: 'FISCAL_DOCUMENT_ACTIVE',
          message:
            'Esta venda tem NFC-e autorizada ou em andamento: cancele a nota primeiro',
        });
      }

      const items = await manager.find(SaleItem, {
        where: { saleId, tenantId },
      });
      for (const item of items) {
        await manager
          .createQueryBuilder()
          .update(Product)
          .set({ quantity: () => 'quantity + :qty' })
          .where('id = :id AND "tenantId" = :tenantId', {
            id: item.productId,
            tenantId,
          })
          .setParameter('qty', item.quantity)
          .execute();
        await manager.save(
          manager.create(StockMovement, {
            tenantId,
            productId: item.productId,
            type: MovementType.IN,
            quantity: item.quantity,
            origin: 'pos-cancel',
            reason: `Cancelamento da venda #${saleRef(saleId)}`,
          }),
        );
      }

      // Same category and payment method as the sale entry: computeCashSummary nets them out.
      await manager.save(
        manager.create(FinancialEntry, {
          tenantId,
          cashRegisterId: sale.cashRegisterId,
          saleId,
          type: EntryType.OUT,
          value: Number(sale.total),
          description: `Estorno venda #${saleRef(saleId)}`,
          category: 'sales',
          paymentMethod: sale.paymentMethod,
        }),
      );

      sale.status = SaleStatus.CANCELLED;
      sale.cancelledAt = new Date();
      sale.cancelledBy = userId;
      sale.cancelReason = reason ?? null;
      return manager.save(sale);
    });
    this.logger.log(`sale ${saleRef(saleId)} cancelled by user ${userId}`);
    await this.loyalty.onSaleCancelled(tenantId, saleId, userId);
    return cancelled;
  }

  /**
   * Recalculate sale total from items
   */
  private async recalculateSaleTotal(
    saleId: string,
    tenantId: string,
  ): Promise<void> {
    const items = await this.saleItemRepository.find({
      where: { saleId, tenantId },
    });

    const total = items.reduce((sum, item) => sum + Number(item.subtotal), 0);

    await this.saleRepository.update({ id: saleId, tenantId }, { total });
  }

  private async triggerAutoFiscalEmission(
    saleId: string,
    tenantId: string,
    userId: string,
  ): Promise<void> {
    try {
      const existingDocument = await this.fiscalDocumentsService.getBySaleId(
        tenantId,
        saleId,
      );
      if (existingDocument) {
        return;
      }

      const establishment = await this.establishmentRepository.findOne({
        where: { tenantId, isActive: true },
        order: { createdAt: 'ASC' },
      });

      if (!establishment) {
        return;
      }

      await this.fiscalDocumentsService.requestEmissionFromSale(
        tenantId,
        userId,
        {
          saleId,
          establishmentId: establishment.id,
          documentModel: FiscalDocumentModel.NFCE_65,
          environment: FiscalEnvironment.HOMOLOGATION,
        },
        `sale:${saleId}:nfce:homologation`,
      );
    } catch (error) {
      console.warn(
        `[POS] Automatic fiscal emission failed for sale ${saleId}`,
        error,
      );
    }
  }

  async getScaleLabelConfig(
    tenantId: string,
  ): Promise<ScaleLabelConfig | null> {
    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
      select: { id: true, scaleLabelConfig: true },
    });
    return tenant?.scaleLabelConfig ?? null;
  }

  async setScaleLabelConfig(
    dto: ScaleLabelConfigDto,
    tenantId: string,
  ): Promise<ScaleLabelConfig | null> {
    const config =
      dto.disabled || !dto.codeLength || !dto.valueType
        ? null
        : { codeLength: dto.codeLength, valueType: dto.valueType };
    await this.tenantRepository.update(
      { id: tenantId },
      { scaleLabelConfig: config },
    );
    return config;
  }

  private async requireScaleLabelConfig(
    tenantId: string,
  ): Promise<ScaleLabelConfig> {
    const cfg = await this.getScaleLabelConfig(tenantId);
    if (!cfg) {
      throw new BadRequestException(
        'Leitura de etiqueta de balança desativada',
      );
    }
    return cfg;
  }

  /**
   * Get sales statistics
   */
  async getStats(tenantId: string, startDate?: string, endDate?: string) {
    const query = this.saleRepository
      .createQueryBuilder('sale')
      .leftJoinAndSelect('sale.items', 'items')
      .where('sale.tenantId = :tenantId', { tenantId })
      .andWhere('sale.status = :status', { status: SaleStatus.CLOSED });

    // Apply date filters if provided
    if (startDate) {
      query.andWhere('sale.createdAt >= :startDate', {
        startDate: new Date(startDate),
      });
    }
    if (endDate) {
      const endDateTime = new Date(endDate);
      endDateTime.setHours(23, 59, 59, 999);
      query.andWhere('sale.createdAt <= :endDate', { endDate: endDateTime });
    }

    const sales = await query.getMany();

    // Calculate totals
    const totalRevenue = sales.reduce((sum, s) => sum + Number(s.total), 0);
    const totalSales = sales.length;
    const averageTicket = totalSales > 0 ? totalRevenue / totalSales : 0;
    const totalItems = sales.reduce(
      (sum, s) => sum + itemCount(s.items ?? []),
      0,
    );

    // Payment methods breakdown
    const paymentMethods: Record<string, number> = {
      [PaymentMethod.CASH]: 0,
      [PaymentMethod.CREDIT_CARD]: 0,
      [PaymentMethod.DEBIT_CARD]: 0,
      [PaymentMethod.PIX]: 0,
    };

    sales.forEach((sale) => {
      if (sale.paymentMethod) {
        paymentMethods[sale.paymentMethod] =
          (paymentMethods[sale.paymentMethod] || 0) + Number(sale.total);
      }
    });

    return {
      totalRevenue,
      averageTicket,
      totalItems,
      totalSales,
      paymentMethods,
    };
  }
}
