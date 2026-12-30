import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

class LoyaltyCustomerDto {
  @IsString() @MaxLength(150) name: string;

  /** CONTRACT §2: E.164 BR, required. */
  @Matches(/^\+55\d{10,11}$/, {
    message: 'phone deve estar em E.164 BR (+55…)',
  })
  phone: string;
}

/** CONTRACT v1 §2 (Agendador → Caixa). */
export class InboundLoyaltyEventDto {
  @IsString() @MaxLength(160) @Matches(/^\S+$/) externalRef: string;
  @IsIn(['credit', 'reversal']) type: 'credit' | 'reversal';
  @IsISO8601() occurredAt: string;
  @ValidateNested()
  @Type(() => LoyaltyCustomerDto)
  customer: LoyaltyCustomerDto;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000) amountCents?: number;
}
