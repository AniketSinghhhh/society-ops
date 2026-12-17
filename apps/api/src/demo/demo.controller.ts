import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { DemoService } from './demo.service.js';
import { SlaService } from '../sla/sla.service.js';
import { LlmService } from '../llm/llm.service.js';
import { TOWERS } from '../common/domain.js';

const burstSchema = z.object({
  towerId: z.enum(TOWERS).default('B'),
  count: z.number().int().min(1).max(60).default(30),
  spreadSeconds: z.number().int().min(0).max(600).default(20),
});
const ffSchema = z.object({ ticketId: z.string().optional() });
const outageSchema = z.object({
  mode: z.enum(['none', 'primary', 'rate_limit', 'all']),
});

/** Demo-only controls (no auth in this demo; would be admin-only in production). */
@Controller('demo')
export class DemoController {
  constructor(
    private readonly demo: DemoService,
    private readonly sla: SlaService,
    private readonly llm: LlmService,
  ) {}

  @Post('burst')
  @HttpCode(202)
  burst(@Body({ schema: burstSchema }) b: z.infer<typeof burstSchema>) {
    return this.demo.burst(b.towerId, b.count, b.spreadSeconds);
  }

  @Post('fast-forward')
  @HttpCode(200)
  fastForward(@Body({ schema: ffSchema }) b: z.infer<typeof ffSchema>) {
    return this.sla.fastForward(b.ticketId);
  }

  @Get('timers')
  timers(@Query('ticketId') ticketId?: string) {
    return this.sla.pending(ticketId);
  }

  @Post('llm-outage')
  @HttpCode(200)
  async outage(
    @Body({ schema: outageSchema }) b: z.infer<typeof outageSchema>,
  ) {
    await this.llm.setOutage(b.mode);
    return { mode: b.mode };
  }

  @Post('reset')
  @HttpCode(200)
  reset() {
    return this.demo.reset();
  }
}
