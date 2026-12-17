import { Module } from '@nestjs/common';
import { DemoController } from './demo.controller.js';
import { DemoService } from './demo.service.js';
import { IntakeModule } from '../intake/intake.module.js';

@Module({
  imports: [IntakeModule],
  controllers: [DemoController],
  providers: [DemoService],
})
export class DemoModule {}
