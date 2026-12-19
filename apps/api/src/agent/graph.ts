import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import type { AgentEvent } from './agent-events.js';
import type { AuditService } from './audit.service.js';
import { createToolkit, type ToolDeps, type Toolkit } from './tools.js';
import type { RedisLock } from './locks.js';
import type { Db } from '../prisma/prisma.factory.js';
import type { IntakeParse } from '../llm/schemas.js';
import type {
  IntakeParserService,
  ParseSource,
} from '../intake/intake-parser.service.js';
import type { EmbeddingService } from '../llm/embedding.service.js';
import type { DedupeService } from '../tickets/dedupe.service.js';
import {
  resolveLocation,
  type DedupeDecision,
  type ResidentHome,
  type ResolvedLocation,
} from '../tickets/dedupe.js';
import { detectSafety, extractLocation } from '../intake/rule-parser.js';
import { callButtons, helpdeskContacts } from '../common/contacts.js';
import {
  PRIORITY_LABEL,
  priorityFor,
  residentParticipant,
  type Priority,
  type Category,
  type Participant,
} from '../common/domain.js';
import { normalizeText } from '../common/text.js';
import { fmtIst } from '../common/time.js';
import { computeDue, type SlaPolicy } from '../sla/sla-policy.js';
import { toVectorLiteral } from '../prisma/prisma.factory.js';
import { nextEscalation, policyFor } from '../sla/sla-policy.js';
import type { RouteResult } from '../routing/routing.service.js';
import { vendorParticipant } from '../common/domain.js';
import type { VendorUpdateResult } from '../vendors/vendor-update-parser.service.js';
import {
  CLOSE_CONFIRM_REPLY,
  NOT_FIXED_REPLY,
  classifyFeedback,
} from '../intake/rule-parser.js';

export interface AgentDeps extends ToolDeps {
  db: Db;
  audit: AuditService;
  parser: IntakeParserService;
  embeddings: EmbeddingService;
  dedupe: DedupeService;
  lock: RedisLock;
  slaPolicies: () => Promise<SlaPolicy[]>;
  bumpLlmStat: (s: 'skipped_fastpath') => Promise<void>;
  route: (
    t: { category: string; summary: string; safetyRisk: boolean },
    originalText: string,
  ) => Promise<RouteResult>;
  parseVendorUpdate: (
    text: string,
    t: { number: number; summary: string; status: string },
  ) => Promise<VendorUpdateResult>;
  cancelTimers: (
    ticketId: string,
    which: 'escalation' | 'auto_close' | 'all',
  ) => Promise<number>;
  cfg: { clarifyConfidence: number; autoCloseHours: number };
}

interface InboundCtx {
  messageId: string;
  residentId: string;
  text: string;
  home: ResidentHome | null;
  clarifiesId: string | null;
  originalText: string | null;
}

// ── graph state ──────────────────────────────────────────────────────────
const last = <T>(init: () => T) =>
  Annotation<T>({ reducer: (_a, b) => b, default: init });

export const AgentState = Annotation.Root({
  event: Annotation<AgentEvent>(),
  runId: Annotation<string>(),
  inbound: last<InboundCtx | null>(() => null),
  parsed: last<IntakeParse | null>(() => null),
  parseSource: last<ParseSource | null>(() => null),
  safety: last<{ risk: boolean; reason: string | null; by: string } | null>(
    () => null,
  ),
  fastPath: last<{ ticketId: string; similarity: number } | null>(() => null),
  location: last<ResolvedLocation | null>(() => null),
  issueEmbedding: last<number[] | null>(() => null),
  dedupeDecision: last<DedupeDecision | null>(() => null),
  lock: last<{ key: string; token: string } | null>(() => null),
  ticketId: last<string | null>(() => null),
  merged: last<{
    newReporter: boolean;
    reopened: boolean;
    reporterCount: number;
  } | null>(() => null),
  routed: last<RouteResult | null>(() => null),
  vendorUpdate: last<VendorUpdateResult | null>(() => null),
  feedback: last<'confirmed' | 'not_fixed' | 'unclear' | null>(() => null),
  outcome: last<string>(() => 'pending'),
  done: last<boolean>(() => false),
});
export type State = typeof AgentState.State;
type Update = Partial<State>;

// ── helpers ──────────────────────────────────────────────────────────────
/** Safety ticket about a person at risk from a person / medical, not the building. */
function isPersonalSafety(t: { safetyRisk: boolean; category: string }) {
  return t.safetyRisk && t.category === 'SECURITY';
}

const HAZARD_ADVICE: Record<string, string> = {
  GAS: 'Do not use switches, lighters or flames nearby; open windows and keep away.',
  FIRE_SAFETY: 'Use the stairs, not the lift, and move away from smoke.',
  LIFT: 'Please do not use that lift until it is cleared.',
  ELECTRICAL: 'Keep away from the exposed wiring and do not touch it.',
  CIVIL: 'Keep away from the damaged area.',
};
function parseFromTicket(
  t: {
    category: string;
    issue: string;
    summary: string;
    towerId: string | null;
    scope: string;
    commonArea: string | null;
    urgency: string;
  },
  similarity: number,
  language: IntakeParse['language'],
): IntakeParse {
  return {
    kind: 'complaint',
    category: t.category as Category,
    issue: t.issue,
    summary: t.summary,
    tower: t.towerId as IntakeParse['tower'],
    floor: null,
    flatNumber: null,
    commonArea: t.commonArea as IntakeParse['commonArea'],
    scope: t.scope as IntakeParse['scope'],
    assetHint: null,
    urgency: t.urgency as IntakeParse['urgency'],
    safetyRisk: false,
    safetyReason: null,
    confidence: Math.min(0.99, similarity),
    clarifyingQuestion: null,
    language,
    containsInstructions: false,
  };
}

