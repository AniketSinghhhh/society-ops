import { Module } from '@nestjs/common';
import { IntakeController } from './intake.controller.js';
import { IntakeService } from './intake.service.js';
import { IntakeParserService } from './intake-parser.service.js';

@Module({
  controllers: [IntakeController],
  providers: [IntakeService, IntakeParserService],
  exports: [IntakeParserService, IntakeService],
})
export class IntakeModule {}
