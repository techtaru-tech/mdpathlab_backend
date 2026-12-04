import { IsBoolean, IsOptional, IsString, MinLength } from 'class-validator';

export class CreateCityDto {
  @IsString()
  @MinLength(1)
  name!: string;

  @IsOptional()
  @IsString()
  slug?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  // Home collection is free here (no distance charge).
  @IsOptional()
  @IsBoolean()
  freeHomeCollection?: boolean;
}

export class UpdateCityDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  @IsOptional()
  @IsString()
  slug?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  freeHomeCollection?: boolean;
}
