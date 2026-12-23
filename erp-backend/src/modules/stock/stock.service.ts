import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { StockMovement, MovementType } from './entities/stock-movement.entity';
import { Product } from '../products/entities/product.entity';
import { CreateStockInDto } from './dto/create-stock-in.dto';
import { CreateStockOutDto } from './dto/create-stock-out.dto';
import { assertQuantity, formatQty } from '../../common/quantity';

@Injectable()
export class StockService {
  constructor(
    @InjectRepository(StockMovement)
    private stockMovementRepository: Repository<StockMovement>,
    @InjectRepository(Product)
    private productRepository: Repository<Product>,
  ) {}

  private insufficientMsg(product: Product, quantity: number, named = false) {
    return `Estoque insuficiente${named ? ` para ${product.name}` : ''}. Disponível: ${formatQty(product.quantity, product.unit)}, solicitado: ${formatQty(quantity, product.unit)}`;
  }

  /** Guarded decrement; exact numeric arithmetic with a bound parameter. */
  private decrement(productId: string, tenantId: string, quantity: number) {
    return this.productRepository
      .createQueryBuilder()
      .update(Product)
      .set({ quantity: () => 'quantity - :qty' })
      .where('id = :id AND "tenantId" = :tenantId', { id: productId, tenantId })
      .andWhere('quantity >= :qty')
      .setParameter('qty', quantity)
      .execute();
  }

  /**
   * Manual stock input (type = 'in')
   * Increases product quantity
   */
  async stockIn(
    createStockInDto: CreateStockInDto,
    tenantId: string,
  ): Promise<StockMovement> {
    const { productId, quantity, origin, reason } = createStockInDto;

    // Verify product exists and belongs to tenant
    const product = await this.productRepository.findOne({
      where: { id: productId, tenantId },
    });

    if (!product) {
      throw new NotFoundException('Produto não encontrado');
    }

    assertQuantity(product.unit, quantity);

    // Exact numeric arithmetic in SQL, parameterized (no JS float / string concat)
    await this.productRepository
      .createQueryBuilder()
      .update(Product)
      .set({ quantity: () => 'quantity + :qty' })
      .where('id = :id AND "tenantId" = :tenantId', { id: productId, tenantId })
      .setParameter('qty', quantity)
      .execute();

    // Create stock movement
    const movement = this.stockMovementRepository.create({
      tenantId,
      productId,
      type: MovementType.IN,
      quantity,
      origin: origin || 'manual',
      reason: reason || null,
    });

    return this.stockMovementRepository.save(movement);
  }

  /**
   * Manual stock output (type = 'out')
   * Decreases product quantity
   */
  async stockOut(
    createStockOutDto: CreateStockOutDto,
    tenantId: string,
  ): Promise<StockMovement> {
    const { productId, quantity, origin, reason } = createStockOutDto;

    // Verify product exists and belongs to tenant
    const product = await this.productRepository.findOne({
      where: { id: productId, tenantId },
    });

    if (!product) {
      throw new NotFoundException('Produto não encontrado');
    }

    assertQuantity(product.unit, quantity);

    // Check if there's enough stock
    if (product.quantity < quantity) {
      throw new BadRequestException(this.insufficientMsg(product, quantity));
    }

    const updateResult = await this.decrement(productId, tenantId, quantity);

    if (!updateResult.affected || updateResult.affected === 0) {
      throw new BadRequestException(this.insufficientMsg(product, quantity));
    }

    // Create stock movement
    const movement = this.stockMovementRepository.create({
      tenantId,
      productId,
      type: MovementType.OUT,
      quantity,
      origin: origin || 'manual',
      reason: reason || null,
    });

    return this.stockMovementRepository.save(movement);
  }

  /**
   * Automatic output for sale (type='out', origin='pos')
   * Called by POS/Sales module
   */
  async automaticOutput(
    productId: string,
    quantity: number,
    tenantId: string,
    origin = 'pos',
  ): Promise<StockMovement> {
    // Verify product exists and belongs to tenant
    const product = await this.productRepository.findOne({
      where: { id: productId, tenantId },
    });

    if (!product) {
      throw new NotFoundException('Produto não encontrado');
    }

    assertQuantity(product.unit, quantity);

    // Check if there's enough stock
    if (product.quantity < quantity) {
      throw new BadRequestException(
        this.insufficientMsg(product, quantity, true),
      );
    }

    const updateResult = await this.decrement(productId, tenantId, quantity);

    if (!updateResult.affected || updateResult.affected === 0) {
      throw new BadRequestException(
        this.insufficientMsg(product, quantity, true),
      );
    }

    // Create stock movement
    const movement = this.stockMovementRepository.create({
      tenantId,
      productId,
      type: MovementType.OUT,
      quantity,
      origin,
    });

    return this.stockMovementRepository.save(movement);
  }

  /**
   * Get all stock movements for a specific product
   * Tenant-scoped
   */
  async getProductMovements(
    productId: string,
    tenantId: string,
  ): Promise<StockMovement[]> {
    // Verify product exists and belongs to tenant
    const product = await this.productRepository.findOne({
      where: { id: productId, tenantId },
    });

    if (!product) {
      throw new NotFoundException('Produto não encontrado');
    }

    return this.stockMovementRepository.find({
      where: { productId, tenantId },
      relations: ['product'],
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * Get all stock movements for the tenant
   * With pagination support
   */
  async findAll(
    tenantId: string,
    limit = 100,
    offset = 0,
  ): Promise<StockMovement[]> {
    return this.stockMovementRepository.find({
      where: { tenantId },
      relations: ['product'],
      order: { createdAt: 'DESC' },
      take: limit,
      skip: offset,
    });
  }
}
