import { Global, Module } from '@nestjs/common';
import { RoutingService } from './routing.service.js';

@Global()
@Module({ providers: [RoutingService], exports: [RoutingService] })
export class RoutingModule {}
