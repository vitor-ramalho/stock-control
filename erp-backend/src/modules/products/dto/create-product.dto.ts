import {
  IsString,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsUUID,
  IsBoolean,
  IsEnum,
  IsInt,
  Min,
  Max,
} from 'class-validator';
import { ProductUnit } from '../../../common/quantity';

export class CreateProductDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  sku: string;

  @IsNumber()
  @Min(0)
  price: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  cost?: number;

  @IsNumber(
    { maxDecimalPlaces: 3 },
    { message: 'Quantidade aceita no máximo 3 casas decimais' },
  )
  @Min(0)
  @IsOptional()
  quantity?: number;

  @IsEnum(ProductUnit)
  @IsOptional()
  unit?: ProductUnit;

  /** PLU printed on scale labels (null clears it). */
  @IsInt()
  @Min(1)
  @Max(999999)
  @IsOptional()
  scaleCode?: number | null;

  @IsUUID()
  @IsOptional()
  categoryId?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  barcode?: string;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
