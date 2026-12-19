#!/usr/bin/env node
/**
 * Turn Claude Code session logs (~/.claude/projects/<project>/*.jsonl) into
 * readable markdown files, one per topic, for docs/ai-chat-history/.
 *
 * Kept: the user's messages and Claude's replies, as plain text.
 * Shortened: every tool call becomes one line ("ran: pnpm test",
 * "edited: apps/api/src/intake/intake.service.ts"). Tool outputs are dropped.
 * Dropped: Claude's private reasoning, automatic context summaries, skill
 * bodies, system reminders and IDE selection metadata.
 *
 * Usage:
 *   node scripts/export-chat-history.mjs [options]
 *     --dir <path>          session log folder (default: ~/.claude/projects/<this repo, mangled>)
 *     --out <path>          output folder (default: docs/ai-chat-history)
 *     --skip-session <id>   leave out a whole session (repeatable)
 *     --until <text>        stop at the first user message that contains <text>
 *                           (to leave out the conversation that runs this export)
 *
 * Splitting: a user message that starts one of the TOPICS below opens a new
 * file named <date>-<slug>.md; later messages go into the same file until the
 * next topic starts. Sessions with no matching topic get one file each.
 * Run scripts/redact-secrets.mjs on the output before committing.
 */
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const REPO = resolve(import.meta.dirname, '..');

// First words of the user message that opens each topic -> file slug.
const TOPICS = [
  ['Build "SocietyOps"', 'initial-build'],
  ['how to run the project', 'running-the-app'],
  ['Could you please tell me, like, first of all, the subject', 'client-architecture-doc'],
  ["When I'm routing to localhost 5180", 'frontend-not-reachable'],
  ['When I change to tower B', 'tower-switch-chat-refresh'],
  ['Okay, what happens if a ticket is created', 'recurring-problem-question'],
  ["Hello. Yeah, I'm audible", 'smaller-seed-and-simpler-ui'],
  ['hey, the app part is mostly done now', 'ai-usage-docs'],
  ['So just tell me one thing. Right now, if we are storing this like chat history', 'tower-group-chat-question'],
  ["But that's the thing I'm talking about", 'duplicates-race-conditions-notice-board'],
  ['If new once it is closed, it is closed', 'closing-rules-and-reporter-names'],
  ['Also, set a rule for the priorities', 'critical-priority-and-helpdesk'],
  ['make sure to run evals', 'critical-eval-scenarios'],
];

// ── args ──
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const optAll = (name) => args.flatMap((a, i) => (a === name ? [args[i + 1]] : []));
const dir =
  opt('--dir') ?? join(homedir(), '.claude', 'projects', REPO.replace(/[^A-Za-z0-9]/g, '-'));
const out = resolve(opt('--out', join(REPO, 'docs', 'ai-chat-history')));
const skip = new Set(optAll('--skip-session'));
const until = opt('--until');

