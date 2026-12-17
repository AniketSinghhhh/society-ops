import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import type { AuditService } from './audit.service.js';
import type { TicketsService } from '../tickets/tickets.service.js';
import type { MessagingService } from '../messaging/messaging.service.js';
import type { IntakeParse } from '../llm/schemas.js';
import type { ResolvedLocation } from '../tickets/dedupe.js';
import { PRIORITIES } from '../common/domain.js';

/**
 * The agent's tools. They are LangChain tools (typed with zod, invokable,
 * bindable to a model), but in SocietyOps they are called by deterministic
 * graph nodes — never chosen by the LLM. That is the core prompt-injection
 * defence: no text a resident writes can make the system call close/escalate.
 * Every invocation is written to the audit trail.
 */

export interface ToolDeps {
  audit: AuditService;
  tickets: TicketsService;
  messaging: MessagingService;
  // Added by later phases (routing / SLA). Optional so the toolkit composes.
  assignVendor?: (args: AssignVendorArgs) => Promise<unknown>;
  scheduleSla?: (args: ScheduleSlaArgs) => Promise<unknown>;
  escalate?: (args: EscalateArgs) => Promise<unknown>;
}

const participant = z
  .string()
  .regex(/^(resident:[\w-]+|vendor:[\w-]+|manager|committee)$/);

export const createTicketArgs = z.object({
  messageId: z.string(),
  residentId: z.string(),
  parse: z.custom<IntakeParse>((v) => typeof v === 'object' && v !== null),
  location: z.custom<ResolvedLocation>(
    (v) => typeof v === 'object' && v !== null,
  ),
  priority: z.enum(PRIORITIES),
  safetyRisk: z.boolean(),
  slaDueAt: z.string().describe('ISO time'),
  issueEmbedding: z.array(z.number()),
});

export const mergeTicketArgs = z.object({
  ticketId: z.string(),
  messageId: z.string(),
  residentId: z.string(),
  similarity: z.number(),
  reason: z.string(),
});

export const sendMessageArgs = z.object({
  to: z.array(participant).min(1),
  text: z.string().min(1).max(1000),
  ticketId: z.string().nullable().optional(),
  meta: z.record(z.string(), z.unknown()).optional(),
});

export const assignVendorArgs = z.object({
  ticketId: z.string(),
  vendorId: z.string().nullable().describe('null = needs manual triage'),
  reason: z.string(),
  category: z.string().optional(),
});
export type AssignVendorArgs = z.infer<typeof assignVendorArgs>;

export const scheduleSlaArgs = z.object({
  ticketId: z.string(),
  kind: z.enum(['escalation', 'auto_close']),
  level: z.number().int().min(0).max(3).optional(),
  at: z.string().describe('ISO time the timer fires'),
});
export type ScheduleSlaArgs = z.infer<typeof scheduleSlaArgs>;

export const escalateArgs = z.object({
  ticketId: z.string(),
  level: z.number().int().min(1).max(3),
  target: z.enum(['VENDOR', 'MANAGER', 'COMMITTEE']),
  reason: z.string(),
  alsoNotify: z.array(participant).optional(),
});
export type EscalateArgs = z.infer<typeof escalateArgs>;

export function createToolkit(
  deps: ToolDeps,
  run: { runId: string; ticketId: () => string | null },
) {
  const audited = <S extends z.ZodType, R>(
    name: string,
    description: string,
    schema: S,
    fn: (args: z.infer<S>) => Promise<R>,
  ) =>
    tool(
      async (args: z.infer<S>) => {
        const t0 = Date.now();
        try {
          const out = await fn(args);
          await deps.audit.record({
            runId: run.runId,
            ticketId:
              (args as { ticketId?: string }).ticketId ?? run.ticketId(),
            kind: 'TOOL',
            name,
            input: args,
            output: out,
            durationMs: Date.now() - t0,
          });
          return out;
        } catch (e) {
          await deps.audit.record({
            runId: run.runId,
            ticketId: run.ticketId(),
            kind: 'TOOL',
            name,
            input: args,
            error: (e as Error).message,
            durationMs: Date.now() - t0,
          });
          throw e;
        }
      },
      { name, description, schema: schema as unknown as z.ZodObject },
    );

  const missing = (n: string) => () =>
    Promise.reject(new Error(`${n} not wired`));

  return {
    create_ticket: audited(
      'create_ticket',
      'Create a new work order from a parsed complaint',
      createTicketArgs,
      async (a) => {
        const t = await deps.tickets.create({
          messageId: a.messageId,
          residentId: a.residentId,
          parse: a.parse,
          location: a.location,
          priority: a.priority,
          safetyRisk: a.safetyRisk,
          slaDueAt: new Date(a.slaDueAt),
          issueEmbedding: a.issueEmbedding,
        });
        return {
          ticketId: t.id,
          number: t.number,
          status: t.status,
          slaDueAt: t.slaDueAt,
        };
      },
    ),
    merge_ticket: audited(
      'merge_ticket',
      'Attach a duplicate report to an existing open ticket',
      mergeTicketArgs,
      async (a) => {
        const r = await deps.tickets.merge(
          a.ticketId,
          a.residentId,
          a.messageId,
          a.similarity,
          a.reason,
        );
        return {
          ticketId: r.ticket.id,
          number: r.ticket.number,
          reporterCount: r.ticket.reporterCount,
          newReporter: r.newReporter,
          reopened: r.reopened,
        };
      },
    ),
    send_message: audited(
      'send_message',
      'Send a message to residents, a vendor, the manager or the committee',
      sendMessageArgs,
      async (a) => {
        const receipts = await deps.messaging.sendMany(
          a.to as Parameters<MessagingService['sendMany']>[0],
          a.text,
          { ticketId: a.ticketId ?? null, meta: a.meta },
        );
        return { delivered: receipts.length, channel: receipts[0]?.channel };
      },
    ),
    assign_vendor: audited(
      'assign_vendor',
      'Assign the ticket to a vendor (or mark for manual triage)',
      assignVendorArgs,
      deps.assignVendor ?? missing('assign_vendor'),
    ),
    schedule_sla: audited(
      'schedule_sla',
      'Schedule an SLA escalation or auto-close timer',
      scheduleSlaArgs,
      deps.scheduleSla ?? missing('schedule_sla'),
    ),
    escalate: audited(
      'escalate',
      'Escalate a ticket up the chain (vendor -> manager -> committee)',
      escalateArgs,
      deps.escalate ?? missing('escalate'),
    ),
  };
}

export type Toolkit = ReturnType<typeof createToolkit>;
