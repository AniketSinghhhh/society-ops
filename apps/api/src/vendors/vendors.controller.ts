import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { VendorsService } from './vendors.service.js';

const updateSchema = z.object({
  text: z.string().trim().min(1).max(1000),
  ticketId: z.string().optional(),
});

@Controller('vendors')
export class VendorsController {
  constructor(private readonly vendors: VendorsService) {}

  @Get(':id/jobs')
  jobs(@Param('id') id: string) {
    return this.vendors.jobs(id);
  }

  @Post(':id/messages')
  @HttpCode(202)
  message(
    @Param('id') id: string,
    @Body({ schema: updateSchema }) body: z.infer<typeof updateSchema>,
  ) {
    return this.vendors.receive(id, body.text, body.ticketId);
  }
}
