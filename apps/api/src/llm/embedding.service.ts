import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service.js';
import { toVectorLiteral } from '../prisma/prisma.factory.js';
import { normalizeText, sha256 } from '../common/text.js';
import { LocalE5Embeddings } from './local-e5-embeddings.js';

/**
 * Embeddings with a two-level cache keyed by sha256(model + normalized text):
 * an in-process LRU and the EmbeddingCache table (survives restarts). A burst of
 * identical "no water" messages is embedded exactly once.
 */
@Injectable()
export class EmbeddingService implements OnModuleInit {
  private readonly log = new Logger(EmbeddingService.name);
  readonly embeddings: LocalE5Embeddings;
  private readonly model: string;
  private readonly lru = new Map<string, number[]>();
  private readonly lruMax = 2000;
  hits = 0;
  misses = 0;

  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    this.model = config.getOrThrow<string>('EMBED_MODEL');
    this.embeddings = new LocalE5Embeddings({
      model: this.model,
      dimensions: config.get<number>('EMBED_DIMENSIONS') ?? 384,
    });
  }

  async onModuleInit() {
    const t0 = Date.now();
    await this.embeddings.load();
    await this.embeddings.embedQuery('warmup');
    this.log.log(`embedding model loaded in ${Date.now() - t0} ms`);
  }

  async embed(text: string): Promise<number[]> {
    const normalized = normalizeText(text);
    const hash = sha256(`${this.model}|${normalized}`);
    const mem = this.lru.get(hash);
    if (mem) {
      this.lru.delete(hash);
      this.lru.set(hash, mem);
      this.hits++;
      return mem;
    }
    const rows = await this.prisma.db.$queryRaw<{ v: string }[]>`
      SELECT embedding::text AS v FROM "EmbeddingCache" WHERE hash = ${hash}`;
    let vec: number[];
    if (rows[0]) {
      vec = JSON.parse(rows[0].v) as number[];
      this.hits++;
    } else {
      this.misses++;
      vec = await this.embeddings.embedQuery(normalized);
      await this.prisma.db.$executeRaw`
        INSERT INTO "EmbeddingCache" (hash, text, embedding)
        VALUES (${hash}, ${normalized}, ${toVectorLiteral(vec)}::vector)
        ON CONFLICT (hash) DO NOTHING`;
    }
    this.lru.set(hash, vec);
    if (this.lru.size > this.lruMax)
      this.lru.delete(this.lru.keys().next().value!);
    return vec;
  }

  stats() {
    return {
      model: this.model,
      hits: this.hits,
      misses: this.misses,
      lruSize: this.lru.size,
    };
  }
}
