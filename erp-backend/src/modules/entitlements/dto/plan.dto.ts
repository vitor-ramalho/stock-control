import { OmitType, PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MODULE_KEYS, ModuleKey } from '../module-keys';

/** null / absent = ilimitado. */
export class PlanLimitsDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  maxUsers?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxOpenCashRegisters?: number | null;
}

export class CreatePlanDto {
  @IsString()
  @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  @MaxLength(60)
  slug: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsInt()
  @Min(0)
  monthlyPriceCents: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  annualPriceCents?: number | null;

  @IsArray()
  @ArrayUnique()
  @IsIn(MODULE_KEYS, { each: true })
  modules: ModuleKey[];

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => PlanLimitsDto)
  limits?: PlanLimitsDto;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  sortOrder?: number;
}

/** slug is immutable: forbidNonWhitelisted turns an attempt into a 400. */
export class UpdatePlanDto extends PartialType(
  OmitType(CreatePlanDto, ['slug'] as const),
) {}
