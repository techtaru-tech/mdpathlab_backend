import { randomUUID } from 'crypto';
import { extname, join } from 'path';
import { mkdirSync } from 'fs';
import { unlink } from 'fs/promises';
import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsBooleanString, IsOptional, IsString, MaxLength } from 'class-validator';
import { diskStorage } from 'multer';
import { AdminAuthGuard } from './admin-auth.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { parseDay } from '../health-banners/health-banners.js';

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const UPLOAD_DIR = join(process.cwd(), 'uploads', 'home');
mkdirSync(UPLOAD_DIR, { recursive: true });
const storage = diskStorage({
  destination: UPLOAD_DIR,
  filename: (_req, file, cb) => cb(null, `${randomUUID()}${extname(file.originalname).toLowerCase()}`),
});
const removeFile = (url: string | null) => (url ? unlink(join(process.cwd(), url.replace(/^\//, ''))).catch(() => undefined) : Promise.resolve());
const HEX = /^#[0-9a-fA-F]{6}$/;

/** Multipart strings. `gradient` / `cityIds`: JSON arrays. `removeImage=true` drops the background image. */
export class HomeThemeFormDto {
  @IsOptional() @IsString() @MaxLength(60) name?: string;
  @IsOptional() @IsString() @MaxLength(200) gradient?: string;
  @IsOptional() @IsString() @MaxLength(20) textColor?: string;
  @IsOptional() @IsString() startDate?: string;
  @IsOptional() @IsString() endDate?: string;
  @IsOptional() @IsString() @MaxLength(5000) cityIds?: string;
  @IsOptional() @IsBooleanString() isActive?: string;
  @IsOptional() @IsBooleanString() removeImage?: string;
}

function parseJsonList(raw: string, field: string): string[] {
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    throw new BadRequestException(`${field} must be a JSON array`);
  }
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw new BadRequestException(`${field} must be a JSON array of strings`);
  return v as string[];
}

/** Admin → Settings → Home Header: the app Home's top background (GET /home → theme). */
@Controller('admin/home-themes')
@UseGuards(AdminAuthGuard)
export class AdminHomeThemesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  list() {
    return this.prisma.homeTheme.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
  }

  @Post()
  @UseInterceptors(FileInterceptor('image', { storage, limits: { fileSize: 5 * 1024 * 1024 } }))
  async create(@Body() dto: HomeThemeFormDto, @UploadedFile() file?: Express.Multer.File) {
    try {
      if (file && !ALLOWED_IMAGE_TYPES.has(file.mimetype)) throw new BadRequestException('Image must be JPEG, PNG or WebP');
      const name = (dto.name ?? '').trim();
      if (!name) throw new BadRequestException('Name is required');
      if (!dto.startDate || !dto.endDate) throw new BadRequestException('Start and end dates are required');
      const startDate = parseDay(dto.startDate, 'Start date');
      const endDate = parseDay(dto.endDate, 'End date');
      if (endDate < startDate) throw new BadRequestException('End date cannot be before the start date');
      return await this.prisma.homeTheme.create({
        data: {
          name,
          backgroundImageUrl: file ? `/uploads/home/${file.filename}` : null,
          gradient: this.gradient(dto.gradient),
          textColor: this.color(dto.textColor),
          startDate,
          endDate,
          cityIds: await this.cities(dto.cityIds),
          isActive: dto.isActive !== undefined ? dto.isActive === 'true' : true,
          sortOrder: await this.prisma.homeTheme.count(),
        },
      });
    } catch (e) {
      if (file) await unlink(file.path).catch(() => undefined);
      throw e;
    }
  }

  @Patch(':id')
  @UseInterceptors(FileInterceptor('image', { storage, limits: { fileSize: 5 * 1024 * 1024 } }))
  async update(@Param('id') id: string, @Body() dto: HomeThemeFormDto, @UploadedFile() file?: Express.Multer.File) {
    try {
      const existing = await this.prisma.homeTheme.findUnique({ where: { id } });
      if (!existing) throw new NotFoundException('Theme not found');
      if (file && !ALLOWED_IMAGE_TYPES.has(file.mimetype)) throw new BadRequestException('Image must be JPEG, PNG or WebP');
      const name = dto.name !== undefined ? dto.name.trim() : existing.name;
      if (!name) throw new BadRequestException('Name is required');
      const startDate = dto.startDate !== undefined ? parseDay(dto.startDate, 'Start date') : existing.startDate;
      const endDate = dto.endDate !== undefined ? parseDay(dto.endDate, 'End date') : existing.endDate;
      if (endDate < startDate) throw new BadRequestException('End date cannot be before the start date');
      const dropImage = Boolean(file) || dto.removeImage === 'true';
      const updated = await this.prisma.homeTheme.update({
        where: { id },
        data: {
          name,
          startDate,
          endDate,
          ...(file ? { backgroundImageUrl: `/uploads/home/${file.filename}` } : dto.removeImage === 'true' ? { backgroundImageUrl: null } : {}),
          ...(dto.gradient !== undefined ? { gradient: this.gradient(dto.gradient) } : {}),
          ...(dto.textColor !== undefined ? { textColor: this.color(dto.textColor) } : {}),
          ...(dto.cityIds !== undefined ? { cityIds: await this.cities(dto.cityIds) } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive === 'true' } : {}),
        },
      });
      if (dropImage) await removeFile(existing.backgroundImageUrl);
      return updated;
    } catch (e) {
      if (file) await unlink(file.path).catch(() => undefined);
      throw e;
    }
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    const existing = await this.prisma.homeTheme.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Theme not found');
    await this.prisma.homeTheme.delete({ where: { id } });
    await removeFile(existing.backgroundImageUrl);
    return { ok: true };
  }

  private gradient(raw?: string): string[] {
    if (!raw) return [];
    const list = parseJsonList(raw, 'gradient').map((c) => c.trim()).filter(Boolean);
    if (list.length > 3) throw new BadRequestException('Up to 3 gradient colours');
    if (list.some((c) => !HEX.test(c))) throw new BadRequestException('Colours must look like #RRGGBB');
    return list.map((c) => c.toUpperCase());
  }

  private color(raw?: string): string | null {
    const c = (raw ?? '').trim();
    if (!c) return null;
    if (!HEX.test(c)) throw new BadRequestException('Text colour must look like #RRGGBB');
    return c.toUpperCase();
  }

  private async cities(raw?: string): Promise<string[]> {
    if (!raw) return [];
    const ids = [...new Set(parseJsonList(raw, 'cityIds'))];
    if (ids.length && (await this.prisma.city.count({ where: { id: { in: ids } } })) !== ids.length) throw new BadRequestException('One or more cities do not exist');
    return ids;
  }
}
