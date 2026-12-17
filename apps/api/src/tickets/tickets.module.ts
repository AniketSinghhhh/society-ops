import { Global, Module } from '@nestjs/common';
import { TicketsService } from './tickets.service.js';
import { DedupeService } from './dedupe.service.js';
import { TicketsController } from './tickets.controller.js';

@Global()
@Module({
  controllers: [TicketsController],
  providers: [TicketsService, DedupeService],
  exports: [TicketsService, DedupeService],
})
export class TicketsModule {}
