import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from './audit.service.js';
import { AgentService } from './agent.service.js';

@Controller('agent')
export class AgentController {
  constructor(
    private readonly audit: AuditService,
    private readonly agent: AgentService,
  ) {}

  @Get('graph')
  async graph() {
    return { mermaid: await this.agent.mermaid() };
  }

  @Get('runs')
  runs(
    @Query('ticketId') ticketId?: string,
    @Query('limit', {
      schema: z.coerce.number().int().min(1).max(200).optional(),
    })
    limit?: number,
  ) {
    return this.audit.runs({ ticketId, limit });
  }
}
