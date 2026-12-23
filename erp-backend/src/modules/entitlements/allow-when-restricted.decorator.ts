import { SetMetadata } from '@nestjs/common';

export const ALLOW_WHEN_RESTRICTED_KEY = 'allowWhenRestricted';

/**
 * 'always': the route keeps working for a restricted tenant (POS shift, close register, fiscal docs
 * already created). 'receivable-title': only when `:id` is a receivable title (recording money RECEIVED).
 * 'self-password': only when `:id` is the caller and the body changes nothing but `password`.
 * 'never': opts one handler out of a class-level allowance (it is restricted like any other write).
 */
export type RestrictedAllowance =
  | 'always'
  | 'receivable-title'
  | 'self-password'
  | 'never';

export const AllowWhenRestricted = (
  allowance: RestrictedAllowance = 'always',
) => SetMetadata(ALLOW_WHEN_RESTRICTED_KEY, allowance);
