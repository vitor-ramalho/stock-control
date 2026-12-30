import { SetMetadata } from '@nestjs/common';
import { ModuleKey } from './module-keys';

export const REQUIRES_MODULE_KEY = 'requiresModule';
/** One key, or several = any of them enabled. */
export const RequiresModule = (key: ModuleKey | ModuleKey[]) =>
  SetMetadata(REQUIRES_MODULE_KEY, key);
