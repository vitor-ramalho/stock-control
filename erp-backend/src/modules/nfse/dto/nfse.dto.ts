import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
  Max,
} from 'class-validator';
import { FiscalEnvironment } from '../../fiscal-config/enums/fiscal.enums';

export class EstablishmentQueryDto {
  @IsOptional()
  @IsUUID()
  establishmentId?: string;
}

export class EmitNfseDto {
  @IsOptional()
  @IsUUID()
  establishmentId?: string;
}

export class CancelNfseDto {
  @IsInt()
  @IsIn([1, 2, 9])
  motivo: 1 | 2 | 9;

  @IsString()
  @MinLength(15)
  @MaxLength(255)
  justificativa: string;
}

export class UpsertNfseConfigDto {
  @IsOptional()
  @IsUUID()
  establishmentId?: string;

  @IsOptional()
  @IsEnum(FiscalEnvironment)
  environment?: FiscalEnvironment;

  @IsOptional()
  @Matches(/^\d{1,15}$/, {
    message: 'municipalRegistration deve conter apenas dígitos',
  })
  municipalRegistration?: string;

  @IsOptional()
  @Matches(/^\d{6}$/, { message: 'defaultCTribNac deve ter 6 dígitos' })
  defaultCTribNac?: string;

  @IsOptional()
  @Matches(/^\d{9}$/, { message: 'defaultCNbs deve ter 9 dígitos' })
  defaultCNbs?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  defaultServiceDescription?: string;

  @IsOptional()
  @IsInt()
  @IsIn([1, 2, 3])
  opSimpNac?: number;

  @IsOptional()
  @IsInt()
  @IsIn([1, 2, 3])
  regApTribSN?: number;

  @IsOptional()
  @IsBoolean()
  issRetido?: boolean;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(5)
  aliquotaIss?: number;

  @IsOptional()
  @Matches(/^\d{1,5}$/, { message: 'dpsSerie deve ter de 1 a 5 dígitos' })
  dpsSerie?: string;
}
