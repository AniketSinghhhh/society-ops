import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createPrismaClient, type Db } from './prisma.factory.js';

@Injectable()
export class PrismaService implements OnModuleDestroy {
  readonly db: Db;

  constructor(config: ConfigService) {
    this.db = createPrismaClient(config.getOrThrow<string>('DATABASE_URL'));
  }

  async onModuleDestroy() {
    await this.db.$disconnect();
  }
}
