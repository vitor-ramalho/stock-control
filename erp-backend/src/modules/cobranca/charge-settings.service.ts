import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UpsertChargeSettingsDto } from './dto/cobranca.dto';
import { ChargeSettings } from './entities/charge-settings.entity';
import { normalizePixText } from './pix-brcode';
import { normalizePixKey } from './pix-key';
import { ChargeSettingsView } from './cobranca.types';

const view = (s: ChargeSettings): ChargeSettingsView => ({
  configured: true,
  pixKeyType: s.pixKeyType,
  pixKey: s.pixKey,
  merchantName: s.merchantName,
  merchantCity: s.merchantCity,
  templates: s.templates,
  reminderOffsets: s.reminderOffsets,
  feesEnabled: s.feesEnabled,
  finePct: Number(s.finePct),
  interestPctMonth: Number(s.interestPctMonth),
  updatedAt: s.updatedAt,
});

@Injectable()
export class ChargeSettingsService {
  constructor(
    @InjectRepository(ChargeSettings)
    private readonly repo: Repository<ChargeSettings>,
  ) {}

  find(tenantId: string): Promise<ChargeSettings | null> {
    return this.repo.findOneBy({ tenantId });
  }

  async get(
    tenantId: string,
  ): Promise<ChargeSettingsView | { configured: false }> {
    const s = await this.find(tenantId);
    return s ? view(s) : { configured: false };
  }

  async upsert(
    tenantId: string,
    userId: string | null,
    dto: UpsertChargeSettingsDto,
  ): Promise<ChargeSettingsView> {
    const errors: Record<string, string> = {};
    const pixKey = normalizePixKey(dto.pixKeyType, dto.pixKey);
    if (!pixKey) errors.pixKey = 'Chave PIX inválida para o tipo selecionado';
    const merchantName = normalizePixText(dto.merchantName, 25);
    if (!merchantName) errors.merchantName = 'Nome do beneficiário inválido';
    const merchantCity = normalizePixText(dto.merchantCity, 15);
    if (!merchantCity) errors.merchantCity = 'Cidade inválida';
    if (!pixKey || !merchantName || !merchantCity)
      throw new BadRequestException({
        code: 'INVALID_SETTINGS',
        message: Object.values(errors),
        errors,
      });
    const saved = await this.repo.save(
      this.repo.create({
        tenantId,
        pixKeyType: dto.pixKeyType,
        pixKey,
        merchantName,
        merchantCity,
        templates: dto.templates,
        reminderOffsets: [...dto.reminderOffsets].sort((a, b) => a - b),
        feesEnabled: dto.feesEnabled,
        finePct: dto.finePct.toFixed(2),
        interestPctMonth: dto.interestPctMonth.toFixed(2),
        updatedBy: userId,
      }),
    );
    return view(saved);
  }
}
