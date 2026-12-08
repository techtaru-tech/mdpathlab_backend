import { randomUUID } from 'crypto';
import { extname, join } from 'path';
import { mkdirSync } from 'fs';
import { unlink } from 'fs/promises';
import { BadRequestException, Controller, Delete, Get, Param, Put, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import type { Prisma } from '@prisma/client';
import { AdminAuthGuard } from './admin-auth.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';

/** The website pages with a picture banner at the top (web/src/components/ui-kit/PageHero / ImageBanner). */
export const PAGE_BANNER_KEYS = ['tests', 'packages', 'radiology', 'home-visit', 'lifestyle-disorders', 'about', 'blog', 'careers', 'franchise', 'contact'] as const;

const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp']);
const UPLOAD_DIR = join(process.cwd(), 'uploads', 'page-banners');
mkdirSync(UPLOAD_DIR, { recursive: true });
const storage = diskStorage({ destination: UPLOAD_DIR, filename: (_req, file, cb) => cb(null, `${randomUUID()}${extname(file.originalname).toLowerCase()}`) });

const removeFile = (url: string | undefined) => (url?.startsWith('/uploads/page-banners/') ? unlink(join(process.cwd(), url.replace(/^\//, ''))).catch(() => undefined) : undefined);

/**
 * Admin → Settings → Website Banners: replace the picture at the top of a website page. Stored as
 * SiteSetting.pageBanners { [page]: "/uploads/page-banners/…" }; a page without one shows its built-in picture.
 */
@Controller('admin/settings/page-banners')
@UseGuards(AdminAuthGuard)
export class AdminPageBannersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  private async current() {
    const s = await this.settings.getOrCreate();
    return { id: s.id, banners: ((s.pageBanners ?? {}) as Record<string, string>) };
  }

  @Get()
  async list() {
    return (await this.current()).banners;
  }

  @Put(':page')
  @UseInterceptors(FileInterceptor('image', { storage, limits: { fileSize: 5 * 1024 * 1024 } }))
  async set(@Param('page') page: string, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Choose an image');
    if (!(PAGE_BANNER_KEYS as readonly string[]).includes(page) || !ALLOWED.has(file.mimetype)) {
      await unlink(file.path).catch(() => undefined);
      throw new BadRequestException(ALLOWED.has(file.mimetype) ? 'Unknown page' : 'Image must be JPEG, PNG or WebP');
    }
    const { id, banners } = await this.current();
    const old = banners[page];
    const next = { ...banners, [page]: `/uploads/page-banners/${file.filename}` };
    await this.prisma.siteSetting.update({ where: { id }, data: { pageBanners: next as Prisma.InputJsonValue } });
    await removeFile(old);
    return next;
  }

  /** Back to the page's built-in picture. */
  @Delete(':page')
  async reset(@Param('page') page: string) {
    const { id, banners } = await this.current();
    const { [page]: old, ...rest } = banners;
    await this.prisma.siteSetting.update({ where: { id }, data: { pageBanners: rest as Prisma.InputJsonValue } });
    await removeFile(old);
    return rest;
  }
}
