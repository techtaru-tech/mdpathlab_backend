import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateSampleDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  tubeType?: string;

  // The app's +/- counter may send a number (2) — kept as text ("2") like a typed value.
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'number' && Number.isFinite(value) ? String(value) : value))
  @IsString()
  @MaxLength(50)
  quantity?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  label?: string;

  @IsOptional()
  @IsBoolean()
  collected?: boolean;
}
