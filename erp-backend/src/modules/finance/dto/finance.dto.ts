import { Transform, Type } from 'class-transformer';
import {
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
const DATE_MSG = 'deve ser uma data válida no formato YYYY-MM-DD';
const toBool = ({ value }: { value: unknown }) =>
  value === 'true' || value === true
    ? true
    : value === 'false' || value === false
      ? false
      : value;

export const TITLE_FILTER_STATUSES = [
  'aberto',
  'parcial',
  'pago',
  'cancelado',
  'vencido',
] as const;

export class CreateCategoryDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name: string;

  @IsIn(['receita', 'despesa'])
  kind: 'receita' | 'despesa';
}

export class UpdateCategoryDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class ListCategoriesDto {
  @IsOptional()
  @IsIn(['receita', 'despesa'])
  kind?: 'receita' | 'despesa';

  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  includeInactive?: boolean;
}

export class ScheduleDto {
  @IsIn(['parcelas', 'repetir'])
  mode: 'parcelas' | 'repetir';

  @IsInt()
  @Min(2)
  @Max(60)
  count: number;
}

export class CreateTitleDto {
  @IsIn(['pagar', 'receber'])
  type: 'pagar' | 'receber';

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  description: string;

  @IsUUID()
  categoryId: string;

  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  counterpartyName?: string;

  @Matches(DATE_RE, { message: `dueDate ${DATE_MSG}` })
  @IsISO8601({ strict: true })
  dueDate: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(99_999_999.99)
  amount: number;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => ScheduleDto)
  schedule?: ScheduleDto;
}

export class UpdateTitleDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  description?: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsString()
  notes?: string | null;

  @IsOptional()
  @IsUUID()
  customerId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  counterpartyName?: string | null;

  @IsOptional()
  @Matches(DATE_RE, { message: `dueDate ${DATE_MSG}` })
  @IsISO8601({ strict: true })
  dueDate?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(99_999_999.99)
  amount?: number;
}

export class SettleDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(99_999_999.99)
  amount: number;

  @IsOptional()
  @Matches(DATE_RE, { message: `paidAt ${DATE_MSG}` })
  @IsISO8601({ strict: true })
  paidAt?: string;

  @IsEnum(PaymentMethod)
  paymentMethod: PaymentMethod;

  @IsOptional()
  @IsBoolean()
  registerCash?: boolean;

  /** Optional replay guard: the same key on the same title applies once (stored as externalRef `ui:<key>`). */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{8,64}$/)
  idempotencyKey?: string;
}

export class ListTitlesDto {
  @IsIn(['pagar', 'receber'])
  type: 'pagar' | 'receber';

  /** Comma-separated: aberto,parcial,pago,cancelado,vencido. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.split(',').filter(Boolean) : value,
  )
  @IsIn(TITLE_FILTER_STATUSES, { each: true })
  status?: (typeof TITLE_FILTER_STATUSES)[number][];

  @IsOptional()
  @Matches(DATE_RE, { message: `dueFrom ${DATE_MSG}` })
  dueFrom?: string;

  @IsOptional()
  @Matches(DATE_RE, { message: `dueTo ${DATE_MSG}` })
  dueTo?: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class CashFlowQueryDto {
  @Matches(DATE_RE, { message: `from ${DATE_MSG}` })
  from: string;

  @Matches(DATE_RE, { message: `to ${DATE_MSG}` })
  to: string;

  @IsOptional()
  @IsIn(['day', 'month'])
  groupBy?: 'day' | 'month';
}

export class DreQueryDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month deve ser YYYY-MM' })
  month: string;
}
