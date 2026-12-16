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
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';
import { diskStorage } from 'multer';
import { AdminAuthGuard } from './admin-auth.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { parseDay } from '../health-banners/health-banners.js';

export const SEASONAL_LIMITS = { title: 30, cardTitle: 12, cardSubtitle: 12, maxItems: 10 } as const;

const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/webp', 'image/jpeg']);
const UPLOAD_DIR = join(process.cwd(), 'uploads', 'seasonal');
mkdirSync(UPLOAD_DIR, { recursive: true });
const storage = diskStorage({
  destination: UPLOAD_DIR,
  filename: (_req, file, cb) => cb(null, `${randomUUID()}${extname(file.originalname).toLowerCase()}`),
});
const removeFile = (url: string | null) => (url ? unlink(join(process.cwd(), url.replace(/^\//, ''))).catch(() => undefined) : Promise.resolve());

class SeasonalItemDto {
  @IsString() packageId!: string;
  @IsOptional() @IsString() @MaxLength(SEASONAL_LIMITS.cardTitle) cardTitle?: string | null;
  @IsOptional() @IsString() @MaxLength(SEASONAL_LIMITS.cardSubtitle) cardSubtitle?: string | null;
}

export class SeasonalSectionDto {
  @IsOptional() @IsString() @MaxLength(SEASONAL_LIMITS.title) title?: string;
  @IsOptional() @IsString() startDate?: string;
  @IsOptional() @IsString() endDate?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsString({ each: true }) cityIds?: string[];
  @IsOptional() @IsBoolean() isActive?: boolean;
  /** The cards in order. Replaces the list; a package kept keeps its card image. */
  @IsOptional() @IsArray() @ArrayMaxSize(SEASONAL_LIMITS.maxItems) @ValidateNested({ each: true }) @Type(() => SeasonalItemDto) items?: SeasonalItemDto[];
}

const WITH_ITEMS = { items: { orderBy: { sortOrder: 'asc' as const }, include: { package: { select: { id: true, name: true, slug: true, imageUrl: true, status: true } } } } };

/** Admin → Settings → Seasonal Packages: the titled package row at the top of the app's Home (GET /home → seasonalPackages). */
@Controller('admin/seasonal-sections')
@UseGuards(AdminAuthGuard)
export class AdminSeasonalSectionsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  list() {
    return this.prisma.seasonalSection.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], include: WITH_ITEMS });
  }

  @Post()
  async create(@Body() dto: SeasonalSectionDto) {
    const title = (dto.title ?? '').trim();
    if (!title) throw new BadRequestException('Title is required');
    if (!dto.startDate || !dto.endDate) throw new BadRequestException('Start and end dates are required');
    const startDate = parseDay(dto.startDate, 'Start date');
    const endDate = parseDay(dto.endDate, 'End date');
    if (endDate < startDate) throw new BadRequestException('End date cannot be before the start date');
    const items = await this.checkItems(dto.items ?? []);
    const cityIds = await this.checkCities(dto.cityIds ?? []);
    return this.prisma.seasonalSection.create({
      data: {
        title,
        startDate,
        endDate,
        cityIds,
        isActive: dto.isActive ?? true,
        sortOrder: await this.prisma.seasonalSection.count(),
        items: { create: items.map((i, n) => ({ packageId: i.packageId, cardTitle: i.cardTitle, cardSubtitle: i.cardSubtitle, sortOrder: n })) },
      },
      include: WITH_ITEMS,
    });
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() dto: SeasonalSectionDto) {
    const existing = await this.prisma.seasonalSection.findUnique({ where: { id }, include: { items: true } });
    if (!existing) throw new NotFoundException('Section not found');
    const title = dto.title !== undefined ? dto.title.trim() : existing.title;
    if (!title) throw new BadRequestException('Title is required');
    const startDate = dto.startDate !== undefined ? parseDay(dto.startDate, 'Start date') : existing.startDate;
    const endDate = dto.endDate !== undefined ? parseDay(dto.endDate, 'End date') : existing.endDate;
    if (endDate < startDate) throw new BadRequestException('End date cannot be before the start date');
    const cityIds = dto.cityIds !== undefined ? await this.checkCities(dto.cityIds) : existing.cityIds;
    const items = dto.items !== undefined ? await this.checkItems(dto.items) : null;

    const dropped = items ? existing.items.filter((e) => !items.some((i) => i.packageId === e.packageId)) : [];
    await this.prisma.$transaction(async (tx) => {
      await tx.seasonalSection.update({ where: { id }, data: { title, startDate, endDate, cityIds, ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}) } });
      if (items) {
        if (dropped.length) await tx.seasonalSectionItem.deleteMany({ where: { id: { in: dropped.map((d) => d.id) } } });
        for (const [n, i] of items.entries()) {
          await tx.seasonalSectionItem.upsert({
            where: { sectionId_packageId: { sectionId: id, packageId: i.packageId } },
            create: { sectionId: id, packageId: i.packageId, cardTitle: i.cardTitle, cardSubtitle: i.cardSubtitle, sortOrder: n },
            update: { cardTitle: i.cardTitle, cardSubtitle: i.cardSubtitle, sortOrder: n },
          });
        }
      }
    });
    for (const d of dropped) await removeFile(d.imageUrl);
    return this.prisma.seasonalSection.findUnique({ where: { id }, include: WITH_ITEMS });
  }

  /** The card's picture for one package in the section (transparent PNG, ~200x200). */
  @Post(':id/items/:packageId/image')
  @UseInterceptors(FileInterceptor('image', { storage, limits: { fileSize: 2 * 1024 * 1024 } }))
  async setImage(@Param('id') id: string, @Param('packageId') packageId: string, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Image is required');
    try {
      if (!ALLOWED_IMAGE_TYPES.has(file.mimetype)) throw new BadRequestException('Image must be PNG, WebP or JPEG');
      const item = await this.prisma.seasonalSectionItem.findUnique({ where: { sectionId_packageId: { sectionId: id, packageId } } });
      if (!item) throw new NotFoundException('That package is not in this section');
      const updated = await this.prisma.seasonalSectionItem.update({ where: { id: item.id }, data: { imageUrl: `/uploads/seasonal/${file.filename}` } });
      await removeFile(item.imageUrl);
      return updated;
    } catch (e) {
      await unlink(file.path).catch(() => undefined);
      throw e;
    }
  }

  /** Back to the package's own image. */
  @Delete(':id/items/:packageId/image')
  async clearImage(@Param('id') id: string, @Param('packageId') packageId: string) {
    const item = await this.prisma.seasonalSectionItem.findUnique({ where: { sectionId_packageId: { sectionId: id, packageId } } });
    if (!item) throw new NotFoundException('That package is not in this section');
    await this.prisma.seasonalSectionItem.update({ where: { id: item.id }, data: { imageUrl: null } });
    await removeFile(item.imageUrl);
    return { ok: true };
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    const existing = await this.prisma.seasonalSection.findUnique({ where: { id }, include: { items: true } });
    if (!existing) throw new NotFoundException('Section not found');
    await this.prisma.seasonalSection.delete({ where: { id } });
    for (const i of existing.items) await removeFile(i.imageUrl);
    return { ok: true };
  }

  private async checkItems(items: SeasonalItemDto[]) {
    const ids = items.map((i) => i.packageId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('A package is listed twice');
    if (ids.length) {
      const found = await this.prisma.package.count({ where: { id: { in: ids } } });
      if (found !== ids.length) throw new BadRequestException('One or more packages do not exist');
    }
    return items.map((i) => ({ packageId: i.packageId, cardTitle: i.cardTitle?.trim() || null, cardSubtitle: i.cardSubtitle?.trim() || null }));
  }

  private async checkCities(cityIds: string[]) {
    const unique = [...new Set(cityIds)];
    if (unique.length && (await this.prisma.city.count({ where: { id: { in: unique } } })) !== unique.length) {
      throw new BadRequestException('One or more cities do not exist');
    }
    return unique;
  }
}
