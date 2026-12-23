import {
  IsUUID,
  IsNumber,
  IsPositive,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateStockOutDto {
  @IsUUID()
  productId: string;

  @IsNumber(
    { maxDecimalPlaces: 3 },
    { message: 'Quantidade aceita no máximo 3 casas decimais' },
  )
  @IsPositive()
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