// ── text clean-up ──
const tidyPaths = (s) =>
  s
    .replaceAll(`${REPO}/`, '')
    .replaceAll(REPO, REPO.split('/').pop())
    .replace(/\/private\/tmp\/claude-\d+\/[^\s'"`)]*?\/scratchpad\/?/g, 'scratchpad/')
    .replaceAll(homedir(), '~')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, (m) => (/noreply@anthropic\.com/.test(m) ? m : '[email]'));

function cleanUser(text) {
  return tidyPaths(
    text
      .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
      .replace(/<ide_[a-z_]+>[\s\S]*?<\/ide_[a-z_]+>/g, '')
      .replace(/<\/?pasted_content[^>]*>/g, '')
      .replace(/<command-[a-z-]+>[\s\S]*?<\/command-[a-z-]+>/g, '')
      .trim(),
  );
}

const oneLine = (s, max = 110) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

function toolLine(b) {
  const i = b.input ?? {};
  switch (b.name) {
    case 'Bash': {
      const cmd = String(i.command ?? '');
      const single = !cmd.includes('\n') && cmd.length <= 110;
      return `ran: ${tidyPaths(single ? cmd : (i.description ?? cmd.split('\n')[0]))}`;
    }
    case 'Edit':
    case 'MultiEdit':
      return `edited: ${tidyPaths(i.file_path ?? '')}`;
    case 'Write':
      return `wrote: ${tidyPaths(i.file_path ?? '')}`;
    case 'Read':
      return `read: ${tidyPaths(i.file_path ?? '')}`;
    case 'Grep':
    case 'Glob':
      return `searched: ${oneLine(String(i.pattern ?? ''))}`;
    case 'Skill':
      return `loaded skill: ${i.skill}`;
    case 'Agent':
    case 'Task':
      return `started a helper agent: ${oneLine(String(i.description ?? ''))}`;
    case 'ToolSearch':
      return null; // loading tool definitions: noise
    case 'AskUserQuestion':
      return `asked: ${(i.questions ?? []).map((q) => oneLine(q.question)).join(' / ')}`;
    default: {
      const m = /^mcp__(.+?)__(.+)$/.exec(b.name);
      return m ? `used ${m[1].replace(/^claude_ai_/, 'claude.ai ').replace(/_/g, ' ')}: ${m[2]}` : `used: ${b.name}`;
    }
  }
}

// ── read sessions ──
if (!existsSync(dir)) throw new Error(`no session folder at ${dir}`);
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.jsonl') && !skip.has(f.replace(/\.jsonl$/, '')))
  .map((f) => join(dir, f));

/** @type {{slug: string, date: string, session: string, parts: string[], first: string, last: string}[]} */
const docs = [];
let stopped = false;

for (const file of files) {
  if (stopped) break;
  const session = file.split('/').pop().replace(/\.jsonl$/, '');
  const entries = readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .flatMap((l) => {
      try {
        return [JSON.parse(l)];
      } catch {
        return [];
      }
    });

  // answers to AskUserQuestion live in the matching tool_result
  const answers = new Map();
  for (const e of entries)
    if (e.type === 'user' && Array.isArray(e.message?.content))
      for (const b of e.message.content)
        if (b.type === 'tool_result' && e.toolUseResult?.answers)
          answers.set(b.tool_use_id, Object.values(e.toolUseResult.answers).join(' / '));

  let doc = null;
  let tools = [];
  const seen = new Set();
  const flushTools = () => {
    if (!doc || !tools.length) return;
    const collapsed = [];
    for (const t of tools) {
      const prev = collapsed.at(-1);
      if (prev && prev.t === t) prev.n++;
      else collapsed.push({ t, n: 1 });
    }
    doc.parts.push(collapsed.map((c) => `- ${c.t}${c.n > 1 ? ` (×${c.n})` : ''}`).join('\n'));
    tools = [];
  };
  const open = (slug, ts) => {
    flushTools();
    doc = { slug, date: ts.slice(0, 10), session, parts: [], first: ts, last: ts };
    docs.push(doc);
  };

  for (const e of entries) {
    if (e.isSidechain) continue;
    const ts = e.timestamp ?? doc?.last ?? '';
    if (e.type === 'user') {
      if (e.isMeta || e.isCompactSummary) continue;
      const c = e.message?.content;
      if (Array.isArray(c) && c.some((b) => b.type === 'tool_result')) continue;
      const raw = typeof c === 'string' ? c : (c ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
      const text = cleanUser(raw);
      if (!text || text === '[Request interrupted by user]') continue;
      if (until && text.includes(until)) {
        stopped = true;
        break;
      }
      const topic = TOPICS.find(([start]) => text.startsWith(start));
      if (topic || !doc) open(topic?.[1] ?? `session-${session.slice(0, 8)}`, ts);
      flushTools();
      doc.parts.push(`### 🧑 User · ${ts.slice(0, 16).replace('T', ' ')} UTC\n\n${text}`);
      doc.last = ts;
    } else if (e.type === 'assistant' && doc) {
      const msgId = e.message?.id ?? e.uuid;
      for (const [i, b] of (e.message?.content ?? []).entries()) {
        const key = `${msgId}:${i}:${b.type}:${b.id ?? (b.text ?? '').slice(0, 40)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (b.type === 'text' && b.text.trim()) {
          flushTools();
          doc.parts.push(`**🤖 Claude:**\n\n${tidyPaths(b.text.trim())}`);
        } else if (b.type === 'tool_use') {
          const line = toolLine(b);
          if (line) tools.push(line + (answers.has(b.id) ? ` → answer: ${answers.get(b.id)}` : ''));
        }
      }
      doc.last = ts;
    }
  }
  flushTools();
}

// ── write ──
mkdirSync(out, { recursive: true });
const written = [];
for (const d of docs) {
  const name = `${d.date}-${d.slug}.md`;
  const title = d.slug.replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
  const body = [
    `# ${title}`,
    '',
    `Claude Code session \`${d.session.slice(0, 8)}\` · ${d.first.slice(0, 16).replace('T', ' ')} → ${d.last.slice(0, 16).replace('T', ' ')} UTC`,
    '',
    'Exported with `scripts/export-chat-history.mjs`. Tool calls are shown as one-line summaries; their output is left out. Secrets are redacted.',
    '',
    '---',
    '',
    d.parts.join('\n\n'),
    '',
  ].join('\n');
  writeFileSync(join(out, name), body);
  written.push(name);
}
console.log(`Wrote ${written.length} file(s) to ${tidyPaths(out)}:`);
for (const w of written) console.log(`  ${w}`);
