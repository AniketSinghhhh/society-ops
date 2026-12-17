import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { createObserveModule } from '@nestjs/observe';
import { AppController } from './app.controller.js';
import { validateEnv } from './config/env.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { QueuesModule } from './queues/queues.module.js';
import { LlmModule } from './llm/llm.module.js';
import { MessagingModule } from './messaging/messaging.module.js';
import { TicketsModule } from './tickets/tickets.module.js';
import { IntakeModule } from './intake/intake.module.js';
import { AgentModule } from './agent/agent.module.js';
import { RoutingModule } from './routing/routing.module.js';
import { SlaModule } from './sla/sla.module.js';
import { DemoModule } from './demo/demo.module.js';
import { VendorsModule } from './vendors/vendors.module.js';
import { InsightsModule } from './insights/insights.module.js';
import { AgentDispatchModule } from './agent/agent-dispatcher.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // Distributed tracing, auto-correlated logs, request/job metrics, error
    // telemetry, alarms, and more — out of the box. Sign up at https://observe.nestjs.com,
    // then run `npx @nestjs/observe link` to write your key pair into .env.
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
      appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
      serviceId: 'api',
    }),
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    PrismaModule,
    QueuesModule,
    LlmModule,
    MessagingModule,
    AgentDispatchModule,
    TicketsModule,
    RoutingModule,
    SlaModule,
    VendorsModule,
    IntakeModule,
    AgentModule,
    DemoModule,
    InsightsModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
