#!/usr/bin/env node
// Scan text files for API keys / tokens and redact them in place.
//
//   node scripts/redact-secrets.mjs docs/ai-chat-history          # redact
//   node scripts/redact-secrets.mjs docs/ai-chat-history --check  # report only, exit 1 if anything found
//
// Prints file:line and the kind of secret, never the secret itself.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';

const R = '[REDACTED]';
const RULES = [
  ['anthropic key', /sk-ant-[A-Za-z0-9_-]{16,}/g],
  ['openai-style key', /\bsk-(?:proj-)?[A-Za-z0-9_-]{16,}/g],
  ['groq key', /\bgsk_[A-Za-z0-9]{16,}/g],
  ['hugging face token', /\bhf_[A-Za-z0-9]{16,}/g],
  ['github token', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g],
  ['aws key id', /\bAKIA[0-9A-Z]{16}\b/g],
  ['google api key', /\bAIza[0-9A-Za-z_-]{30,}/g],
  ['slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/g],
  ['org / account id', /\borg_[A-Za-z0-9]{16,}/g],
  ['bearer token', /(Bearer\s+)[A-Za-z0-9._~+/=-]{16,}/g, `$1${R}`],
  ['password in URL', /(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)(?!\[REDACTED\])[^\s@/]{3,}(@)/gi, `$1${R}$2`],
  // NAME=value / NAME: value where NAME looks like a secret (OBSERVE_APP_SECRET=..., GROQ_API_KEY: ...)
  ['secret-looking variable', /(\b[A-Z][A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD)[A-Z0-9_]*\s*[=:]\s*["']?)(?!\[REDACTED\])([^\s"'`,;]{8,})/g, `$1${R}`],
  // "apiKey": "...", "access_token": "..." in JSON
  ['secret-looking JSON field', /("(?:api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|secret|password|token)"\s*:\s*")(?!\[REDACTED\])([^"]{8,})(")/gi, `$1${R}$3`],
];
const TEXT = new Set(['.md', '.txt', '.json', '.jsonl', '.log', '.html', '.csv', '.yaml', '.yml', '']);

const args = process.argv.slice(2);
const check = args.includes('--check');
const roots = args.filter((a) => !a.startsWith('--'));
if (!roots.length) {
  console.error('usage: node scripts/redact-secrets.mjs <file-or-dir>... [--check]');
  process.exit(2);
}

const files = [];
const walk = (p) => {
  const st = statSync(p);
  if (st.isDirectory()) for (const f of readdirSync(p)) walk(join(p, f));
  else if (TEXT.has(extname(p).toLowerCase())) files.push(p);
};
roots.forEach(walk);

let total = 0;
for (const file of files) {
  const lines = readFileSync(file, 'utf8').split('\n');
  let changed = false;
  lines.forEach((line, i) => {
    let out = line;
    for (const [kind, re, repl = R] of RULES) {
      out = out.replace(re, (...m) => {
        total++;
        console.log(`${file}:${i + 1}  ${kind}`);
        return typeof repl === 'string' ? repl.replace(/\$(\d)/g, (_, n) => m[Number(n)] ?? '') : repl;
      });
    }
    if (out !== line) {
      lines[i] = out;
      changed = true;
    }
  });
  if (changed && !check) writeFileSync(file, lines.join('\n'));
}

console.log(`${files.length} file(s) scanned, ${total} secret(s) ${check ? 'found' : 'redacted'}.`);
process.exit(check && total ? 1 : 0);