const REJECT_REPLIES: Record<string, string> = {
  spam: 'This helpdesk only handles facility complaints for the society, so we have not logged this message.',
  abusive:
    "We're here to help. Please describe the facility problem (what, where) and we'll get it fixed.",
  irrelevant:
    'Hi! To report a problem, tell us what is wrong and where, e.g. "No water in B-1203 since morning" or "Lift 2 in Tower C not working".',
};

/**
 * Build the SocietyOps agent graph. One graph, entered by every event type;
 * a ticket's long-running state lives in Postgres, so "await vendor update /
 * SLA breach" is the graph being re-entered by the next event for that ticket
 * (no in-memory checkpoint has to survive for hours or across restarts).
 */
export function buildAgentGraph(deps: AgentDeps) {
  const toolkits = new Map<string, { tk: Toolkit; ticketId: string | null }>();
  const tools = (s: State): Toolkit => {
    let entry = toolkits.get(s.runId);
    if (!entry) {
      const holder: { tk?: Toolkit; ticketId: string | null } = {
        ticketId: s.ticketId,
      };
      holder.tk = createToolkit(deps, {
        runId: s.runId,
        ticketId: () => holder.ticketId,
      });
      entry = holder as { tk: Toolkit; ticketId: string | null };
      toolkits.set(s.runId, entry);
    }
    entry.ticketId = s.ticketId;
    return entry.tk;
  };

  /** Wrap a node so its input summary, output and timing land in the audit trail. */
  const node =
    (name: string, fn: (s: State) => Promise<Update>) =>
    async (s: State): Promise<Update> => {
      const t0 = Date.now();
      try {
        const out = await fn(s);
        await deps.audit.record({
          runId: s.runId,
          ticketId: out.ticketId ?? s.ticketId,
          kind: 'NODE',
          name,
          input: nodeInput(name, s),
          output: out,
          durationMs: Date.now() - t0,
        });
        return out;
      } catch (e) {
        await deps.audit.record({
          runId: s.runId,
          ticketId: s.ticketId,
          kind: 'NODE',
          name,
          input: nodeInput(name, s),
          error: (e as Error).message,
          durationMs: Date.now() - t0,
        });
        throw e;
      }
    };

  const heldLocks = new Map<string, { key: string; token: string }>();
  const releaseLock = async (s: State) => {
    const l = heldLocks.get(s.runId) ?? s.lock;
    heldLocks.delete(s.runId);
    if (l) await deps.lock.release(l.key, l.token);
  };

  // ── inbound message path ──
  const parse = node('parse', async (s) => {
    const ev = s.event as Extract<AgentEvent, { type: 'inbound_message' }>;
    const msg = await deps.db.message.findUniqueOrThrow({
      where: { id: ev.messageId },
      include: { resident: { include: { flat: true } } },
    });
    if (!['RECEIVED', 'PROCESSING'].includes(msg.status))
      return { outcome: `already processed (${msg.status})`, done: true };
    await deps.db.message.update({
      where: { id: msg.id },
      data: { status: 'PROCESSING' },
    });

    const home: ResidentHome | null = msg.resident
      ? {
          flatId: msg.resident.flatId,
          towerId: msg.resident.flat.towerId,
          floor: msg.resident.flat.floor,
        }
      : null;
    const original = ev.clarifiesId
      ? await deps.db.message.findUnique({ where: { id: ev.clarifiesId } })
      : null;
    const inbound: InboundCtx = {
      messageId: msg.id,
      residentId: msg.residentId!,
      text: msg.text,
      home,
      clarifiesId: original?.id ?? null,
      originalText: original?.text ?? null,
    };

    const fullText = original ? `${original.text}\n${msg.text}` : msg.text;
    const rawEmbedding = await deps.embeddings.embed(fullText);
    await deps.db
      .$executeRaw`UPDATE "Message" SET embedding = ${toVectorLiteral(rawEmbedding)}::vector WHERE id = ${msg.id}`;

    // Fast path: near-identical to a report already on an open tower/common ticket -> skip the LLM.
    if (!original && !detectSafety(msg.text)) {
      const tower = extractLocation(msg.text).tower ?? home?.towerId ?? null;
      const fp = await deps.dedupe.fastPath(rawEmbedding, tower, new Date());
      if (fp) {
        const t = await deps.db.ticket.findUniqueOrThrow({
          where: { id: fp.ticketId },
        });
        const p = parseFromTicket(t, fp.similarity, 'en');
        await deps.db.message.update({
          where: { id: msg.id },
          data: {
            parsed: p as object,
            parseSource: 'fastpath',
            kind: 'complaint',
          },
        });
        await deps.bumpLlmStat('skipped_fastpath');
        return {
          inbound,
          parsed: p,
          parseSource: 'fastpath',
          fastPath: { ticketId: fp.ticketId, similarity: fp.similarity },
        };
      }
    }

    const r = await deps.parser.parse(
      msg.text,
      normalizeText(fullText),
      home,
      original ? { original: original.text } : undefined,
    );
    if (r.llm)
      await deps.audit.record({
        runId: s.runId,
        kind: 'LLM',
        name: 'intake_parse',
        input: { text: msg.text, clarification: Boolean(original) },
        output: { source: r.source, ...r.llm, parse: r.parse },
        durationMs: 'latencyMs' in r.llm ? r.llm.latencyMs : undefined,
      });
    await deps.db.message.update({
      where: { id: msg.id },
      data: {
        parsed: r.parse as object,
        parseSource: r.source,
        kind: r.parse.kind,
      },
    });
    return { inbound, parsed: r.parse, parseSource: r.source };
  });

  const safetyCheck = node('safety_check', async (s) => {
    const p = { ...s.parsed! };
    const text = s.inbound!.originalText
      ? `${s.inbound!.originalText}\n${s.inbound!.text}`
      : s.inbound!.text;
    const regex = detectSafety(text);
    // Recall over precision: either the LLM or the deterministic patterns can raise it.
    // A report that someone is being hurt counts even if the parser filed it
    // as "abusive" (it contains violent words): a missed emergency is worse.
    const ruleCounts =
      regex &&
      (p.kind === 'complaint' ||
        s.parseSource?.startsWith('rules') ||
        (regex.personal && p.kind === 'abusive'));
    const risk = p.safetyRisk || Boolean(ruleCounts);
    if (risk) {
      p.kind = 'complaint';
      p.urgency = 'CRITICAL';
      p.safetyRisk = true;
      if (regex && p.category === 'OTHER') p.category = regex.category;
      if (regex?.personal && ruleCounts) {
        p.category = 'SECURITY';
        if (p.scope !== 'COMMON') p.scope = 'FLAT';
        if (!p.issue || s.parsed!.kind !== 'complaint') {
          p.issue = 'personal safety emergency';
          p.summary = 'Personal safety emergency — help needed';
        }
      }
      p.safetyReason = p.safetyReason ?? regex?.reason ?? 'safety risk';
    }
    const by =
      p.safetyRisk && s.parsed!.safetyRisk && regex
        ? 'llm+rules'
        : s.parsed!.safetyRisk
          ? 'llm'
          : regex
            ? 'rules'
            : 'none';
    return {
      parsed: p,
      safety: { risk, reason: risk ? p.safetyReason : null, by },
    };
  });

  const afterSafety = (s: State) => {
    if (s.done) return END;
    const p = s.parsed!;
    if (!s.safety!.risk && p.kind !== 'complaint') return 'reject';
    if (
      !s.safety!.risk &&
      s.parseSource !== 'fastpath' &&
      !s.inbound!.clarifiesId &&
      p.confidence < deps.cfg.clarifyConfidence
    )
      return 'clarify';
    return 'dedupe';
  };

  const reject = node('reject', async (s) => {
    const p = s.parsed!;
    await deps.db.message.update({
      where: { id: s.inbound!.messageId },
      data: { status: 'REJECTED', processedAt: new Date() },
    });
    await tools(s).send_message.invoke({
      to: [residentParticipant(s.inbound!.residentId)],
      text: REJECT_REPLIES[p.kind] ?? REJECT_REPLIES.irrelevant,
    });
    return {
      outcome: `not routed: ${p.kind}${p.containsInstructions ? ' (contained instructions — ignored)' : ''}`,
      done: true,
    };
  });

  const clarify = node('clarify', async (s) => {
    const p = s.parsed!;
    const question =
      p.clarifyingQuestion?.trim() ||
      'Could you tell us a little more — what exactly is not working, and where (tower / flat / common area)?';
    await deps.db.message.update({
      where: { id: s.inbound!.messageId },
      data: { status: 'CLARIFY', processedAt: new Date() },
    });
    await tools(s).send_message.invoke({
      to: [residentParticipant(s.inbound!.residentId)],
      text: `🤔 ${question}`,
      meta: { kind: 'clarification', messageId: s.inbound!.messageId },
    });
    return {
      outcome: `asked clarifying question (confidence ${p.confidence.toFixed(2)})`,
      done: true,
    };
  });

  const dedupe = node('dedupe', async (s) => {
    const p = s.parsed!;
    let location = resolveLocation(p, s.inbound!.home);
    if (s.fastPath) {
      const t = await deps.db.ticket.findUniqueOrThrow({
        where: { id: s.fastPath.ticketId },
      });
      location = { ...location, assetId: t.assetId };
    }
    const issueEmbedding = await deps.embeddings.embed(p.issue);
    await deps.db
      .$executeRaw`UPDATE "Message" SET "issueEmbedding" = ${toVectorLiteral(issueEmbedding)}::vector WHERE id = ${s.inbound!.messageId}`;
    // One lock per location bucket (not per category): simultaneous reports of
    // the same problem in a tower run dedupe+create one at a time, even when
    // the parser labels them differently, so the second one sees the first
    // one's ticket and merges instead of creating a twin.
    const key = `dedupe:${location.locationKey}`;
    const token = await deps.lock.acquire(key);
    heldLocks.set(s.runId, { key, token });
    const { decision, candidates } = await deps.dedupe.findDuplicate(
      {
        category: p.category,
        locationKey: location.locationKey,
        assetId: location.assetId,
        now: new Date(),
        safetyRisk: s.safety!.risk,
      },
      issueEmbedding,
    );
    await deps.audit.record({
      runId: s.runId,
      kind: 'DECISION',
      name: 'dedupe_decision',
      input: {
        category: p.category,
        locationKey: location.locationKey,
        assetId: location.assetId,
        issue: p.issue,
        candidates,
      },
      output: decision,
    });
    return {
      location,
      issueEmbedding,
      dedupeDecision: decision,
      lock: { key, token },
    };
  });

  const merge = node('merge_ticket', async (s) => {
    const d = s.dedupeDecision as Extract<DedupeDecision, { duplicate: true }>;
    try {
      const r = (await tools(s).merge_ticket.invoke({
        ticketId: d.ticketId,
        messageId: s.inbound!.messageId,
        residentId: s.inbound!.residentId,
        similarity: d.similarity,
        reason: d.reason,
      })) as { reporterCount: number; newReporter: boolean; reopened: boolean };
      if (r.reopened)
        await reopenTicket(
          s,
          d.ticketId,
          'a resident reported it again after it was marked resolved',
        );
      return {
        ticketId: d.ticketId,
        merged: r,
        outcome: `merged into existing ticket (${r.reporterCount} reporters)${r.reopened ? ', reopened' : ''}`,
      };
    } finally {
      await releaseLock(s);
    }
  });

  const createTicket = node('create_ticket', async (s) => {
    const p = s.parsed!;
    try {
      const priority = priorityFor(p.urgency, s.safety!.risk);
      const due = computeDue(priority, new Date(), await deps.slaPolicies());
      const r = (await tools(s).create_ticket.invoke({
        messageId: s.inbound!.messageId,
        residentId: s.inbound!.residentId,
        parse: p,
        location: s.location!,
        priority,
        safetyRisk: s.safety!.risk,
        slaDueAt: due.toISOString(),
        issueEmbedding: s.issueEmbedding!,
      })) as { ticketId: string; number: number };
      return {
        ticketId: r.ticketId,
        outcome: `created ticket #${r.number} (${priority})`,
      };
    } finally {
      await releaseLock(s);
    }
  });

  /** "Me too" from the tower notice board: attach the resident to that exact ticket. */
  const joinTicket = node('join_ticket', async (s) => {
    const ev = s.event as Extract<AgentEvent, { type: 'join_ticket' }>;
    const msg = await deps.db.message.findUniqueOrThrow({
      where: { id: ev.messageId },
    });
    const residentId = msg.residentId!;
    const inbound: InboundCtx = {
      messageId: msg.id,
      residentId,
      text: msg.text,
      home: null,
      clarifiesId: null,
      originalText: null,
    };
    const t = await deps.db.ticket.findUniqueOrThrow({
      where: { id: ev.ticketId },
    });
    if (t.status === 'CLOSED') {
      await deps.db.message.update({
        where: { id: msg.id },
        data: { status: 'REJECTED', processedAt: new Date() },
      });
      await tools(s).send_message.invoke({
        to: [residentParticipant(residentId)],
        text: `Ticket #${t.number} was already closed. If the problem is back, tell us here and we'll open it again.`,
        ticketId: t.id,
      });
      return { inbound, outcome: 'join refused: ticket closed', done: true };
    }
    const r = (await tools(s).merge_ticket.invoke({
      ticketId: t.id,
      messageId: msg.id,
      residentId,
      similarity: 1,
      reason: 'resident pressed "Me too" on the tower notice board',
    })) as { reporterCount: number; newReporter: boolean; reopened: boolean };
    if (r.reopened)
      await reopenTicket(
        s,
        t.id,
        'a resident reported it again after it was marked resolved',
      );
    return {
      inbound,
      ticketId: t.id,
      merged: r,
      outcome: `joined existing ticket (${r.reporterCount} reporters)`,
    };
  });

  /** Resolved ticket reported again / resident says not fixed: back to the vendor with a fresh (shorter) SLA. */
  const reopenTicket = async (s: State, ticketId: string, why: string) => {
    const t = await deps.db.ticket.findUniqueOrThrow({
      where: { id: ticketId },
      include: { vendor: true },
    });
    const policy = policyFor(t.priority, await deps.slaPolicies());
    const due = new Date(Date.now() + (policy.resolveMinutes / 2) * 60_000);
    await deps.db.ticket.update({
      where: { id: ticketId },
      data: { status: 'IN_PROGRESS', resolvedAt: null, slaDueAt: due },
    });
    await tools(s).schedule_sla.invoke({
      ticketId,
      kind: 'escalation',
      level: t.escalationLevel,
      at: due.toISOString(),
    });
    const to: Participant[] = [
      'manager',
      ...(t.vendorId ? [vendorParticipant(t.vendorId)] : []),
    ];
    await tools(s).send_message.invoke({
      to,
      text: `↩️ Ticket #${t.number} (${t.summary}) REOPENED: ${why}. New target ${fmtIst(due)}.`,
      ticketId,
      meta: { kind: 'reopened' },
    });
  };

  const route = node('route', async (s) => {
    const t = await deps.db.ticket.findUniqueOrThrow({
      where: { id: s.ticketId! },
    });
    const text = s.inbound!.originalText
      ? `${s.inbound!.originalText}\n${s.inbound!.text}`
      : s.inbound!.text;
    const r = await deps.route(
      { category: t.category, summary: t.summary, safetyRisk: t.safetyRisk },
      text,
    );
    if (r.llmUsed)
      await deps.audit.record({
        runId: s.runId,
        ticketId: t.id,
        kind: 'LLM',
        name: 'category_pick',
        input: { category: t.category, summary: t.summary },
        output: r.recategorised ?? {
          result: 'no confident category: manual triage',
        },
      });
    const a = (await tools(s).assign_vendor.invoke({
      ticketId: t.id,
      vendorId: r.vendorId,
      reason: r.reason,
      category: r.recategorised ? r.category : undefined,
    })) as { vendorName: string | null };
    if (r.vendorId) {
      const card = `${t.safetyRisk ? '🚨 EMERGENCY ' : '🔧 New '}job #${t.number} [${PRIORITY_LABEL[t.priority as Priority] ?? t.priority}]: ${t.summary}.${t.flatId ? ` Flat ${t.flatId}.` : ''} Resolve by ${fmtIst(t.slaDueAt)}. Reply here with updates, e.g. "on the way", "parts aayenge kal", "done".`;
      await tools(s).send_message.invoke({
        to: [vendorParticipant(r.vendorId)],
        text: card,
        ticketId: t.id,
        meta: {
          kind: 'job',
          quickReplies: ['On the way', 'Parts aayenge kal', 'Done, fixed'],
        },
      });
    } else {
      await tools(s).send_message.invoke({
        to: ['manager'],
        text: `🗂️ Needs triage: #${t.number} "${t.summary}" — ${r.reason}.`,
        ticketId: t.id,
        meta: { kind: 'triage' },
      });
    }
    return {
      routed: r,
      outcome: `${s.outcome}; ${a.vendorName ? `assigned to ${a.vendorName}` : 'needs manual triage'}`,
    };
  });

  const escalateSafety = node('escalate_safety', async (s) => {
    const t = await deps.db.ticket.findUniqueOrThrow({
      where: { id: s.ticketId! },
    });
    await tools(s).escalate.invoke({
      ticketId: t.id,
      level: 2,
      target: 'MANAGER',
      reason: `SAFETY — ${s.safety!.reason ?? 'safety risk'}; bypassed normal queue`,
      alsoNotify: [
        ...(t.vendorId ? [vendorParticipant(t.vendorId)] : []),
        ...(isPersonalSafety(t) ? (['committee'] as const) : []),
      ],
    });
    return {
      outcome: `${s.outcome}; safety escalation sent to manager${t.vendorId ? ' + vendor' : ''}`,
    };
  });

  /**
   * Building hazard (gas, fire, trapped in lift, live wire, collapse): alert
   * every resident of the tower (all towers for a common area) so they stay
   * clear and can help. Personal-safety reports are NOT broadcast: naming a
   * flat where abuse is happening can put the person at more risk. Those go
   * to the manager, committee and security only.
   */
  const broadcastAlert = node('broadcast_alert', async (s) => {
    const t = await deps.db.ticket.findUniqueOrThrow({
      where: { id: s.ticketId! },
    });
    if (isPersonalSafety(t))
      return {
        outcome: `${s.outcome}; personal safety: not broadcast (privacy)`,
      };
    const reporters = new Set(
      (await deps.tickets.reporterParticipants(t.id)) as string[],
    );
    const residents = await deps.db.resident.findMany({
      where: t.towerId ? { flat: { towerId: t.towerId } } : undefined,
      select: { id: true },
    });
    const to = residents
      .map((r) => residentParticipant(r.id))
      .filter((p) => !reporters.has(p));
    if (!to.length) return {};
    const where = t.towerId ? `Tower ${t.towerId}` : 'Society';
    const c = helpdeskContacts();
    await tools(s).send_message.invoke({
      to,
      text: `🚨 Safety alert — ${where}: ${t.summary} (ticket #${t.number}). The team and manager are on it. ${HAZARD_ADVICE[t.category] ?? 'Please keep away from the area.'} Help desk: ${c.helpdesk.phone}. If anyone is in danger, call 112.`,
      ticketId: t.id,
      meta: { kind: 'tower_alert', call: callButtons() },
    });
    return {
      outcome: `${s.outcome}; safety alert sent to ${to.length} resident(s) of ${where}`,
    };
  });

  const scheduleSla = node('schedule_sla', async (s) => {
    const t = await deps.db.ticket.findUniqueOrThrow({
      where: { id: s.ticketId! },
    });
    await tools(s).schedule_sla.invoke({
      ticketId: t.id,
      kind: 'escalation',
      level: t.escalationLevel,
      at: t.slaDueAt.toISOString(),
    });
    return {};
  });

  // ── SLA breach path ──
  const handleBreach = node('sla_breach', async (s) => {
    const ev = s.event as Extract<AgentEvent, { type: 'sla_breach' }>;
    const t = await deps.db.ticket.findUnique({ where: { id: ev.ticketId } });
    if (!t) return { outcome: 'ticket gone; timer ignored', done: true };
    if (['RESOLVED', 'CLOSED'].includes(t.status))
      return {
        outcome: `ticket ${t.status.toLowerCase()}; timer ignored`,
        done: true,
      };
    if (t.escalationLevel !== ev.level)
      return {
        outcome: `stale timer (level ${ev.level}, ticket at ${t.escalationLevel}); ignored`,
        done: true,
      };
    const policy = policyFor(t.priority, await deps.slaPolicies());
    const step = nextEscalation(t.escalationLevel, policy);
    if (!step)
      return { outcome: 'already at top of escalation chain', done: true };
    await tools(s).escalate.invoke({
      ticketId: t.id,
      level: step.level,
      target: step.target,
      reason: `SLA breached (target ${fmtIst(t.slaDueAt)})`,
    });
    if (step.nextAfterMin !== null)
      await tools(s).schedule_sla.invoke({
        ticketId: t.id,
        kind: 'escalation',
        level: step.level,
        at: new Date(Date.now() + step.nextAfterMin * 60_000).toISOString(),
      });
    if (step.target !== 'VENDOR') {
      const reporters = await deps.tickets.reporterParticipants(t.id);
      await tools(s).send_message.invoke({
        to: reporters,
        text: `⏱️ Ticket #${t.number} (${t.summary}) is past its target time. It has been escalated to the ${step.target === 'MANAGER' ? 'facility manager' : 'RWA committee'}.`,
        ticketId: t.id,
        meta: { kind: 'escalation_notice' },
      });
    }
    return {
      ticketId: t.id,
      outcome: `escalated to level ${step.level} (${step.target})`,
      done: true,
    };
  });

  // ── vendor update path ──
  const STATUS_LABEL: Record<string, string> = {
    ACKNOWLEDGED: 'acknowledged',
    IN_PROGRESS: 'in progress',
    AWAITING_PARTS: 'awaiting parts',
    RESOLVED: 'resolved',
    CANNOT_FIX: 'needs manager approval',
  };

  const vendorUpdate = node('vendor_update', async (s) => {
    const ev = s.event as Extract<AgentEvent, { type: 'vendor_update' }>;
    const t = await deps.db.ticket.findUnique({ where: { id: ev.ticketId } });
    if (!t || t.vendorId !== ev.vendorId)
      return {
        outcome: 'update for a job not assigned to this vendor; ignored',
        done: true,
      };
    if (t.status === 'CLOSED') {
      await tools(s).send_message.invoke({
        to: [vendorParticipant(ev.vendorId)],
        text: `Job #${t.number} is already closed. Thanks!`,
        ticketId: t.id,
      });
      return { outcome: 'ticket already closed', done: true };
    }
    const u = await deps.parseVendorUpdate(ev.text, t);
    if (u.llm)
      await deps.audit.record({
        runId: s.runId,
        ticketId: t.id,
        kind: 'LLM',
        name: 'vendor_update',
        input: { text: ev.text },
        output: {
          source: u.source,
          ...u.llm,
          status: u.status,
          eta: u.eta,
          residentNote: u.residentNote,
        },
        durationMs: 'latencyMs' in u.llm ? u.llm.latencyMs : undefined,
      });
    const status =
      u.status === 'RESOLVED'
        ? 'RESOLVED'
        : u.status === 'IN_PROGRESS'
          ? 'IN_PROGRESS'
          : u.status === 'AWAITING_PARTS'
            ? 'AWAITING_PARTS'
            : t.status;
    await deps.db.ticket.update({
      where: { id: t.id },
      data: {
        status,
        eta: u.eta ?? t.eta,
        ...(status === 'RESOLVED' ? { resolvedAt: new Date() } : {}),
      },
    });
    await deps.tickets.addEvent(
      t.id,
      'VENDOR_UPDATE',
      `vendor:${ev.vendorId}`,
      {
        text: ev.text,
        parsedStatus: u.status,
        eta: u.eta,
        source: u.source,
        residentNote: u.residentNote,
      },
    );
    const etaTxt = u.eta ? `, ETA ${fmtIst(u.eta)}` : '';
    await tools(s).send_message.invoke({
      to: [vendorParticipant(ev.vendorId)],
      text: `✅ Noted for #${t.number}: ${STATUS_LABEL[u.status]}${etaTxt}. ${status === 'RESOLVED' ? 'Residents will be asked to confirm.' : 'Residents have been updated.'}`,
      ticketId: t.id,
    });
    if (u.needsManager)
      await tools(s).escalate.invoke({
        ticketId: t.id,
        level: Math.max(2, t.escalationLevel),
        target: 'MANAGER',
        reason: `vendor needs help: "${ev.text.slice(0, 120)}"`,
      });
    else if (u.eta && u.eta > t.slaDueAt && status !== 'RESOLVED')
      await tools(s).send_message.invoke({
        to: ['manager'],
        text: `⚠️ #${t.number} ${t.summary}: vendor ETA ${fmtIst(u.eta)} is after the SLA target ${fmtIst(t.slaDueAt)}.`,
        ticketId: t.id,
        meta: { kind: 'eta_warning' },
      });
    return {
      ticketId: t.id,
      vendorUpdate: u,
      outcome: `vendor update parsed as ${u.status} (${u.source})`,
    };
  });

  const notifyReporters = node('notify_reporters', async (s) => {
    const t = await deps.db.ticket.findUniqueOrThrow({
      where: { id: s.ticketId! },
      include: { vendor: true },
    });
    const u = s.vendorUpdate!;
    const reporters = await deps.tickets.reporterParticipants(t.id);
    const text = `🔄 Update on #${t.number} (${t.summary}): ${u.residentNote}${u.eta ? ` New ETA: ${fmtIst(u.eta)}.` : ''}`;
    await tools(s).send_message.invoke({
      to: reporters,
      text,
      ticketId: t.id,
      meta: { kind: 'vendor_update' },
    });
    return {
      outcome: `${s.outcome}; ${reporters.length} reporter(s) notified`,
      done: true,
    };
  });

  const requestFeedback = node('request_feedback', async (s) => {
    const t = await deps.db.ticket.findUniqueOrThrow({
      where: { id: s.ticketId! },
      include: { vendor: true },
    });
    await deps.cancelTimers(t.id, 'escalation');
    const reporters = await deps.tickets.reporterParticipants(t.id);
    await tools(s).send_message.invoke({
      to: reporters,
      text: `✅ ${t.vendor?.name ?? 'The vendor'} reports #${t.number} (${t.summary}) is fixed. Is it working for you now? Reply YES or NO.`,
      ticketId: t.id,
      meta: {
        kind: 'feedback_request',
        quickReplies: ['Yes, fixed 👍', NOT_FIXED_REPLY],
      },
    });
    const at = new Date(Date.now() + deps.cfg.autoCloseHours * 3_600_000);
    await tools(s).schedule_sla.invoke({
      ticketId: t.id,
      kind: 'auto_close',
      at: at.toISOString(),
    });
    return {
      outcome: `${s.outcome}; asked ${reporters.length} reporter(s) to confirm, auto-close at ${fmtIst(at)}`,
      done: true,
    };
  });

  // ── resident feedback / close path ──
  const residentFeedback = node('resident_feedback', async (s) => {
    const ev = s.event as Extract<AgentEvent, { type: 'resident_feedback' }>;
    const t = await deps.db.ticket.findUniqueOrThrow({
      where: { id: ev.ticketId },
    });
    const me = residentParticipant(ev.residentId);
    if (t.status === 'CLOSED') {
      await tools(s).send_message.invoke({
        to: [me],
        text: `Ticket #${t.number} is already closed. If the problem is back, just describe it here and we'll open a new ticket.`,
        ticketId: t.id,
      });
      return { outcome: 'feedback ignored: ticket closed', done: true };
    }
    const verdict = ev.verdict ?? classifyFeedback(ev.text);
    if (t.status !== 'RESOLVED') {
      // The resident says it works before the vendor reported it fixed
      // (e.g. still "awaiting parts"). Ask once; "yes, close it" closes.
      const label = t.status.toLowerCase().replace('_', ' ');
      if (verdict === 'confirmed' && ev.confirmClose) {
        await deps.tickets.addEvent(
          t.id,
          'FEEDBACK',
          `resident:${ev.residentId}`,
          {
            text: ev.text,
            verdict,
            statusBefore: t.status,
          },
        );
        await deps.db.ticket.update({
          where: { id: t.id },
          data: { status: 'RESOLVED', resolvedAt: new Date() },
        });
        await deps.cancelTimers(t.id, 'escalation');
        return {
          ticketId: t.id,
          feedback: verdict,
          outcome: `resident confirmed fixed while ticket was ${label}`,
        };
      }
      if (verdict === 'confirmed') {
        await tools(s).send_message.invoke({
          to: [me],
          text: `👍 Good to hear! Ticket #${t.number} (${t.summary}) is still marked "${label}". Is it fully fixed — shall we close it?`,
          ticketId: t.id,
          meta: {
            kind: 'close_confirm',
            quickReplies: [CLOSE_CONFIRM_REPLY, NOT_FIXED_REPLY],
          },
        });
        return {
          outcome: `asked resident to confirm closing (ticket ${label})`,
          done: true,
        };
      }
      await tools(s).send_message.invoke({
        to: [me],
        text: `Noted — ticket #${t.number} (${t.summary}) stays open (${label}). We'll keep you updated here.`,
        ticketId: t.id,
      });
      return { outcome: `ticket stays ${label}`, done: true };
    }
    await deps.tickets.addEvent(t.id, 'FEEDBACK', `resident:${ev.residentId}`, {
      text: ev.text,
      verdict,
    });
    if (verdict === 'unclear') {
      await tools(s).send_message.invoke({
        to: [me],
        text: `Sorry, didn't get that. Is #${t.number} (${t.summary}) fixed? Reply YES or NO.`,
        ticketId: t.id,
        meta: {
          kind: 'feedback_request',
          quickReplies: ['Yes, fixed 👍', 'No, still not working'],
        },
      });
      return {
        feedback: verdict,
        outcome: 'feedback unclear; asked again',
        done: true,
      };
    }
    return { feedback: verdict, outcome: `resident says ${verdict}` };
  });

  const reopenOnFeedback = node('reopen', async (s) => {
    const ev = s.event as Extract<AgentEvent, { type: 'resident_feedback' }>;
    await deps.cancelTimers(ev.ticketId, 'auto_close');
    await reopenTicket(
      s,
      ev.ticketId,
      `resident ${ev.residentId} says it is still not working`,
    );
    const t = await deps.db.ticket.findUniqueOrThrow({
      where: { id: ev.ticketId },
    });
    const reporters = await deps.tickets.reporterParticipants(t.id);
    await tools(s).send_message.invoke({
      to: reporters,
      text: `↩️ Sorry! #${t.number} (${t.summary}) has been reopened and the vendor alerted. New target ${fmtIst(t.slaDueAt)}.`,
      ticketId: t.id,
    });
    return { outcome: 'reopened after negative feedback', done: true };
  });

  const close = node('close', async (s) => {
    const auto = s.event.type === 'auto_close';
    const ticketId = (s.event as { ticketId: string }).ticketId;
    const t = await deps.db.ticket.findUniqueOrThrow({
      where: { id: ticketId },
      include: { vendor: true },
    });
    // Invariant: only a RESOLVED ticket can close (vendor or resident marked it
    // fixed, then a resident confirmed or 48h passed in silence).
    if (t.status !== 'RESOLVED')
      return { outcome: `close skipped: ticket is ${t.status}`, done: true };
    const reason = auto ? 'AUTO_CLOSED_NO_RESPONSE' : 'RESIDENT_CONFIRMED';
    await deps.db.ticket.update({
      where: { id: t.id },
      data: { status: 'CLOSED', closedAt: new Date(), closeReason: reason },
    });
    await deps.cancelTimers(t.id, 'all');
    await deps.tickets.addEvent(
      t.id,
      'CLOSED',
      auto
        ? 'system'
        : `resident:${(s.event as { residentId?: string }).residentId}`,
      { reason },
    );
    const reporters = await deps.tickets.reporterParticipants(t.id);
    const why = auto
      ? `no response in ${deps.cfg.autoCloseHours}h after the fix`
      : 'confirmed fixed by a resident';
    await tools(s).send_message.invoke({
      to: reporters,
      text: `🎉 Ticket #${t.number} (${t.summary}) is closed — ${why}. Thank you!`,
      ticketId: t.id,
      meta: { kind: 'closed' },
    });
    if (t.vendorId)
      await tools(s).send_message.invoke({
        to: [vendorParticipant(t.vendorId)],
        text: `🎉 Job #${t.number} closed (${why}).`,
        ticketId: t.id,
      });
    return { ticketId: t.id, outcome: `closed: ${reason}`, done: true };
  });

  const notifyInbound = node('notify', async (s) => {
    const t = await deps.db.ticket.findUniqueOrThrow({
      where: { id: s.ticketId! },
      include: { vendor: true },
    });
    const me: Participant = residentParticipant(s.inbound!.residentId);
    const eta = t.eta ?? t.slaDueAt;
    const who = t.vendor
      ? `${t.vendor.name} is assigned`
      : 'The facility manager is reviewing it';
    let text: string;
    if (s.merged) {
      text = s.merged.newReporter
        ? `ℹ️ Already reported — you've been added to ticket #${t.number} (${t.summary}). ${t.reporterCount} residents have reported this. ${who}; ETA ${fmtIst(eta)}. We'll update you here.`
        : `ℹ️ You've already reported this — ticket #${t.number} is ${t.status.toLowerCase().replace('_', ' ')}. ETA ${fmtIst(eta)}.`;
    } else {
      text = `✅ Ticket #${t.number} created: ${t.summary}. ${who}; expected by ${fmtIst(eta)}. We'll keep you posted here.`;
    }
    if (t.safetyRisk) {
      const c = helpdeskContacts();
      text = isPersonalSafety(t)
        ? `🚨 CRITICAL — ticket #${t.number}. Security, the manager and the committee have been alerted right now. Call the help desk now: ${c.helpdesk.phone}. If anyone is hurt or in danger, call 112 immediately. Your report is kept private.`
        : `🚨 CRITICAL — ${s.merged ? `already reported as ticket #${t.number} (${t.summary})` : `ticket #${t.number} created: ${t.summary}`}. ${who}; the facility manager has been alerted and your tower has been warned. Call the help desk now: ${c.helpdesk.phone}. If anyone is in danger, call 112.`;
    }
    await tools(s).send_message.invoke({
      to: [me],
      text,
      ticketId: t.id,
      meta: t.safetyRisk
        ? { kind: 'emergency', call: callButtons() }
        : { kind: s.merged ? 'merged' : 'created' },
    });
    return { outcome: s.outcome, done: true };
  });

  const entry = (s: State) => {
    switch (s.event.type) {
      case 'inbound_message':
        return 'parse';
      case 'sla_breach':
        return 'sla_breach';
      case 'vendor_update':
        return 'vendor_update';
      case 'resident_feedback':
        return 'resident_feedback';
      case 'auto_close':
        return 'close';
      case 'join_ticket':
        return 'join_ticket';
      default:
        return END;
    }
  };

  const g = new StateGraph(AgentState)
    .addNode('parse', parse)
    .addNode('safety_check', safetyCheck)
    .addNode('reject', reject)
    .addNode('clarify', clarify)
    .addNode('dedupe', dedupe)
    .addNode('merge_ticket', merge)
    .addNode('join_ticket', joinTicket)
    .addNode('create_ticket', createTicket)
    .addNode('notify', notifyInbound)
    .addNode('route', route)
    .addNode('escalate_safety', escalateSafety)
    .addNode('broadcast_alert', broadcastAlert)
    .addNode('schedule_sla', scheduleSla)
    .addNode('sla_breach', handleBreach)
    .addNode('vendor_update', vendorUpdate)
    .addNode('notify_reporters', notifyReporters)
    .addNode('request_feedback', requestFeedback)
    .addNode('resident_feedback', residentFeedback)
    .addNode('reopen', reopenOnFeedback)
    .addNode('close', close)
    .addConditionalEdges(START, entry, [
      'parse',
      'sla_breach',
      'vendor_update',
      'resident_feedback',
      'close',
      'join_ticket',
      END,
    ])
    .addConditionalEdges(
      'join_ticket',
      (s: State) => (s.done ? END : 'notify'),
      ['notify', END],
    )
    .addConditionalEdges(
      'vendor_update',
      (s: State) =>
        s.done
          ? END
          : s.vendorUpdate!.status === 'RESOLVED'
            ? 'request_feedback'
            : 'notify_reporters',
      ['request_feedback', 'notify_reporters', END],
    )
    .addEdge('notify_reporters', END)
    .addEdge('request_feedback', END)
    .addConditionalEdges(
      'resident_feedback',
      (s: State) =>
        s.done ? END : s.feedback === 'confirmed' ? 'close' : 'reopen',
      ['close', 'reopen', END],
    )
    .addEdge('reopen', END)
    .addEdge('close', END)
    .addConditionalEdges(
      'parse',
      (s: State) => (s.done ? END : 'safety_check'),
      ['safety_check', END],
    )
    .addConditionalEdges('safety_check', afterSafety, [
      'reject',
      'clarify',
      'dedupe',
      END,
    ])
    .addEdge('reject', END)
    .addEdge('clarify', END)
    .addConditionalEdges(
      'dedupe',
      (s: State) =>
        s.dedupeDecision!.duplicate ? 'merge_ticket' : 'create_ticket',
      ['merge_ticket', 'create_ticket'],
    )
    .addEdge('merge_ticket', 'notify')
    .addEdge('create_ticket', 'route')
    .addConditionalEdges(
      'route',
      (s: State) => (s.safety?.risk ? 'escalate_safety' : 'schedule_sla'),
      ['escalate_safety', 'schedule_sla'],
    )
    .addEdge('escalate_safety', 'broadcast_alert')
    .addEdge('broadcast_alert', 'schedule_sla')
    .addEdge('schedule_sla', 'notify')
    .addEdge('sla_breach', END)
    .addEdge('notify', END);

  const compiled = g.compile();
  return {
    graph: compiled,
    /** Drop per-run caches and release any lock a failed run still holds. */
    async cleanup(runId: string) {
      toolkits.delete(runId);
      const l = heldLocks.get(runId);
      heldLocks.delete(runId);
      if (l) await deps.lock.release(l.key, l.token).catch(() => undefined);
    },
  };
}

/** Small, relevant slice of state to log as a node's input. */
function nodeInput(name: string, s: State): unknown {
  switch (name) {
    case 'parse':
      return { event: s.event };
    case 'safety_check':
      return { parsed: s.parsed, parseSource: s.parseSource };
    case 'dedupe':
      return {
        category: s.parsed?.category,
        issue: s.parsed?.issue,
        fastPath: s.fastPath,
      };
    case 'merge_ticket':
    case 'create_ticket':
      return {
        dedupe: s.dedupeDecision,
        location: s.location,
        safety: s.safety,
      };
    default:
      return { event: s.event, ticketId: s.ticketId };
  }
}
