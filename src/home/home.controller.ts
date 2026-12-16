import { categoryImageUrl } from '../common/category-image.js';
import { Controller, Get, Header, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { CatalogueService } from '../catalogue/catalogue.service.js';
import { CouponsService } from '../coupons/coupons.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { liveHealthBannersWhere } from '../health-banners/health-banners.js';
import type { Prisma } from '@prisma/client';

// How many entries each Home section returns. The app renders whatever it gets, so these are the
// single place the numbers are decided.
export const HOME_LIMITS = { banners: 5, healthBanners: 10, categories: 16, popularPackages: 8, popularTests: 8, radiology: 8, offers: 5 } as const;

type ItemType = 'PARAMETER' | 'PROFILE' | 'PACKAGE' | 'RADIOLOGY';

// One aggregate call for the customer app's Home screen — everything visible on Home comes from
// this response. Public/unauthenticated; `upcomingBooking` stays out (the app calls GET /orders).
// Every entry carries `id`, `title` and an absolute `imageUrl` (never null — falls back to a
// placeholder when no image has been set yet, so the app never has to guess a local icon).
@Controller('home')
export class HomeController {
  constructor(
    private readonly catalogue: CatalogueService,
    private readonly coupons: CouponsService,
    private readonly prisma: PrismaService,
  ) {}

  // `lat`/`lng` are accepted so the app can send them, but ranking is city-wide ("most booked" in
  // the selected city's catalogue) — resolving cityId client-side is enough; they are not used yet.
  @Get()
  @Header('Cache-Control', 'public, max-age=60')
  async get(
    @Req() req: Request,
    @Query('cityId') cityId?: string,
    @Query('lat') _lat?: string,
    @Query('lng') _lng?: string,
  ) {
    const base = (process.env.PUBLIC_API_URL ?? `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
    const placeholder = process.env.HOME_PLACEHOLDER_IMAGE_URL ?? `${base}/uploads/placeholder.png`;
    const img = (url?: string | null) => (!url ? placeholder : /^https?:\/\//i.test(url) ? url : `${base}${url.startsWith('/') ? '' : '/'}${url}`);

    const [serviceClosed, banners, healthBanners, seasonal, theme, categories, tests, packages, radiology, coupons, bookingCounts] = await Promise.all([
      this.catalogue.isCityClosed(cityId),
      this.prisma.appBanner.findMany({ where: { status: 'ACTIVE' }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }], take: HOME_LIMITS.banners }),
      this.prisma.healthBanner.findMany({
        where: liveHealthBannersWhere(cityId),
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        take: HOME_LIMITS.healthBanners,
      }),
      // Same live rules as health banners: active, today within the season, this city (or every city).
      this.prisma.seasonalSection.findFirst({
        where: liveHealthBannersWhere(cityId) as Prisma.SeasonalSectionWhereInput,
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        include: { items: { orderBy: { sortOrder: 'asc' } } },
      }),
      this.prisma.homeTheme.findFirst({
        where: liveHealthBannersWhere(cityId) as Prisma.HomeThemeWhereInput,
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      }),
      this.catalogue.listCategories(cityId),
      this.catalogue.listTests(cityId),
      this.catalogue.listPackages(cityId),
      this.catalogue.listRadiology(cityId),
      this.coupons.listActive(),
      this.prisma.orderItem.groupBy({
        by: ['itemType', 'itemId'],
        where: { order: { status: { not: 'CANCELLED' } } },
        _count: { _all: true },
      }),
    ]);

    const booked = new Map<string, number>(bookingCounts.map((b) => [`${b.itemType}:${b.itemId}`, b._count._all]));
    const countOf = (type: ItemType, id: string) => booked.get(`${type}:${id}`) ?? 0;
    // Most booked first; never-booked items keep the catalogue's own order so lists still fill up.
    const rank = <T extends { id: string }>(rows: T[], type: (r: T) => ItemType) =>
      rows
        .map((r, i) => ({ r, i, n: countOf(type(r), r.id) }))
        .sort((a, b) => b.n - a.n || a.i - b.i);

    // The seasonal row: the section's packages in admin's order, only those on sale in this city (city prices applied).
    const packageById = new Map(packages.map((p) => [p.id, p]));
    const seasonalItems = (seasonal?.items ?? [])
      .map((i) => ({ i, p: packageById.get(i.packageId) }))
      .filter((x): x is { i: (typeof x)['i']; p: NonNullable<(typeof x)['p']> } => Boolean(x.p))
      .slice(0, 10)
      .map(({ i, p }) => ({
        id: p.id,
        itemType: 'PACKAGE' as const,
        slug: p.slug,
        title: i.cardTitle || p.name,
        // Second card line; null = the app shows the test count.
        subtitle: i.cardSubtitle ?? null,
        imageUrl: img(i.imageUrl || p.imageUrl),
        price: p.price,
        mrp: p.mrp,
        parameterCount: p.displayParameterCount ?? p.items.length,
      }));

    const rankedPackages = rank(packages, () => 'PACKAGE').slice(0, HOME_LIMITS.popularPackages);
    const rankedTests = rank(tests, (t) => t.itemType).slice(0, HOME_LIMITS.popularTests);
    const rankedRadiology = rank(radiology, () => 'RADIOLOGY').slice(0, HOME_LIMITS.radiology);

    return {
      // false when the selected city has been switched off: the lists below are then empty, and the app can show
      // `serviceMessage` instead of an empty screen.
      serviceAvailable: !serviceClosed,
      serviceMessage: serviceClosed ? 'We are not serving this city right now. Please choose another city.' : null,

      banners: banners.map((b) => ({ id: b.id, imageUrl: img(b.imageUrl) })),

      // Seasonal health slider: live today in this city, in admin's order. `[]` when none (the app hides the slider).
      // linkType: PACKAGE / TEST → linkValue is the slug for GET /catalogue/items/:slug; CATEGORY → category id;
      // PACKAGES → the packages list (null); URL → https link; NONE → not tappable (null).
      // Background of the Home header (image + fallback gradient + text colour). Left out when none is live (app's teal).
      ...(theme
        ? {
            theme: {
              backgroundImage: theme.backgroundImageUrl ? img(theme.backgroundImageUrl) : null,
              gradient: theme.gradient.length ? theme.gradient : null,
              textColor: theme.textColor ?? null,
            },
          }
        : {}),

      // Top-of-Home package row ("Winter Health Offers"). Left out entirely when nothing is live (the app hides it).
      ...(seasonal && seasonalItems.length ? { seasonalPackages: { title: seasonal.title, items: seasonalItems } } : {}),

      healthBanners: healthBanners.map((b) => ({ id: b.id, imageUrl: img(b.imageUrl), title: b.title, linkType: b.linkType, linkValue: b.linkValue })),

      categories: categories.slice(0, HOME_LIMITS.categories).map((c) => ({
        id: c.id,
        title: c.name,
        slug: c.slug,
        imageUrl: categoryImageUrl(c, `${req.protocol}://${req.get('host')}`),
      })),

      popularPackages: rankedPackages.map(({ r: p, n }) => ({
        id: p.id,
        itemType: 'PACKAGE' as const,
        slug: p.slug,
        title: p.name,
        imageUrl: img(p.imageUrl),
        price: p.price,
        mrp: p.mrp,
        parameterCount: p.displayParameterCount ?? p.items.length,
        labels: [...(p.badge ? [p.badge] : []), ...(n > 0 ? ['Most booked'] : [])],
      })),

      popularTests: rankedTests.map(({ r: t }) => ({
        id: t.id,
        itemType: t.itemType,
        slug: t.slug,
        title: t.name,
        imageUrl: img(t.imageUrl),
        price: t.price,
        mrp: t.mrp,
      })),

      radiology: rankedRadiology.map(({ r }) => ({
        id: r.id,
        itemType: 'RADIOLOGY' as const,
        slug: r.slug,
        title: r.name,
        imageUrl: img(r.imageUrl),
        price: r.price,
        mrp: r.mrp,
      })),

      offers: coupons.slice(0, HOME_LIMITS.offers).map((c) => ({
        id: c.id,
        title: c.type === 'PERCENT' ? `${c.value}% off` : `₹${c.value} off`,
        subtitle: `Use code ${c.code}${c.minOrderValue ? ` · Min order ₹${c.minOrderValue}` : ''}`,
        code: c.code,
        imageUrl: img(c.imageUrl),
      })),
    };
  }
}
