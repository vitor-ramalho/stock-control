import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { ProductService } from './product.service';
import { Product } from './entities/product.entity';
import { Tenant } from '../tenant/entities/tenant.entity';

describe('ProductService', () => {
  let service: ProductService;
  let repository: jest.Mocked<Repository<Product>>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProductService,
        {
          provide: getRepositoryToken(Product),
          useValue: {
            find: jest.fn(),
            findOne: jest.fn(),
            create: jest.fn(),
            save: jest.fn(),
            remove: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(Tenant),
          useValue: { findOne: jest.fn() },
        },
      ],
    }).compile();

    service = module.get<ProductService>(ProductService);
    repository = module.get(getRepositoryToken(Product));
  });

  it('creates a product scoped by tenant and SKU uniqueness', async () => {
    repository.findOne.mockResolvedValueOnce(null);

    const created = {
      id: 'product-1',
      tenantId: 'tenant-1',
      name: 'Notebook',
      sku: 'SKU-1',
      price: 100,
    } as Product;

    repository.create.mockReturnValue(created);
    repository.save.mockResolvedValue(created);

    const result = await service.create(
      {
        name: 'Notebook',
        sku: 'SKU-1',
        price: 100,
      },
      'tenant-1',
    );

    expect(result.tenantId).toBe('tenant-1');
    expect(repository.findOne).toHaveBeenCalledWith({
      where: { sku: 'SKU-1', tenantId: 'tenant-1' },
    });
  });

  it('rejects duplicated SKU in same tenant', async () => {
    repository.findOne.mockResolvedValue({
      id: 'existing',
      tenantId: 'tenant-1',
      sku: 'SKU-1',
    } as Product);

    await expect(
      service.create(
        {
          name: 'Notebook',
          sku: 'SKU-1',
          price: 100,
        },
        'tenant-1',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('returns not found when product exists in another tenant', async () => {
    repository.findOne.mockResolvedValue(null);

    await expect(service.findOne('product-1', 'tenant-2')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  describe('unit and scale code rules', () => {
    const base = { name: 'Queijo', sku: 'Q1', price: 39.9 };

    it('rejects fractional quantity for UN (AC3)', async () => {
      repository.findOne.mockResolvedValue(null);
      await expect(
        service.create({ ...base, quantity: 2.5 }, 'tenant-1'),
      ).rejects.toThrow('Quantidade deve ser inteira para produtos em UN');
    });

    it('rejects scaleCode on UN products (AC7)', async () => {
      repository.findOne.mockResolvedValue(null);
      await expect(
        service.create({ ...base, scaleCode: 12 }, 'tenant-1'),
      ).rejects.toThrow('Código de balança exige unidade KG, L ou M');
    });

    it('rejects a scaleCode already used by another active product (AC6)', async () => {
      repository.findOne
        .mockResolvedValueOnce(null) // sku
        .mockResolvedValueOnce({ id: 'other', name: 'Presunto' } as Product);
      await expect(
        service.create({ ...base, unit: 'KG' as never, scaleCode: 12 }, 'tenant-1'),
      ).rejects.toThrow(new ConflictException('Código de balança já usado por Presunto'));
    });

    it('maps a unique-index race on the PLU to the same 409 (23505)', async () => {
      repository.findOne
        .mockResolvedValueOnce(null) // sku
        .mockResolvedValueOnce(null) // pre-check passes
        .mockResolvedValueOnce({ id: 'other', name: 'Presunto' } as Product); // after the race
      repository.create.mockReturnValue({ tenantId: 'tenant-1', scaleCode: 12 } as Product);
      const err = new QueryFailedError('INSERT', [], Object.assign(new Error('dup'), {
        code: '23505',
        constraint: 'UQ_products_tenant_scalecode',
      }));
      repository.save.mockRejectedValue(err);
      await expect(
        service.create({ ...base, unit: 'KG' as never, scaleCode: 12 }, 'tenant-1'),
      ).rejects.toThrow(new ConflictException('Código de balança já usado por Presunto'));
    });

    it('rejects switching to UN while stock is fractional (AC5)', async () => {
      repository.findOne.mockResolvedValue({
        id: 'p1',
        tenantId: 'tenant-1',
        unit: 'KG',
        quantity: 12.5,
        scaleCode: null,
        isActive: true,
      } as Product);
      await expect(
        service.update('p1', { unit: 'UN' as never }, 'tenant-1'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('allows UN -> KG and keeps integer stock', async () => {
      const p = {
        id: 'p1',
        tenantId: 'tenant-1',
        unit: 'UN',
        quantity: 4,
        scaleCode: null,
        isActive: true,
      } as Product;
      repository.findOne.mockResolvedValue(p);
      repository.save.mockImplementation((x) => Promise.resolve(x as Product));
      const r = await service.update('p1', { unit: 'KG' as never }, 'tenant-1');
      expect(r.unit).toBe('KG');
    });
  });
});
