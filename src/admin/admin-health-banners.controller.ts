import { randomUUID } from 'crypto';
import { extname, join } from 'path';
import { mkdirSync } from 'fs';
import { unlink } from 'fs/promises';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ArrayMaxSize, IsArray, IsBooleanString, IsIn, IsNumberString, IsOptional, IsString, MaxLength } from 'class-validator';
import type { HealthBannerLinkType } from '@prisma/client';
import { diskStorage } from 'multer';
import { AdminAuthGuard } from './admin-auth.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { HEALTH_BANNER_LINK_TYPES, parseDay, resolveHealthBannerLink } from '../health-banners/health-banners.js';

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const UPLOAD_DIR = join(process.cwd(), 'uploads', 'health-banners');
mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = diskStorage({
  destination: UPLOAD_DIR,
  filename: (_req, file, cb) => cb(null, `${randomUUID()}${extname(file.originalname).toLowerCase()}`),
});

/** Fields arrive as strings over multipart/form-data. `cityIds` is a JSON array of City ids ("[]" = every city). */
export class HealthBannerFormDto {
  @IsOptional() @IsString() @MaxLength(120) title?: string;
  @IsOptional() @IsIn(HEALTH_BANNER_LINK_TYPES) linkType?: HealthBannerLinkType;
  @IsOptional() @IsString() @MaxLength(500) linkValue?: string;
  @IsOptional() @IsString() startDate?: string;
  @IsOptional() @IsString() endDate?: string;
  @IsOptional() @IsString() @MaxLength(5000) cityIds?: string;
  @IsOptional() @IsNumberString() sortOrder?: string;
  @IsOptional() @IsBooleanString() isActive?: string;
}

export class ReorderHealthBannersDto {
  @IsArray() @ArrayMaxSize(500) @IsString({ each: true }) ids!: string[];
}

const removeFile = (url: string) => unlink(join(process.cwd(), url.replace(/^\//, ''))).catch(() => undefined);

/** Admin → Settings → Health Banners: the seasonal slider on the customer app's Home (GET /home → healthBanners). */
@Controller('admin/health-banners')
@UseGuards(AdminAuthGuard)
export class AdminHealthBannersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  list() {
    return this.prisma.healthBanner.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
  }

  @Post()
  @UseInterceptors(FileInterceptor('image', { storage, limits: { fileSize: 5 * 1024 * 1024 } }))
  async create(@Body() dto: HealthBannerFormDto, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Banner image is required');
    try {
      await this.checkImage(file);
      const title = (dto.title ?? '').trim();
      if (!title) throw new BadRequestException('Title is required');
      if (!dto.startDate || !dto.endDate) throw new BadRequestException('Start and end dates are required');
      const startDate = parseDay(dto.startDate, 'Start date');
      const endDate = parseDay(dto.endDate, 'End date');
      if (endDate < startDate) throw new BadRequestException('End date cannot be before the start date');
      const linkType = dto.linkType ?? 'NONE';
      const linkValue = await resolveHealthBannerLink(this.prisma, linkType, dto.linkValue);
      const cityIds = await this.parseCities(dto.cityIds);
      const sortOrder = dto.sortOrder !== undefined ? Number(dto.sortOrder) : await this.prisma.healthBanner.count();
      return await this.prisma.healthBanner.create({
        data: {
          imageUrl: `/uploads/health-banners/${file.filename}`,
          title,
          linkType,
          linkValue,
          startDate,
          endDate,
          cityIds,
          sortOrder,
          isActive: dto.isActive !== undefined ? dto.isActive === 'true' : true,
        },
      });
    } catch (e) {
      await unlink(file.path).catch(() => undefined);
      throw e;
    }
  }

  @Patch(':id')
  @UseInterceptors(FileInterceptor('image', { storage, limits: { fileSize: 5 * 1024 * 1024 } }))
  async update(@Param('id') id: string, @Body() dto: HealthBannerFormDto, @UploadedFile() file?: Express.Multer.File) {
    try {
      const existing = await this.prisma.healthBanner.findUnique({ where: { id } });
      if (!existing) throw new NotFoundException('Banner not found');
      if (file) await this.checkImage(file);
      const title = dto.title !== undefined ? dto.title.trim() : existing.title;
      if (!title) throw new BadRequestException('Title is required');
      const startDate = dto.startDate !== undefined ? parseDay(dto.startDate, 'Start date') : existing.startDate;
      const endDate = dto.endDate !== undefined ? parseDay(dto.endDate, 'End date') : existing.endDate;
      if (endDate < startDate) throw new BadRequestException('End date cannot be before the start date');
      const linkType = dto.linkType ?? existing.linkType;
      const linkValue =
        dto.linkType !== undefined || dto.linkValue !== undefined
          ? await resolveHealthBannerLink(this.prisma, linkType, dto.linkValue !== undefined ? dto.linkValue : existing.linkValue)
          : existing.linkValue;
      const updated = await this.prisma.healthBanner.update({
        where: { id },
        data: {
          title,
          startDate,
          endDate,
          linkType,
          linkValue,
          ...(file ? { imageUrl: `/uploads/health-banners/${file.filename}` } : {}),
          ...(dto.cityIds !== undefined ? { cityIds: await this.parseCities(dto.cityIds) } : {}),
          ...(dto.sortOrder !== undefined ? { sortOrder: Number(dto.sortOrder) } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive === 'true' } : {}),
        },
      });
      if (file) await removeFile(existing.imageUrl);
      return updated;
    } catch (e) {
      if (file) await unlink(file.path).catch(() => undefined);
      throw e;
    }
  }

  /** Saves the slider order: `ids` in the order they should show. */
  @Post('reorder')
  async reorder(@Body() dto: ReorderHealthBannersDto) {
    await this.prisma.$transaction(dto.ids.map((id, i) => this.prisma.healthBanner.updateMany({ where: { id }, data: { sortOrder: i } })));
    return this.list();
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    const existing = await this.prisma.healthBanner.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Banner not found');
    await this.prisma.healthBanner.delete({ where: { id } });
    await removeFile(existing.imageUrl);
    return { ok: true };
  }

  private async checkImage(file: Express.Multer.File) {
    if (!ALLOWED_IMAGE_TYPES.has(file.mimetype)) throw new BadRequestException('Image must be JPEG, PNG or WebP');
  }

  private async parseCities(raw?: string): Promise<string[]> {
    if (!raw) return [];
    let ids: unknown;
    try {
      ids = JSON.parse(raw);
    } catch {
      throw new BadRequestException('cityIds must be a JSON array');
    }
    if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string')) throw new BadRequestException('cityIds must be a JSON array of ids');
    const unique = [...new Set(ids as string[])];
    if (unique.length === 0) return [];
    const found = await this.prisma.city.count({ where: { id: { in: unique } } });
    if (found !== unique.length) throw new BadRequestException('One or more cities do not exist');
    return unique;
  }
}
