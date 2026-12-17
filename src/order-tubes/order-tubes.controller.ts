import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { AdminAuthGuard } from '../admin/admin-auth.guard.js';
import { PhlebotomistAuthGuard } from '../auth/phlebotomist-auth.guard.js';
import { LabAuthGuard } from '../lab-auth/lab-auth.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateOrderTubeDto, UpdateOrderTubeDto } from './order-tube.dto.js';
import { OrderTubesService } from './order-tubes.service.js';
import { TUBE_TYPES } from './tubes.js';

/** A home-collection booking of this phlebotomist (by booking id, or by the home visit that became it). */
async function phleboOrderId(prisma: PrismaService, phlebotomistId: string, kind: 'order' | 'visit', id: string): Promise<string> {
  let orderId = id;
  if (kind === 'visit') {
    const visit = await prisma.homeCollectionRequest.findUnique({ where: { id }, select: { phlebotomistId: true, orderId: true } });
    if (!visit || visit.phlebotomistId !== phlebotomistId) throw new NotFoundException('Home visit request not found');
    if (!visit.orderId) throw new BadRequestException('Add the tests to this visit first');
    orderId = visit.orderId;
  }
  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { phlebotomistId: true, collectionType: true, status: true } });
  if (!order || order.phlebotomistId !== phlebotomistId) throw new NotFoundException('Booking not found');
  if (order.collectionType !== 'HOME') throw new BadRequestException('Only home-collection bookings support this action');
  if (order.status === 'CANCELLED') throw new BadRequestException('This booking is cancelled and can no longer be updated');
  return orderId;
}

function tubeRoutes(kind: 'order' | 'visit') {
  @UseGuards(PhlebotomistAuthGuard)
  class PhleboTubes {
    constructor(
      readonly prisma: PrismaService,
      readonly tubes: OrderTubesService,
    ) {}

    @Get()
    async list(@Req() req: any, @Param('id') id: string) {
      return this.tubes.list(await phleboOrderId(this.prisma, req.phlebotomist.phlebotomistId, kind, id), { seed: true });
    }

    @Post()
    async add(@Req() req: any, @Param('id') id: string, @Body() dto: CreateOrderTubeDto) {
      return this.tubes.add(await phleboOrderId(this.prisma, req.phlebotomist.phlebotomistId, kind, id), dto);
    }

    @Patch(':tubeId')
    async update(@Req() req: any, @Param('id') id: string, @Param('tubeId') tubeId: string, @Body() dto: UpdateOrderTubeDto) {
      return this.tubes.update(await phleboOrderId(this.prisma, req.phlebotomist.phlebotomistId, kind, id), tubeId, dto);
    }

    @Delete(':tubeId')
    async remove(@Req() req: any, @Param('id') id: string, @Param('tubeId') tubeId: string) {
      return this.tubes.remove(await phleboOrderId(this.prisma, req.phlebotomist.phlebotomistId, kind, id), tubeId);
    }
  }
  return PhleboTubes;
}

// Phlebotomist app → Collect samples, tube-wise: GET (default tubes filled in) / POST / PATCH :tubeId / DELETE :tubeId.
@Controller('phlebotomist/orders/:id/tubes')
export class PhlebotomistOrderTubesController extends tubeRoutes('order') {}

// The same for a home visit once its tests are added (works on the booking the visit became).
@Controller('phlebotomist/home-visits/:id/tubes')
export class PhlebotomistVisitTubesController extends tubeRoutes('visit') {}

@Controller('phlebotomist/tube-types')
@UseGuards(PhlebotomistAuthGuard)
export class PhlebotomistTubeTypesController {
  @Get()
  list() {
    return { tubeTypes: TUBE_TYPES };
  }
}

@Controller('lab')
@UseGuards(LabAuthGuard)
export class LabOrderTubesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tubes: OrderTubesService,
  ) {}

  @Get('orders/:id/tubes')
  async list(@Req() req: any, @Param('id') id: string) {
    const order = await this.prisma.order.findUnique({ where: { id }, select: { labId: true } });
    if (!order || order.labId !== req.lab.labId) throw new NotFoundException('Booking not found');
    return this.tubes.list(id);
  }

  // A scanned tube barcode → its booking (only this lab's bookings).
  @Get('tubes/:label')
  byLabel(@Req() req: any, @Param('label') label: string) {
    return this.tubes.findByLabel(label, req.lab.labId);
  }
}

@Controller('admin')
@UseGuards(AdminAuthGuard)
export class AdminOrderTubesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tubes: OrderTubesService,
  ) {}

  @Get('orders/:id/tubes')
  async list(@Param('id') id: string) {
    if (!(await this.prisma.order.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException('Booking not found');
    return this.tubes.list(id);
  }

  @Get('tubes/:label')
  byLabel(@Param('label') label: string) {
    return this.tubes.findByLabel(label);
  }

  @Get('tube-types')
  types() {
    return { tubeTypes: TUBE_TYPES };
  }
}
