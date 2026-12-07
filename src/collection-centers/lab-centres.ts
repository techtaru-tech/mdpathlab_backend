import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { haversineKm } from '../common/distance.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** What customers see on every lab's walk-in centre — the lab's own name is never shown. */
export const LAB_CENTRE_NAME = 'MD Path Lab Collection Centre';

/** The 6-digit pincode in an address, if any. */
export function pincodeIn(address: string | null | undefined): string | null {
  return address?.match(/\b[1-9]\d{5}\b/)?.[0] ?? null;
}

export type RankInput = { servesPincode: boolean; distanceKm: number | null; centrePincode: string | null };

/**
 * Nearest first, for someone at `pincode`: a lab that serves (or sits in) that pincode; then labs in the same area
 * (same first three digits — one sorting district in India's pincode system); then by map distance where both pins
 * are known; then by how close the pincodes are.
 */
export function rankCentres<T extends RankInput>(rows: T[], pincode: string | null): T[] {
  const prefix = (p: string | null) => {
    if (!p || !pincode) return 0;
    let n = 0;
    while (n < 6 && p[n] === pincode[n]) n++;
    return n;
  };
  const gap = (p: string | null) => (p && pincode ? Math.abs(Number(p) - Number(pincode)) : Number.MAX_SAFE_INTEGER);
  return [...rows].sort(
    (a, b) =>
      Number(b.servesPincode) - Number(a.servesPincode) ||
      Math.min(prefix(b.centrePincode), 3) - Math.min(prefix(a.centrePincode), 3) ||
      (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) ||
      prefix(b.centrePincode) - prefix(a.centrePincode) ||
      gap(a.centrePincode) - gap(b.centrePincode),
  );
}

type Item = { itemType: string; itemId: string };

/**
 * Every partner lab is also a walk-in collection centre, shown to customers as "MD Path Lab Collection Centre" with
 * the lab's address. One CollectionCenter row per lab (linked by labId) keeps slots, payments and admin screens
 * working as they do for any centre; a centre-visit booking there goes to that lab (OrdersService.priceOrder).
 * The rows follow the lab: synced at start-up and whenever admin saves a lab. A lab with no address isn't listed.
 */
@Injectable()
export class LabCentresSync implements OnModuleInit {
  private readonly logger = new Logger('LabCentres');

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    try {
      await this.syncAll();
    } catch (err) {
      this.logger.warn(`Lab centre sync at start-up failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async syncAll() {
    const labs = await this.prisma.lab.findMany({ select: { id: true } });
    for (const lab of labs) await this.sync(lab.id);
  }

  /** Create or update one lab's centre from the lab's own details. */
  async sync(labId: string) {
    const lab = await this.prisma.lab.findUnique({ where: { id: labId } });
    if (!lab) return;
    const address = lab.address?.trim() ?? '';
    // The centre's prices are its city's (OrdersService.priceOrder): the city whose name the address mentions.
    const cities = await this.prisma.city.findMany({ select: { id: true, name: true } });
    const city = cities.find((c) => new RegExp(`\\b${c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(address));
    const data = {
      name: LAB_CENTRE_NAME,
      address,
      phone: lab.phone,
      lat: lab.lat,
      lng: lab.lng,
      cityId: city?.id ?? null,
      status: lab.status === 'ACTIVE' && address ? ('ACTIVE' as const) : ('INACTIVE' as const),
    };
    await this.prisma.collectionCenter.upsert({ where: { labId }, create: { ...data, labId }, update: data });
  }

  /**
   * The centres a customer can visit for these tests near `pincode` (and/or a map pin): only labs that do every test
   * in the cart, nearest first.
   */
  async nearby(opts: { pincode: string | null; lat: number | null; lng: number | null; items: Item[]; withLabName?: boolean }) {
    const centres = await this.prisma.collectionCenter.findMany({
      where: { status: 'ACTIVE', lab: { status: 'ACTIVE' } },
      select: {
        id: true,
        name: true,
        address: true,
        phone: true,
        lat: true,
        lng: true,
        lab: { select: { name: true, servicePincodes: true, catalogueItems: { select: { itemType: true, itemId: true } } } },
      },
    });
    const rows = centres
      .filter((c) => {
        const offered = new Set(c.lab!.catalogueItems.map((i) => `${i.itemType}:${i.itemId}`));
        return opts.items.every((i) => offered.has(`${i.itemType}:${i.itemId}`));
      })
      .map((c) => {
        const centrePincode = pincodeIn(c.address);
        const servesPincode = Boolean(opts.pincode && (c.lab!.servicePincodes.includes(opts.pincode) || centrePincode === opts.pincode));
        const distanceKm =
          opts.lat !== null && opts.lng !== null && c.lat !== null && c.lng !== null ? Math.round(haversineKm(opts.lat, opts.lng, c.lat, c.lng) * 10) / 10 : null;
        // Doctors and clinics book with a lab, so they see its real name; customers never do.
        const labName = opts.withLabName ? c.lab!.name.trim() : undefined;
        return { id: c.id, name: c.name, ...(labName ? { labName } : {}), address: c.address, phone: c.phone, lat: c.lat, lng: c.lng, distanceKm, servesPincode, centrePincode };
      });
    return rankCentres(rows, opts.pincode).map(({ centrePincode: _p, ...r }) => ({ ...r, inYourArea: r.servesPincode }));
  }
}
