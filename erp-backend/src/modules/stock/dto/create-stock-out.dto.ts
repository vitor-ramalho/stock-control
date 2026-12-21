import {
  IsUUID,
  IsInt,
  Min,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateStockOutDto {
  @IsUUID()
  productId: string;

  @IsInt()
  @Min(1)
  quantity: number;

  @IsOptional()
  @IsString()
  origin?: string;

  /** Free-text note ("Observação" in the UI). */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
