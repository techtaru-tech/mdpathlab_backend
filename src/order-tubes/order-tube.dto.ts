import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { TUBE_TYPES } from './tubes.js';

export class CreateOrderTubeDto {
  @IsString() @IsIn([...TUBE_TYPES], { message: `tubeType must be one of: ${TUBE_TYPES.join(', ')}` }) tubeType!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10) quantity?: number;
  @IsOptional() @IsString() @MaxLength(100) label?: string | null;
  @IsOptional() @IsBoolean() collected?: boolean;
  @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) orderItemIds!: string[];
}

export class UpdateOrderTubeDto {
  @IsOptional() @IsString() @IsIn([...TUBE_TYPES], { message: `tubeType must be one of: ${TUBE_TYPES.join(', ')}` }) tubeType?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10) quantity?: number;
  @IsOptional() @IsString() @MaxLength(100) label?: string | null;
  @IsOptional() @IsBoolean() collected?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) orderItemIds?: string[];
}
