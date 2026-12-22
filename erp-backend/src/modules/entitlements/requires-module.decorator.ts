import { SetMetadata } from '@nestjs/common';
import { ModuleKey } from './module-keys';

export const REQUIRES_MODULE_KEY = 'requiresModule';
export const RequiresModule = (key: ModuleKey) =>
  SetMetadata(REQUIRES_MODULE_KEY, key);
