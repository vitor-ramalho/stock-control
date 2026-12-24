import { Type } from 'class-transformer';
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
import { TENANT_STATUSES, TenantStatus } from '../tenant-status';

export class ListTenantsQuery {
  @IsOptional()
  @IsIn(TENANT_STATUSES)
  status?: TenantStatus;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 20;
}

/** Optional: without planId the tenant's current plan (Essencial from signup) starts the trial. */
export class ApproveTenantDto {
  @IsOptional()
  @IsUUID()
  planId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(90)
  trialDays?: number;
}

export class SuspendTenantDto {
  @IsString({ message: 'Informe o motivo da suspensão' })
  @Matches(/\S/, { message: 'Informe o motivo da suspensão' })
  @MaxLength(500, { message: 'O motivo deve ter no máximo 500 caracteres' })
  reason: string;
}

/** Same body as PATCH /backoffice/tenants/:id/users/:userId/status. */
export class UserStatusDto {
  @IsBoolean()
  isActive: boolean;
}
