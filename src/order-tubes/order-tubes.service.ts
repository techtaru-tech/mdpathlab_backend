import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { canonicalTubeType, mergeTubes, readTubes, type TubeSpec } from './tubes.js';

/** Tubes can be changed until the sample is collected. */
const EDITABLE_STATUSES = ['PENDING_PAYMENT', 'CONFIRMED', 'PHLEBOTOMIST_ASSIGNED'];
const MAX_TUBES = 30;

export type TubeInput = { tubeType?: string; quantity?: number; label?: string | null; collected?: boolean; orderItemIds?: string[] };

const WITH_ITEMS = { items: { include: { orderItem: { select: { id: true, itemName: true } } } } } as const;
type TubeRow = Prisma.OrderTubeGetPayload<{ include: typeof WITH_ITEMS }>;

/**
 * A booking's sample tubes. One tube can serve several tests and one package needs several tubes, so the tubes
 * are their own list, each linked to the booking lines it is for. Default tubes come from the tube list admin keeps
 * on each test / package, added once per booking line (lines added later, e.g. at the door, get theirs too).
 */
@Injectable()
export class OrderTubesService {
  constructor(private readonly prisma: PrismaService) {}

  /** The tube list admin set for a catalogue item; a package without its own list uses its tests' tubes. */
  async masterTubes(itemType: string, itemId: string): Promise<TubeSpec[]> {
    if (itemType === 'PARAMETER') return readTubes((await this.prisma.parameter.findUnique({ where: { id: itemId }, select: { tubes: true } }))?.tubes);
    if (itemType === 'PROFILE') return readTubes((await this.prisma.profile.findUnique({ where: { id: itemId }, select: { tubes: true } }))?.tubes);
    if (itemType === 'PACKAGE') {
      const pkg = await this.prisma.package.findUnique({
        where: { id: itemId },
        select: { tubes: true, items: { select: { parameter: { select: { tubes: true } }, profile: { select: { tubes: true } } } } },
      });
      if (!pkg) return [];
      const own = readTubes(pkg.tubes);
      if (own.length) return own;
      return mergeTubes(pkg.items.flatMap((i) => [...readTubes(i.parameter?.tubes), ...readTubes(i.profile?.tubes)]));
    }
    return [];
  }

