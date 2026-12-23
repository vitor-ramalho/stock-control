import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsISO8601,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PaymentMethod } from '../../pos/entities/sale.entity';
import {
  ServiceOrderOrigin,
  ServiceOrderStatus,
} from '../entities/service-order.entity';
import { ServiceOrderItemType } from '../entities/service-order-item.entity';

export class ServiceOrderItemDto {
  @IsEnum(ServiceOrderItemType)
  type: ServiceOrderItemType;

  @ValidateIf((o: ServiceOrderItemDto) => o.type === ServiceOrderItemType.PART)
  @IsUUID()
  productId?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  description: string;

  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  quantity: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  unitPrice: number;
}

export class CreateServiceOrderDto {
  @IsUUID()
  customerId: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ServiceOrderItemDto)
  items: ServiceOrderItemDto[];

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  discount?: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsOptional()
  @IsDateString()
  scheduledAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  professionalName?: string;
}

/** PUT replaces the editable fields; customer can be changed while aberta. */
export class UpdateServiceOrderDto {
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ServiceOrderItemDto)
  items?: ServiceOrderItemDto[];

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  discount?: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsOptional()
  @IsDateString()
  scheduledAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  professionalName?: string;
}

export class BillServiceOrderDto {
  /** Required unless billed a prazo (dueDate; financeiro only). */
  @ValidateIf((o: BillServiceOrderDto) => !o.dueDate)
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'dueDate deve ser YYYY-MM-DD' })
  @IsISO8601({ strict: true })
  dueDate?: string;
}

export class ListServiceOrdersDto {
  @IsOptional()
  @IsEnum(ServiceOrderStatus)
  status?: ServiceOrderStatus;

  @IsOptional()
  @IsEnum(ServiceOrderOrigin)
  origin?: ServiceOrderOrigin;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number = 20;
}

/** Internal (inbound integration / recurrence) payload; not exposed over HTTP here. */
export interface IntegrationOrderInput {
  /** Either `client` (matched/created) or an existing `customerId` of the tenant. */
  client?: { name: string; phone?: string; email?: string; document?: string };
  customerId?: string;
  items: { description: string; quantity: number; unitPrice: number }[];
  scheduledAt?: string;
  professionalName?: string;
  notes?: string;
  discount?: number;
}
