import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from './audit.service.js';

@Controller('agent')
export class AgentController {
  constructor(private readonly audit: AuditService) {}

  @Get('runs')
  runs(@Query('ticketId') ticketId?: string, @Query('limit', { schema: z.coerce.number().int().min(1).max(200).optional() }) limit?: number) {
    return this.audit.runs({ ticketId, limit });
  }
}
