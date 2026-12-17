import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export class ClaimReferralDto {
  @IsString()
  @MaxLength(20)
  code!: string;

  @IsOptional()
  @IsIn(['LINK', 'QR', 'CODE_ENTRY'])
  source?: 'LINK' | 'QR' | 'CODE_ENTRY';

  // When the link was first opened in this browser — informational only, never trusted.
  @IsOptional()
  @IsISO8601()
  capturedAt?: string;
}

export class AdminReasonDto {
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  reason!: string;
}

export class AdminAssignReferralDto extends AdminReasonDto {
  @IsString()
  @MaxLength(40)
  partnerId!: string;
}

export class FindPatientQueryDto {
  @Matches(/^[6-9]\d{9}$/, { message: 'phone must be a valid 10-digit Indian mobile number' })
  phone!: string;
}

export class PageQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  page?: number;

  @IsOptional()
  @IsIn(['BOUND', 'ALREADY_REFERRED', 'EXISTING_CUSTOMER', 'SELF_REFERRAL', 'PARTNER_NOT_ACTIVE', 'INVALID_CODE'])
  outcome?: 'BOUND' | 'ALREADY_REFERRED' | 'EXISTING_CUSTOMER' | 'SELF_REFERRAL' | 'PARTNER_NOT_ACTIVE' | 'INVALID_CODE';
}

/** Admin / lab: turn a QR- or link-referred patient's referral on or off. */
export class SetReferralEnabledDto {
  @IsBoolean()
  enabled!: boolean;
}

/** The /r/:code page on a phone, just before it opens the store. */
export class ReferralClickDto {
  @IsOptional()
  @IsIn(['LINK', 'QR'])
  source?: 'LINK' | 'QR';

  @IsIn(['android', 'ios'])
  platform!: 'android' | 'ios';
}

/** The app, right after the first login: whatever it found (Play install referrer string / iOS clipboard text). */
export class ClaimInstallDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  installReferrer?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  clipboard?: string;

  @IsOptional()
  @IsIn(['android', 'ios'])
  platform?: 'android' | 'ios';
}
