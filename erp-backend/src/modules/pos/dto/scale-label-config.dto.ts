import { IsBoolean, IsIn, IsOptional, ValidateIf } from 'class-validator';

/** PUT body: a config, or { disabled: true } to turn label reading off. */
export class ScaleLabelConfigDto {
  @IsOptional()
  @IsBoolean()
  disabled?: boolean;

  @ValidateIf((o: ScaleLabelConfigDto) => !o.disabled)
  @IsIn([4, 5, 6])
  codeLength?: 4 | 5 | 6;

  @ValidateIf((o: ScaleLabelConfigDto) => !o.disabled)
  @IsIn(['price', 'weight'])
  valueType?: 'price' | 'weight';
}
