import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, ILike, Not, QueryFailedError } from 'typeorm';
import { Product } from './entities/product.entity';
import { Tenant } from '../tenant/entities/tenant.entity';
import { parseScaleLabel, resolveScaleLabel } from './scale-label';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { assertQuantity, ProductUnit } from '../../common/quantity';

const pluTakenMsg = (name: string) => `Código de balança já usado por ${name}`;

@Injectable()
export class ProductService {
  constructor(
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    @InjectRepository(Tenant)
    private readonly tenantRepository: Repository<Tenant>,
  ) {}

  async create(
    createProductDto: CreateProductDto,
    tenantId: string,
  ): Promise<Product> {
    if (!tenantId) {
      throw new BadRequestException('TenantId is required');
    }

    // Enforce SKU uniqueness per tenant
    const existingProduct = await this.productRepository.findOne({
      where: { sku: createProductDto.sku, tenantId },
    });

    if (existingProduct) {
      throw new ConflictException('Já existe um produto com este SKU');
    }

    const unit = createProductDto.unit ?? ProductUnit.UN;
    assertQuantity(unit, createProductDto.quantity ?? 0);
    await this.assertScaleCode(
      tenantId,
      unit,
      createProductDto.scaleCode ?? null,
      createProductDto.isActive ?? true,
    );

    const product = this.productRepository.create({
      ...createProductDto,
      unit,
      tenantId,
    });

    return this.saveCatchingPluRace(product);
  }

  async findAll(tenantId: string): Promise<Product[]> {
    return this.productRepository.find({
      where: { tenantId },
      relations: ['category'],
      order: { name: 'ASC' },
    });
  }

  async findOne(id: string, tenantId: string): Promise<Product> {
    const product = await this.productRepository.findOne({
      where: { id, tenantId },
      relations: ['category'],
    });

    if (!product) {
      throw new NotFoundException('Produto não encontrado');
    }

    return product;
  }

  async update(
    id: string,
    updateProductDto: UpdateProductDto,
    tenantId: string,
  ): Promise<Product> {
    const product = await this.findOne(id, tenantId);

    // Check SKU uniqueness if SKU is being updated
    if (updateProductDto.sku && updateProductDto.sku !== product.sku) {
      const existingProduct = await this.productRepository.findOne({
        where: { sku: updateProductDto.sku, tenantId },
      });

      if (existingProduct) {
        throw new ConflictException('Já existe um produto com este SKU');
      }
    }

    const unit = updateProductDto.unit ?? product.unit;
    const quantity = updateProductDto.quantity ?? product.quantity;
    if (updateProductDto.quantity === undefined && unit === ProductUnit.UN) {
      // Unit switched to UN while the current stock is fractional
      if (!Number.isInteger(quantity)) {
        throw new BadRequestException(
          'Zere ou ajuste o estoque para um valor inteiro antes de mudar para UN',
        );
      }
    } else {
      assertQuantity(unit, quantity);
    }
    await this.assertScaleCode(
      tenantId,
      unit,
      updateProductDto.scaleCode === undefined
        ? product.scaleCode
        : updateProductDto.scaleCode,
      updateProductDto.isActive ?? product.isActive,
      product.id,
    );

    Object.assign(product, updateProductDto);
    return this.saveCatchingPluRace(product);
  }

  async remove(id: string, tenantId: string): Promise<void> {
    const product = await this.findOne(id, tenantId);
    await this.productRepository.remove(product);
  }

  async search(query: string, tenantId: string): Promise<Product[]> {
    if (!query || query.trim() === '') {
      return this.findAll(tenantId);
    }

    return this.productRepository.find({
      where: [
        { name: ILike(`%${query}%`), tenantId },
        { sku: ILike(`%${query}%`), tenantId },
        { barcode: ILike(`%${query}%`), tenantId },
      ],
      relations: ['category'],
      order: { name: 'ASC' },
      take: 50, // Limit results for POS performance
    });
  }

  async findBySku(sku: string, tenantId: string): Promise<Product | null> {
    return this.productRepository.findOne({
      where: { sku, tenantId },
      relations: ['category'],
    });
  }

  async findByBarcode(
    barcode: string,
    tenantId: string,
  ): Promise<Product | null> {
    return this.productRepository.findOne({
      where: { barcode, tenantId },
      relations: ['category'],
    });
  }

  /** GET /products/scale-label/:code. Parses the label and prices it against the current product. */
  async scaleLabelLookup(code: string, tenantId: string) {
    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
      select: { id: true, scaleLabelConfig: true },
    });
    const cfg = tenant?.scaleLabelConfig;
    if (!cfg) {
      throw new BadRequestException(
        'Leitura de etiqueta de balança desativada',
      );
    }
    const parsed = parseScaleLabel(code, cfg);
    const product = await this.productRepository.findOne({
      where: {
        tenantId,
        scaleCode: parsed.scaleCode,
        isActive: true,
        unit: Not(ProductUnit.UN),
      },
      relations: ['category'],
    });
    if (!product) {
      throw new NotFoundException(
        `Produto de balança ${String(parsed.scaleCode).padStart(cfg.codeLength, '0')} não encontrado`,
      );
    }
    const { quantity, subtotal } = resolveScaleLabel(
      parsed,
      Number(product.price),
      cfg,
    );
    return { product, quantity, subtotal, valueType: cfg.valueType };
  }

  /** A concurrent writer can slip past the pre-check; map the unique-index hit to the same 409. */
  private async saveCatchingPluRace(product: Product): Promise<Product> {
    try {
      return await this.productRepository.save(product);
    } catch (e) {
      if (
        e instanceof QueryFailedError &&
        (e.driverError as { code?: string; constraint?: string })?.code ===
          '23505' &&
        (e.driverError as { constraint?: string }).constraint ===
          'UQ_products_tenant_scalecode'
      ) {
        const clash = await this.productRepository.findOne({
          where: {
            tenantId: product.tenantId,
            scaleCode: product.scaleCode ?? undefined,
            isActive: true,
          },
        });
        throw new ConflictException(
          pluTakenMsg(clash?.name ?? 'outro produto'),
        );
      }
      throw e;
    }
  }

  /** PLU rules: only KG/L/M, unique among the tenant's active products. */
  private async assertScaleCode(
    tenantId: string,
    unit: ProductUnit,
    scaleCode: number | null,
    isActive: boolean,
    selfId?: string,
  ): Promise<void> {
    if (scaleCode === null) return;
    if (unit === ProductUnit.UN) {
      throw new BadRequestException(
        'Código de balança exige unidade KG, L ou M',
      );
    }
    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
      select: { id: true, scaleLabelConfig: true },
    });
    const digits = tenant?.scaleLabelConfig?.codeLength;
    if (digits && scaleCode > 10 ** digits - 1) {
      throw new BadRequestException(
        `Código de balança maior que o configurado na etiqueta (${digits} dígitos)`,
      );
    }
    if (!isActive) return;
    const clash = await this.productRepository.findOne({
      where: { tenantId, scaleCode, isActive: true },
    });
    if (clash && clash.id !== selfId) {
      throw new ConflictException(pluTakenMsg(clash.name));
    }
  }
}
