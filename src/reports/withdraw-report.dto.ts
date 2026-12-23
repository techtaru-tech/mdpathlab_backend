import { IsString, MaxLength, MinLength } from 'class-validator';

export class WithdrawReportDto {
  /** Why the report is being taken back — kept on the booking timeline. */
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason!: string;
}
