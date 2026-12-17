import { Global, Module } from '@nestjs/common';
import { LlmService } from './llm.service.js';
import { EmbeddingService } from './embedding.service.js';

@Global()
@Module({
  providers: [LlmService, EmbeddingService],
  exports: [LlmService, EmbeddingService],
})
export class LlmModule {}
