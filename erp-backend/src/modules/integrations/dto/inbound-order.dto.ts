import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEmail,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class CreateKeyDto {
  @IsString()
  @MaxLength(100)
  name: string;
}

class InboundClientDto {
  @IsString() @MaxLength(150) name: string;
  @IsString() @MaxLength(30) phone: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(20) document?: string;
}

class InboundItemDto {
  @IsString() @MaxLength(200) description: string;
  @IsNumber() @Min(0.001) quantity: number;
  @IsNumber() @Min(0) unitPrice: number;
}

export class InboundOrderDto {
  @Matches(/^agendador:[\w-]{1,100}$/) externalRef: string;
  @ValidateNested() @Type(() => InboundClientDto) client: InboundClientDto;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => InboundItemDto)
  items: InboundItemDto[];
  @IsOptional() @IsDateString() scheduledAt?: string;
  @IsOptional() @IsString() @MaxLength(150) professionalName?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}
