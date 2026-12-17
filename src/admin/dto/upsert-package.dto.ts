import { ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { CityPriceDto } from './city-price.dto.js';

class PackageItemDto {
  @IsIn(['PARAMETER', 'PROFILE'])
  itemType!: 'PARAMETER' | 'PROFILE';

  @IsString()
  @MinLength(1)
  itemId!: string;
}

export class UpsertPackageDto {
  // Absolute URL, or a path under /uploads. Shown on the customer app's Home screen.
  @IsOptional()
  @IsString()
  imageUrl?: string;

  @IsString()
  @MinLength(1)
  name!: string;

  @IsOptional()
  @IsString()
  slug?: string;

  @IsOptional()
  @IsString()
  subtitle?: string;

  @IsOptional()
  @IsString()
  categoryId?: string;

  @IsInt()
  @Min(0)
  mrp!: number;

  @IsInt()
  @Min(0)
  price!: number;

  @IsInt()
  @Min(0)
  reportTimeHours!: number;

  @IsOptional()
  @IsBoolean()
  fastingRequired?: boolean;

  @ValidateIf((dto: UpsertPackageDto) => Boolean(dto.fastingRequired))
  @IsInt()
  @Min(0)
  fastingHours?: number;

  @IsOptional()
  @IsString()
  bestFor?: string;

  @IsOptional()
  @IsString()
  badge?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  highlights?: string[];

  @IsOptional()
  @IsBoolean()
  isFeatured?: boolean;

  // "N parameters" shown on the website / app. null (or left out on create) = counted from the included tests.
  @IsOptional()
  @ValidateIf((_dto, value) => value !== null)
  @IsInt()
  @Min(1)
  displayParameterCount?: number | null;

  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE'])
  status?: 'ACTIVE' | 'INACTIVE';

  // Included items — reuses the existing PackageItem PARAMETER|PROFILE polymorphism, never a
  // parallel relationship.
  @IsOptional()
  @IsArray()
  @ArrayUnique((item: PackageItemDto) => `${item.itemType}:${item.itemId}`)
  @ValidateNested({ each: true })
  @Type(() => PackageItemDto)
  items?: PackageItemDto[];

  // City-wise price overrides — a city not listed here just uses mrp/price above.
  @IsOptional()
  @IsArray()
  @ArrayUnique((cp: CityPriceDto) => cp.cityId)
  @ValidateNested({ each: true })
  @Type(() => CityPriceDto)
  cityPrices?: CityPriceDto[];
  // Sample tubes, e.g. [{ tubeType: "EDTA", quantity: 1 }] — checked and merged by parseTubesInput().
  @IsOptional()
  @IsArray()
  tubes?: { tubeType: string; quantity: number }[];
}
