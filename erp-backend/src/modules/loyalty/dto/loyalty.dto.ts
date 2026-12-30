import { OmitType } from '@nestjs/mapped-types';
import { Transform, Type } from 'class-transformer';
import {
  Equals,
  IsBoolean,
  IsHexColor,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  NotEquals,
  ValidateIf,
} from 'class-validator';
import type { RedeemMode, RuleType } from '../loyalty-rules';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const emptyToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? null : trim({ value });

export class UpsertProgramDto {
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(60) name: string;

  // Q5: an https URL (Google needs a public image); upload is out of v1.
  @Transform(emptyToNull)
  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(500)
  logoUrl?: string | null;

  @IsHexColor() @MaxLength(7) @MinLength(7) color: string;

  @IsIn(['per_visit', 'per_amount']) ruleType: RuleType;

  @ValidateIf((o: UpsertProgramDto) => o.ruleType === 'per_amount')
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  amountPerPointCents?: number | null;

  @Type(() => Number) @IsInt() @Min(1) @Max(1000) goal: number;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  rewardDescription: string;

  @IsIn(['reset', 'subtract']) redeemMode: RedeemMode;

  @ValidateIf((o: UpsertProgramDto) => o.lat != null || o.lng != null)
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number | null;

  @ValidateIf((o: UpsertProgramDto) => o.lat != null || o.lng != null)
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(10)
  @Max(1000)
  radiusM?: number;

  /** v1.3: one QR credit per card per cooldown (default 12 h). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(720)
  cooldownHours?: number;

  /** v1.3: scans must come from within radius + 200 m (effective only with lat/lng). */
  @IsOptional() @IsBoolean() locationCheck?: boolean;

  @Transform(emptyToNull)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  relevantText?: string | null;

  @Transform(emptyToNull)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  contactText?: string | null;

  @Transform(emptyToNull)
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  termsText?: string | null;
}

/** requestId: client-generated per tap, so a double tap or a retry credits once (R4). */
export class CreditDto {
  @IsUUID() requestId: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000_000)
  amountCents?: number;
}

export class RedeemDto {
  @IsUUID() requestId: string;
}

export class AdjustDto {
  @IsUUID() requestId: string;

  @Type(() => Number)
  @IsInt()
  @NotEquals(0)
  @Min(-10_000)
  @Max(10_000)
  points: number;

  @Transform(trim) @IsString() @MinLength(3) @MaxLength(200) reason: string;
}

export class SearchCardsQuery {
  @Transform(trim) @IsOptional() @IsString() @MaxLength(80) q?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}

export class EnrollDto {
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(80) name: string;
  @IsString() @MaxLength(30) phone: string;
  @IsBoolean()
  @Equals(true, { message: 'É preciso aceitar o uso dos dados' })
  consent: boolean;
}

/** Backoffice body (CONTRACT backoffice v1.3): the program fields without the panel texts. */
export class InternalProgramDto extends OmitType(UpsertProgramDto, [
  'relevantText',
  'contactText',
  'termsText',
] as const) {}

/** v1.3 printed-QR scan. Identity: card cookie, else phone (+ name/consent to enroll). */
export class ScanDto {
  @IsString() @MinLength(16) @MaxLength(64) qrKey: string;

  @IsOptional() @IsString() @MaxLength(30) phone?: string;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name?: string;

  @IsOptional() @IsBoolean() consent?: boolean;

  @ValidateIf((o: ScanDto) => o.lat != null || o.lng != null)
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number;

  @ValidateIf((o: ScanDto) => o.lat != null || o.lng != null)
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng?: number;
}

export class SelfRedeemDto {
  @IsUUID() requestId: string;
}
