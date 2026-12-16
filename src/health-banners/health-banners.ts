import { BadRequestException } from '@nestjs/common';
import type { HealthBannerLinkType, Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service.js';

export const HEALTH_BANNER_LINK_TYPES = ['PACKAGE', 'TEST', 'CATEGORY', 'PACKAGES', 'URL', 'NONE'] as const;

/** Today's date in India as a UTC-midnight Date — how the DATE columns compare. */
export function indiaToday(now = new Date()): Date {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now); // YYYY-MM-DD
  return new Date(`${ymd}T00:00:00.000Z`);
}

/** The banners live today: active, today within startDate–endDate (both days included), and for this city
 * (a banner with no cities is for every city; with no cityId only those show). */
export function liveHealthBannersWhere(cityId?: string, now = new Date()): Prisma.HealthBannerWhereInput {
  const today = indiaToday(now);
  return {
    isActive: true,
    startDate: { lte: today },
    endDate: { gte: today },
    OR: [{ cityIds: { isEmpty: true } }, ...(cityId ? [{ cityIds: { has: cityId } }] : [])],
  };
}

/** Parses YYYY-MM-DD into the UTC-midnight Date a DATE column stores. */
export function parseDay(value: string, field: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException(`${field} must be a date (YYYY-MM-DD)`);
  const d = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw new BadRequestException(`${field} is not a valid date`);
  return d;
}

/** Checks the link points at something that exists; returns the value to store (null when the type takes none). */
export async function resolveHealthBannerLink(
  prisma: PrismaService,
  linkType: HealthBannerLinkType,
  raw: string | null | undefined,
): Promise<string | null> {
  const value = (raw ?? '').trim();
  if (linkType === 'PACKAGES' || linkType === 'NONE') return null;
  if (!value) throw new BadRequestException('Link value is required for this link type');
  switch (linkType) {
    case 'PACKAGE': {
      const p = await prisma.package.findUnique({ where: { slug: value }, select: { id: true } });
      if (!p) throw new BadRequestException(`No package with slug "${value}"`);
      return value;
    }
    case 'TEST': {
      const [profile, parameter, radiology] = await Promise.all([
        prisma.profile.findUnique({ where: { slug: value }, select: { id: true } }),
        prisma.parameter.findUnique({ where: { slug: value }, select: { id: true } }),
        prisma.radiologyTest.findUnique({ where: { slug: value }, select: { id: true } }),
      ]);
      if (!profile && !parameter && !radiology) throw new BadRequestException(`No test with slug "${value}"`);
      return value;
    }
    case 'CATEGORY': {
      const c = await prisma.category.findUnique({ where: { id: value }, select: { id: true } });
      if (!c) throw new BadRequestException('That category does not exist');
      return value;
    }
    case 'URL': {
      let u: URL;
      try {
        u = new URL(value);
      } catch {
        throw new BadRequestException('Link must be a valid URL');
      }
      if (u.protocol !== 'https:') throw new BadRequestException('Link must start with https://');
      return value;
    }
  }
}
