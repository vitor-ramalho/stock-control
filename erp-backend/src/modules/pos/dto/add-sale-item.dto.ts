import { IsUUID, IsNumber, IsPositive } from 'class-validator';

export class AddSaleItemDto {
  @IsUUID()
  productId: string;

  @IsNumber(
    { maxDecimalPlaces: 3 },
    { message: 'Quantidade aceita no máximo 3 casas decimais' },
  )
  @IsPositive()
  quantity: number;
}
