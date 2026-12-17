import { Global, Module } from '@nestjs/common';
import { SlaService } from './sla.service.js';

@Global()
@Module({ providers: [SlaService], exports: [SlaService] })
export class SlaModule {}
