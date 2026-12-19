import { Controller, Get, Param, Query } from '@nestjs/common';
import { z } from 'zod';
import { TicketsService } from './tickets.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

const listQuery = z.object({
  status: z.string().optional(),
  vendorId: z.string().optional(),
  residentId: z.string().optional(),
  includeClosed: z.stringbool().optional(),
});

@Controller()
export class TicketsController {
  constructor(
    private readonly tickets: TicketsService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('tickets')
  list(@Query({ schema: listQuery }) q: z.infer<typeof listQuery>) {
    return this.tickets.list(q);
  }

  @Get('tickets/:id')
  get(@Param('id') id: string) {
    return this.tickets.get(id);
  }

  // Tower notice board: shared open problems, so residents see them before re-reporting.
  @Get('towers/:towerId/notices')
  notices(
    @Param('towerId') towerId: string,
    @Query('residentId') residentId?: string,
  ) {
    return this.tickets.towerBoard(towerId.toUpperCase(), residentId);
  }

  // Directory for the UI's role switcher (no real auth in this demo).
  @Get('directory/residents')
  residents(@Query('towerId') towerId?: string) {
    return this.prisma.db.resident.findMany({
      where: towerId ? { flat: { towerId } } : undefined,
      select: {
        id: true,
        name: true,
        flatId: true,
        flat: { select: { towerId: true, floor: true } },
      },
      orderBy: { flatId: 'asc' },
    });
  }

  @Get('directory/vendors')
  vendors() {
    return this.prisma.db.vendor.findMany({ orderBy: { name: 'asc' } });
  }
}
