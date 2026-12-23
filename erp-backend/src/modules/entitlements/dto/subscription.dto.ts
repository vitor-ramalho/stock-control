import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { SubStatus } from '../subscription-access';

export const SUB_STATUSES: SubStatus[] = [
  'trial',
  'ativo',
  'inadimplente',
  'cancelado',
];

/** PUT replaces the subscription: an absent optional field becomes null. */
export class SetSubscriptionDto {
  @IsUUID()
  planId: string;

  @IsIn(SUB_STATUSES)
  status: SubStatus;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  trialEndsAt?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(28)
  billingDay?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}

export class UpdateTenantStatusDto {
  @IsBoolean()
  isActive: boolean;

  @IsOptional()
  @IsUUID()
  planId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(90)
  trialDays?: number;
}
