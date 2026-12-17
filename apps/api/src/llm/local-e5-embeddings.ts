import { Embeddings, type EmbeddingsParams } from '@langchain/core/embeddings';
import {
  pipeline,
  type FeatureExtractionPipeline,
} from '@huggingface/transformers';

export interface LocalE5Params extends EmbeddingsParams {
  model: string;
  dimensions: number;
}

/**
 * Free, local multilingual embeddings (multilingual-e5-small, 384 dims) via
 * transformers.js. Mean pooling + L2 normalisation, so cosine == dot product.
 * e5 expects a "query: " prefix for symmetric similarity tasks.
 */
export class LocalE5Embeddings extends Embeddings {
  private extractor?: Promise<FeatureExtractionPipeline>;

  constructor(private readonly params: LocalE5Params) {
    super(params);
  }

  /** Load the model once; safe to call repeatedly. */
  load(): Promise<FeatureExtractionPipeline> {
    this.extractor ??= pipeline('feature-extraction', this.params.model, {
      dtype: 'q8',
    }) as Promise<FeatureExtractionPipeline>;
    return this.extractor;
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const extractor = await this.load();
    const out = await extractor(
      texts.map((t) => `query: ${t}`),
      { pooling: 'mean', normalize: true },
    );
    const vectors = out.tolist() as number[][];
    for (const v of vectors)
      if (v.length !== this.params.dimensions)
        throw new Error(
          `embedding has ${v.length} dims, expected ${this.params.dimensions}`,
        );
    return vectors;
  }

  async embedQuery(text: string): Promise<number[]> {
    return (await this.embedDocuments([text]))[0];
  }
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0,
    na = 0,
    nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}
