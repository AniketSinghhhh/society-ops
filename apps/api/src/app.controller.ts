import { Controller, Get } from '@nestjs/common';
import { helpdeskContacts } from './common/contacts.js';
import { LlmService } from './llm/llm.service.js';
import { EmbeddingService } from './llm/embedding.service.js';
import { QueueService } from './queues/queue.service.js';

@Controller('system')
export class AppController {
  constructor(
    private readonly llm: LlmService,
    private readonly embeddings: EmbeddingService,
    private readonly queues: QueueService,
  ) {}

  /** Help desk and emergency numbers shown to residents (tap to call). */
  @Get('contacts')
  contacts() {
    return helpdeskContacts();
  }

  @Get('health')
  async health() {
    return {
      status: 'ok',
      llm: {
        ...this.llm.describe(),
        outage: await this.llm.getOutage(),
        stats: await this.llm.stats(),
      },
      embeddings: this.embeddings.stats(),
      queues: await this.queues.counts(),
    };
  }
}
