import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { IntakeService } from './intake.service.js';

const inboundSchema = z.object({
  residentId: z.string().min(1),
  text: z.string().trim().min(1).max(2000),
  replyToTicketId: z.string().optional(),
});
type Inbound = z.infer<typeof inboundSchema>;

const joinSchema = z.object({
  residentId: z.string().min(1),
  ticketId: z.string().min(1),
});
type Join = z.infer<typeof joinSchema>;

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

  /** "Me too" from the tower notice board. 202: the confirmation arrives in the inbox. */
  @Post('join')
  @HttpCode(202)
  join(@Body({ schema: joinSchema }) body: Join) {
    return this.intake.joinTicket(body.residentId, body.ticketId);
  }

  @Get('messages/:id')
  status(@Param('id') id: string) {
    return this.intake.messageStatus(id);
  }
}
