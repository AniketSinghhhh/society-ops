import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { IntakeService } from './intake.service.js';

const inboundSchema = z.object({
  residentId: z.string().min(1),
  text: z.string().trim().min(1).max(2000),
  replyToTicketId: z.string().optional(),
});
type Inbound = z.infer<typeof inboundSchema>;

@Controller('intake')
export class IntakeController {
  constructor(private readonly intake: IntakeService) {}

  /** 202: accepted and queued; the reply arrives in the resident's inbox. */
  @Post('messages')
  @HttpCode(202)
  receive(@Body({ schema: inboundSchema }) body: Inbound) {
    return this.intake.receive(
      body.residentId,
      body.text,
      body.replyToTicketId,
    );
  }

  @Get('messages/:id')
  status(@Param('id') id: string) {
    return this.intake.messageStatus(id);
  }
}
