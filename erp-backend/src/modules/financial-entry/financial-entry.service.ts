import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { FinancialEntry, EntryType } from './entities/financial-entry.entity';
import { CreateFinancialEntryDto } from './dto/create-financial-entry.dto';
import {
  CashRegister,
  CashRegisterStatus,
} from '../cash-register/entities/cash-register.entity';
import { UserRole } from '../users/entities/user.entity';
import { saleRef } from '../pos/entities/sale.entity';

@Injectable()
export class FinancialEntryService {
  constructor(
    @InjectRepository(FinancialEntry)
    private financialEntryRepository: Repository<FinancialEntry>,
    @InjectRepository(CashRegister)
    private cashRegisterRepository: Repository<CashRegister>,
  ) {}

  /**
   * Create a manual financial entry
   * Must have an open cash register
   */
  async createEntry(
    createFinancialEntryDto: CreateFinancialEntryDto,
    userId: string,
    tenantId: string,
  ): Promise<FinancialEntry> {
    // Find the user's open cash register
    const cashRegister = await this.cashRegisterRepository.findOne({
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

    const entry = this.financialEntryRepository.create({
      ...createFinancialEntryDto,
      tenantId,
      cashRegisterId: cashRegister.id,
    });

    return this.financialEntryRepository.save(entry);
  }

  /**
   * Auto-create entry when a sale happens
   * Called by Sales/POS module
   */
  async autoEntryForSale(
    saleId: string,
    value: number,
    cashRegisterId: string,
    tenantId: string,
    description?: string,
    paymentMethod?: string,
  ): Promise<FinancialEntry> {
    // Verify cash register exists and is open
    const cashRegister = await this.cashRegisterRepository.findOne({
      where: {
        id: cashRegisterId,
        tenantId,
        status: CashRegisterStatus.OPEN,
      },
    });

    if (!cashRegister) {
      throw new BadRequestException('Caixa não encontrado ou fechado.');
    }

    const entry = this.financialEntryRepository.create({
      tenantId,
      cashRegisterId,
      saleId,
      type: EntryType.IN,
      value,
      description: description || `Venda #${saleRef(saleId)}`,
      category: 'sales',
      paymentMethod,
    });

    return this.financialEntryRepository.save(entry);
  }

  /**
   * Get all entries for a specific cash register
   * CASHIER can only see entries from their own register
   */
  async getEntriesByRegister(
    cashRegisterId: string,
    tenantId: string,
    userId?: string,
    userRole?: string,
  ): Promise<FinancialEntry[]> {
    // Verify cash register belongs to tenant
    const cashRegister = await this.cashRegisterRepository.findOne({
      where: { id: cashRegisterId, tenantId },
    });

    if (!cashRegister) {
      throw new NotFoundException('Caixa não encontrado');
    }

    // CASHIER can only see entries from their own register
    if (userRole === UserRole.CASHIER && cashRegister.userId !== userId) {
      throw new BadRequestException(
        'Você só pode ver lançamentos do seu próprio caixa',
      );
    }

    return this.financialEntryRepository.find({
      where: {
        cashRegisterId,
        tenantId,
      },
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * Get all entries for the tenant (with pagination)
   */
  async findAll(
    tenantId: string,
    limit = 100,
    offset = 0,
  ): Promise<FinancialEntry[]> {
    return this.financialEntryRepository.find({
      where: { tenantId },
      relations: ['cashRegister'],
      order: { createdAt: 'DESC' },
      take: limit,
      skip: offset,
    });
  }

  /**
   * Get entries by type (IN or OUT)
   */
  async getEntriesByType(
    type: EntryType,
    tenantId: string,
    limit = 100,
  ): Promise<FinancialEntry[]> {
    return this.financialEntryRepository.find({
      where: { type, tenantId },
      relations: ['cashRegister'],
      order: { createdAt: 'DESC' },
      take: limit,
    });
  }

  /**
   * Get entries by category
   */
  async getEntriesByCategory(
    category: string,
    tenantId: string,
    limit = 100,
  ): Promise<FinancialEntry[]> {
    return this.financialEntryRepository.find({
      where: { category, tenantId },
      relations: ['cashRegister'],
      order: { createdAt: 'DESC' },
      take: limit,
    });
  }
}