  /** Adds the default tubes of booking lines that never had them; a tube of the same type is shared, not repeated. */
  async seedDefaults(orderId: string): Promise<void> {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: { status: true } });
    if (!order || !EDITABLE_STATUSES.includes(order.status)) return;
    const pending = await this.prisma.orderItem.findMany({ where: { orderId, tubesSeededAt: null }, select: { id: true, itemType: true, itemId: true } });
    if (!pending.length) return;
    const specs = await Promise.all(pending.map((i) => this.masterTubes(i.itemType, i.itemId)));
    const RACE = 'seeded-elsewhere';
    await this.prisma.$transaction(async (tx) => {
      // Two requests at once must not both seed the same line: the second one rolls back and leaves it to the first.
      const claimed = await tx.orderItem.updateMany({ where: { id: { in: pending.map((p) => p.id) }, tubesSeededAt: null }, data: { tubesSeededAt: new Date() } });
      if (claimed.count !== pending.length) throw new Error(RACE);
      const open = await tx.orderTube.findMany({ where: { orderId, collectedAt: null }, select: { id: true, tubeType: true, quantity: true } });
      for (const [n, item] of pending.entries()) {
        for (const spec of specs[n] ?? []) {
          const same = open.find((t) => t.tubeType.toLowerCase() === spec.tubeType.toLowerCase());
          if (same) {
            if (spec.quantity > same.quantity) {
              await tx.orderTube.update({ where: { id: same.id }, data: { quantity: spec.quantity } });
              same.quantity = spec.quantity;
            }
            await tx.orderTubeItem.upsert({
              where: { tubeId_orderItemId: { tubeId: same.id, orderItemId: item.id } },
              create: { tubeId: same.id, orderItemId: item.id },
              update: {},
            });
          } else {
            const created = await tx.orderTube.create({ data: { orderId, tubeType: spec.tubeType, quantity: spec.quantity, items: { create: { orderItemId: item.id } } } });
            open.push({ id: created.id, tubeType: created.tubeType, quantity: created.quantity });
          }
        }
      }
    }).catch((e: unknown) => {
      if (!(e instanceof Error && e.message === RACE)) throw e;
    });
  }

  private serialize(t: TubeRow) {
    return {
      id: t.id,
      tubeType: t.tubeType,
      quantity: t.quantity,
      label: t.label,
      collected: Boolean(t.collectedAt),
      collectedAt: t.collectedAt,
      orderItemIds: t.items.map((i) => i.orderItemId),
      items: t.items.map((i) => ({ orderItemId: i.orderItemId, name: i.orderItem.itemName })),
    };
  }

  /** The booking's tubes, plus each booking line and whether a collected tube covers it yet. */
  async list(orderId: string, opts: { seed?: boolean } = {}) {
    if (opts.seed) await this.seedDefaults(orderId);
    const [tubes, lines] = await Promise.all([
      this.prisma.orderTube.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' }, include: WITH_ITEMS }),
      this.prisma.orderItem.findMany({ where: { orderId }, select: { id: true, itemName: true, sample: { select: { collectedAt: true } } } }),
    ]);
    const items = tubes.map((t) => this.serialize(t));
    return {
      items,
      orderItems: lines.map((l) => ({
        orderItemId: l.id,
        name: l.itemName,
        tubeCount: items.filter((t) => t.orderItemIds.includes(l.id)).length,
        collected: items.some((t) => t.collected && t.orderItemIds.includes(l.id)) || Boolean(l.sample?.collectedAt),
      })),
    };
  }

  /** Booking lines with no collected tube (an old app's per-test "collected" also counts). Empty = ready. */
  async uncollectedLines(orderId: string): Promise<string[]> {
    const { orderItems } = await this.list(orderId);
    return orderItems.filter((l) => !l.collected).map((l) => l.name);
  }

  private async assertEditable(orderId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: { status: true } });
    if (!order) throw new NotFoundException('Booking not found');
    if (!EDITABLE_STATUSES.includes(order.status)) throw new BadRequestException('Tubes can no longer be changed — the sample is already collected');
  }

  private async checkLines(orderId: string, ids: string[] | undefined): Promise<string[] | undefined> {
    if (ids === undefined) return undefined;
    const unique = [...new Set(ids)];
    if (!unique.length) throw new BadRequestException('Pick at least one test for this tube');
    const found = await this.prisma.orderItem.count({ where: { orderId, id: { in: unique } } });
    if (found !== unique.length) throw new BadRequestException('One of these tests is not in this booking');
    return unique;
  }

  private fields(dto: TubeInput) {
    const data: Prisma.OrderTubeUpdateInput = {};
    if (dto.tubeType !== undefined) {
      const t = canonicalTubeType(dto.tubeType);
      if (!t) throw new BadRequestException('Unknown tube type');
      data.tubeType = t;
    }
    if (dto.quantity !== undefined) data.quantity = dto.quantity;
    if (dto.label !== undefined) data.label = dto.label?.trim() || null;
    if (dto.collected !== undefined) data.collectedAt = dto.collected ? new Date() : null;
    return data;
  }

  private async saving<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('This label is already used on another tube');
      throw e;
    }
  }

  async add(orderId: string, dto: TubeInput) {
    await this.assertEditable(orderId);
    await this.seedDefaults(orderId);
    if (!dto.tubeType) throw new BadRequestException('Tube type is required');
    if ((await this.prisma.orderTube.count({ where: { orderId } })) >= MAX_TUBES) throw new BadRequestException('Too many tubes on this booking');
    const lines = await this.checkLines(orderId, dto.orderItemIds ?? []);
    const data = this.fields(dto);
    const tube = await this.saving(() =>
      this.prisma.orderTube.create({
        data: {
          orderId,
          tubeType: data.tubeType as string,
          quantity: (data.quantity as number | undefined) ?? 1,
          label: (data.label as string | null | undefined) ?? null,
          collectedAt: (data.collectedAt as Date | null | undefined) ?? null,
          items: { create: lines!.map((orderItemId) => ({ orderItemId })) },
        },
        include: WITH_ITEMS,
      }),
    );
    return this.serialize(tube);
  }

  async update(orderId: string, tubeId: string, dto: TubeInput) {
    await this.assertEditable(orderId);
    const existing = await this.prisma.orderTube.findFirst({ where: { id: tubeId, orderId }, select: { id: true } });
    if (!existing) throw new NotFoundException('Tube not found');
    const lines = await this.checkLines(orderId, dto.orderItemIds);
    const data = this.fields(dto);
    const tube = await this.saving(() =>
      this.prisma.$transaction(async (tx) => {
        if (lines) {
          await tx.orderTubeItem.deleteMany({ where: { tubeId } });
          await tx.orderTubeItem.createMany({ data: lines.map((orderItemId) => ({ tubeId, orderItemId })) });
        }
        return tx.orderTube.update({ where: { id: tubeId }, data, include: WITH_ITEMS });
      }),
    );
    return this.serialize(tube);
  }

  async remove(orderId: string, tubeId: string) {
    await this.assertEditable(orderId);
    const deleted = await this.prisma.orderTube.deleteMany({ where: { id: tubeId, orderId } });
    if (!deleted.count) throw new NotFoundException('Tube not found');
    return { ok: true };
  }

  /** Lab / admin: the booking a scanned tube label belongs to. */
  async findByLabel(label: string, labId?: string) {
    const tube = await this.prisma.orderTube.findUnique({
      where: { label: label.trim() },
      include: { order: { select: { id: true, orderNumber: true, labId: true, status: true } }, ...WITH_ITEMS },
    });
    if (!tube || (labId && tube.order.labId !== labId)) throw new NotFoundException('No tube with this label');
    return { order: { id: tube.order.id, orderNumber: tube.order.orderNumber, status: tube.order.status }, tube: this.serialize(tube) };
  }
}
