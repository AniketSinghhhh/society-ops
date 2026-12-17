import { Global, Module } from '@nestjs/common';
import { AgentService } from './agent.service.js';
import { AuditService } from './audit.service.js';
import { AgentController } from './agent.controller.js';
import { IntakeModule } from '../intake/intake.module.js';

@Global()
@Module({
  imports: [IntakeModule],
  controllers: [AgentController],
  providers: [AgentService, AuditService],
  exports: [AgentService, AuditService],
})
export class AgentModule {}
