import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { MessagingService } from './messaging.service.js';

const participant = z
  .string()
  .regex(/^(resident:[\w-]+|vendor:[\w-]+|manager|committee)$/);

@Controller('inbox')
export class InboxController {
  constructor(private readonly messaging: MessagingService) {}

  @Get()
  thread(@Query('participant', { schema: participant }) p: string) {
    return this.messaging.thread(p);
  }
}
