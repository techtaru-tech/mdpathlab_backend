import { Type } from 'class-transformer';
import { IsInt, IsNumber, IsOptional, Max, Min, ValidateIf } from 'class-validator';

// Bank account, withdrawal amount, decline reason, UTR, adjustment and list query are the same as the doctor payouts.
export { AdjustmentDto, MarkPaidDto, RequestWithdrawalDto, SaveBankAccountDto, WithdrawalDecisionDto, WithdrawalListQueryDto } from '../payouts/dto/payouts.dto.js';

/** A commission % (0–50, up to 2 decimals); null clears an own rate so the default applies. */
export class SetPhleboRateDto {
  @ValidateIf((o: SetPhleboRateDto) => o.ratePercent !== null)
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(50)
  ratePercent!: number | null;
}

export class PhleboCommissionSettingsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(90)
  holdDays?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  minWithdrawalRupees?: number;
}
