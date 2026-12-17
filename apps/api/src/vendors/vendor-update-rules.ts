import type { VendorStatus } from '../common/domain.js';
import { normalizeText } from '../common/text.js';
import { istAt, istHour } from '../common/time.js';

export interface VendorUpdate {
  status: VendorStatus;
  eta: Date | null;
  residentNote: string;
  needsManager: boolean;
}

const RESOLVED_RE =
  /\b(done|fixed|resolved|repaired|completed|ho gaya|ho gya|hogaya|kar diya|kar diye|theek kar|thik kar|chalu kar|chalu ho|working now|restored|aa gaya|start ho gaya|sorted)\b/;
const PARTS_RE =
  /\b(parts?|spare|spares|material|saman|samaan|motor (order|mangwa)|order kiya|mangwa|aayenge|aayega|aa jayega|replacement)\b/;
const CANNOT_RE =
  /\b(cannot|can't|cant|not possible|nahi ho payega|nahi hoga|need approval|approval|quotation|quote|budget|access nahi|access denied|no access|society permission)\b/;
const PROGRESS_RE =
  /\b(on the way|coming|reaching|aa raha|aa rahe|pahunch|nikal gaya|nikal raha|working on|kaam chal raha|started|checking|dekh raha|team bhej|technician sent|bhej diya|in progress)\b/;
const ACK_RE =
  /\b(ok|okay|noted|received|acknowledged|dekhta hoon|dekhte hain|will check|ji|sure)\b/;

/** Parse "2 ghante", "kal subah", "by 5pm", "30 min" etc. into an absolute IST time. */
export function parseEta(text: string, now: Date): Date | null {
  const t = normalizeText(text);
  let m = t.match(
    /(\d+(?:\.\d+)?)\s*(hours?|hrs?|hr|ghante|ghanta|ghante mein|h)\b/,
  );
  if (m) return new Date(now.getTime() + Number(m[1]) * 3_600_000);
  m = t.match(/(\d+)\s*(minutes?|mins?|min|minute)\b/);
  if (m) return new Date(now.getTime() + Number(m[1]) * 60_000);
  m = t.match(/(\d+)\s*(days?|din)\b/);
  if (m) return istAt(now, Number(m[1]), 12);
  const at = t.match(
    /\b(?:by|till|tak|at)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|baje)\b/,
  );
  const dayOffset = /\b(kal|tomorrow|tmrw|tmr)\b/.test(t)
    ? 1
    : /\b(parso|day after)\b/.test(t)
      ? 2
      : 0;
  if (at) {
    let h = Number(at[1]) % 12;
    if (at[3] === 'pm' || (at[3] === 'baje' && h < 8)) h += 12;
    const d = istAt(now, dayOffset, h, Number(at[2] ?? 0));
    return d > now ? d : istAt(now, dayOffset + 1, h, Number(at[2] ?? 0));
  }
  const partOfDay = /\b(subah|morning)\b/.test(t)
    ? 10
    : /\b(dopahar|afternoon|noon)\b/.test(t)
      ? 14
      : /\b(shaam|sham|evening)\b/.test(t)
        ? 18
        : /\b(raat|night)\b/.test(t)
          ? 21
          : null;
  if (dayOffset > 0) return istAt(now, dayOffset, partOfDay ?? 12);
  if (partOfDay !== null) {
    if (/\b(aaj|today|tonight)\b/.test(t) || partOfDay > istHour(now))
      return istAt(now, 0, partOfDay);
  }
  if (/\b(aaj|today)\b/.test(t)) return istAt(now, 0, 19);
  return null;
}

/** Rule-based vendor update parser: the fallback when the LLM is unavailable. */
export function ruleParseVendorUpdate(text: string, now: Date): VendorUpdate {
  const t = normalizeText(text);
  const eta = parseEta(t, now);
  let status: VendorStatus;
  let needsManager = false;
  if (CANNOT_RE.test(t)) {
    status = 'CANNOT_FIX';
    needsManager = true;
  } else if (
    RESOLVED_RE.test(t) &&
    !/\b(not|nahi|nhi)\b.{0,10}(done|fixed|ho)/.test(t)
  )
    status = 'RESOLVED';
  else if (PARTS_RE.test(t)) status = 'AWAITING_PARTS';
  else if (PROGRESS_RE.test(t) || eta) status = 'IN_PROGRESS';
  else if (ACK_RE.test(t)) status = 'ACKNOWLEDGED';
  else status = 'IN_PROGRESS';

  const note: Record<VendorStatus, string> = {
    ACKNOWLEDGED: 'The vendor has acknowledged the issue.',
    IN_PROGRESS: 'The vendor is working on it.',
    AWAITING_PARTS: 'The vendor is waiting for spare parts.',
    RESOLVED: 'The vendor reports the issue is fixed.',
    CANNOT_FIX:
      'The vendor needs approval from the facility manager to proceed.',
  };
  return {
    status,
    eta: status === 'RESOLVED' ? null : eta,
    residentNote: note[status],
    needsManager,
  };
}
