import { Injectable, Logger } from '@nestjs/common';
import { LlmService } from '../llm/llm.service.js';
import type { IntakeParse } from '../llm/schemas.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { intakePrompt } from './prompts.js';
import {
  detectInjection,
  detectSafety,
  isObviousSpam,
  ruleParse,
  type SafetyHit,
} from './rule-parser.js';

export type ParseSource =
  `llm:${string}` | 'rules' | 'rules:spam' | 'cache' | 'fastpath';

export interface ParseResult {
  parse: IntakeParse;
  source: ParseSource;
  safetyHit: SafetyHit | null;
  llm?:
    | {
        model: string;
        usedFallbackModel: boolean;
        latencyMs: number;
        attempts: number;
      }
    | { failed: string };
}

const clamp01 = (n: number) =>
  Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));

@Injectable()
export class IntakeParserService {
  private readonly log = new Logger(IntakeParserService.name);

  constructor(
    private readonly llm: LlmService,
    private readonly prisma: PrismaService,
  ) {}

  async parse(
    text: string,
    normalized: string,
    home: { flatId: string; towerId: string; floor: number } | null,
    clarification?: { original: string },
  ): Promise<ParseResult> {
    const fullText = clarification
      ? `${clarification.original}\n${text}`
      : text;
    const safetyHit = detectSafety(fullText);

    // 1. Obvious spam (links + promo words, no facility keywords): never spend LLM quota.
    if (!safetyHit && isObviousSpam(fullText))
      return { parse: ruleParse(fullText), source: 'rules:spam', safetyHit };

    // 2. Identical text parsed by the LLM in the last 30 min: reuse it.
    if (!clarification) {
      const cached = await this.prisma.db.message.findFirst({
        where: {
          normalizedText: normalized,
          parseSource: { startsWith: 'llm:' },
          createdAt: { gte: new Date(Date.now() - 30 * 60_000) },
        },
        orderBy: { createdAt: 'desc' },
        select: { parsed: true },
      });
      if (cached?.parsed)
        return {
          parse: cached.parsed as unknown as IntakeParse,
          source: 'cache',
          safetyHit,
        };
    }

    // 3. LLM (queued + rate limited). Safety-looking messages jump the queue
    //    and only wait briefly before falling back to rules.
    const out = await this.llm.structured(
      'intake_parse',
      intakePrompt(text, home, clarification),
      {
        priority: safetyHit ? 1 : 5,
        waitMs: safetyHit ? 8_000 : undefined,
        lowReasoning: true,
      },
    );
    if (out.ok) {
      const p = out.data;
      p.confidence = clamp01(p.confidence);
      // Belt and braces: injection flag from rules too.
      p.containsInstructions =
        p.containsInstructions || detectInjection(fullText);
      return {
        parse: p,
        source: `llm:${out.model}`,
        safetyHit,
        llm: {
          model: out.model,
          usedFallbackModel: out.usedFallbackModel,
          latencyMs: out.latencyMs,
          attempts: out.attempts,
        },
      };
    }

    // 4. Rule-based keyword categoriser.
    this.log.warn(
      `LLM unavailable (${out.reason.slice(0, 120)}); using rule-based parser`,
    );
    await this.llm.bump('rule_fallback');
    return {
      parse: ruleParse(fullText),
      source: 'rules',
      safetyHit,
      llm: { failed: out.reason },
    };
  }
}
