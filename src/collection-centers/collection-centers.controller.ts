import { Controller, Get, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { haversineKm } from '../common/distance.js';
import { LabCentresSync } from './lab-centres.js';

export const ITEM = /^(PARAMETER|PROFILE|PACKAGE|RADIOLOGY):[A-Za-z0-9_-]{1,40}$/;

// Public, read-only view of the same CollectionCenter rows the admin module manages —
// deliberately no separate model/table, just a patient-facing projection of real data.
@Controller('collection-centers')
export class CollectionCentersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly labCentres: LabCentresSync,
  ) {}

  // `lat`/`lng` are optional — when given (the app already resolves the user's position via its
  // own Google Maps integration, see CUSTOMER_APP_BACKEND_REQUIREMENTS_MAPPING.md §2), each
  // centre's `distanceKm` is computed server-side with the same haversineKm() helper
  // OrdersService already uses for the home-collection fee, so the two can never disagree — and
  // the list is sorted nearest-first. With no lat/lng, `distanceKm` is null and the order is
  // alphabetical, same as before.
  //
  // Booking mode — `items` (the cart, "PACKAGE:id,PROFILE:id") and/or `pincode`: only partner labs' centres
  // ("MD Path Lab Collection Centre") that do every test in the cart, nearest to that pincode / pin first, each with
  // distanceKm and inYourArea.
  //
  // `cityId` (the visitor's chosen city, e.g. the menu's "Diagnostic centres near you"): only that city's centres —
  // linked to the city, or naming it in the address (a centre admin added without a city).
  @Get()
  async list(
    @Query('lat') latRaw?: string,
    @Query('lng') lngRaw?: string,
    @Query('pincode') pincodeRaw?: string,
    @Query('items') itemsRaw?: string,
    @Query('cityId') cityId?: string,
  ) {
    if (itemsRaw !== undefined || pincodeRaw !== undefined) {
      const pincode = pincodeRaw && /^[1-9]\d{5}$/.test(pincodeRaw.trim()) ? pincodeRaw.trim() : null;
      const items = (itemsRaw ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter((s) => ITEM.test(s))
        .slice(0, 50)
        .map((s) => {
          const [itemType, itemId] = s.split(':') as [string, string];
          return { itemType, itemId };
        });
      const lat = latRaw !== undefined ? Number(latRaw) : NaN;
      const lng = lngRaw !== undefined ? Number(lngRaw) : NaN;
      return this.labCentres.nearby({ pincode, items, lat: Number.isFinite(lat) ? lat : null, lng: Number.isFinite(lng) ? lng : null });
    }
    const city = cityId ? await this.prisma.city.findUnique({ where: { id: cityId }, select: { id: true, name: true } }) : null;
    const centres = await this.prisma.collectionCenter.findMany({
      where: {
        status: 'ACTIVE',
        ...(city ? { OR: [{ cityId: city.id }, { cityId: null, address: { contains: city.name, mode: 'insensitive' } }] } : {}),
      },
      select: { id: true, name: true, address: true, phone: true, lat: true, lng: true },
      orderBy: { name: 'asc' },
    });

    const lat = latRaw !== undefined ? Number(latRaw) : NaN;
    const lng = lngRaw !== undefined ? Number(lngRaw) : NaN;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return centres.map((c) => ({ ...c, distanceKm: null as number | null }));
    }

    return centres
      .map((c) => ({
        ...c,
        distanceKm: c.lat !== null && c.lng !== null ? Math.round(haversineKm(lat, lng, c.lat, c.lng) * 10) / 10 : null,
      }))
      .sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
  }
}
