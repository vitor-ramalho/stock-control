import { SetMetadata } from '@nestjs/common';

export const ALLOW_WHEN_RESTRICTED_KEY = 'allowWhenRestricted';

/**
 * 'always': the route keeps working for a restricted tenant (POS shift, close register, fiscal docs
 * already created). 'receivable-title': only when `:id` is a receivable title (recording money RECEIVED).
 */
export type RestrictedAllowance = 'always' | 'receivable-title';

export const AllowWhenRestricted = (
  allowance: RestrictedAllowance = 'always',
) => SetMetadata(ALLOW_WHEN_RESTRICTED_KEY, allowance);
