import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaymentMethod } from '../../pos/entities/sale.entity';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export class TemplatesDto {
  @IsString() @IsNotEmpty() @MaxLength(500) antes: string;
  @IsString() @IsNotEmpty() @MaxLength(500) hoje: string;
  @IsString() @IsNotEmpty() @MaxLength(500) atraso: string;
}

export class UpsertChargeSettingsDto {
  @IsIn(['cpf', 'cnpj', 'email', 'telefone', 'evp'])
  pixKeyType: 'cpf' | 'cnpj' | 'email' | 'telefone' | 'evp';

  @IsString() @IsNotEmpty() @MaxLength(80) pixKey: string;
  @IsString() @IsNotEmpty() @MaxLength(80) merchantName: string;
  @IsString() @IsNotEmpty() @MaxLength(80) merchantCity: string;

  @ValidateNested()
  @Type(() => TemplatesDto)
  templates: TemplatesDto;

  @ArrayMinSize(1)
  @ArrayMaxSize(8)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(-30, { each: true })
  @Max(60, { each: true })
  reminderOffsets: number[];

  @IsBoolean() feesEnabled: boolean;

  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(2) finePct: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(10) interestPctMonth: number;
}

export class CreateChargeDto {
  @IsUUID() titleId: string;
}

export class ListChargesDto {
  @IsOptional()
  @IsIn(['ativa', 'paga', 'cancelada', 'expirada'])
  state?: 'ativa' | 'paga' | 'cancelada' | 'expirada';

  @IsOptional() @IsUUID() customerId?: string;

  @IsOptional() @Matches(DATE_RE) @IsISO8601({ strict: true }) dueFrom?: string;
  @IsOptional() @Matches(DATE_RE) @IsISO8601({ strict: true }) dueTo?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class ChargePaymentDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(99_999_999.99)
  amount: number;

  @IsEnum(PaymentMethod) paymentMethod: PaymentMethod;

  @IsOptional()
  @Matches(DATE_RE)
  @IsISO8601({ strict: true })
  paidAt?: string;

  @IsUUID() idempotencyKey: string;
}

export class ReminderDto {
  @Type(() => Number) @IsInt() @Min(-30) @Max(60) offset: number;
}
