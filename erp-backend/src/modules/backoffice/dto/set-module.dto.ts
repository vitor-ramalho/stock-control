import { IsBoolean, ValidateIf } from 'class-validator';

/** `null` = "Seguir plano" (the override row is deleted). */
export class SetModuleDto {
  @ValidateIf((_, v) => v !== null)
  @IsBoolean()
  enabled: boolean | null;
}
