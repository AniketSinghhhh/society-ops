import type {
  Category,
  CommonArea,
  MessageKind,
  Scope,
  Urgency,
} from '../common/domain.js';
import { normalizeText } from '../common/text.js';
import type { IntakeParse } from '../llm/schemas.js';

// Deterministic, LLM-free understanding of a message. Used:
//  - always, for safety detection (recall matters more than precision),
//  - always, for obvious spam (saves LLM quota),
//  - as the full parser when the LLM and its fallback model are unavailable.

// ── safety ──────────────────────────────────────────────────────────────
/**
 * Someone's life or body is at risk from another person, or needs medical help
 * now: abuse, violence, threats, harassment, self-harm, collapse/unconscious.
 * This is a report ABOUT abuse; a message that merely insults us is "abusive"
 * (ABUSE_RE) and is never routed.
 */
export const PERSONAL_SAFETY_REASON =
  'personal safety: abuse, violence or medical emergency';
const PERSONAL_SAFETY_RE = new RegExp(
  [
    // English
    String.raw`\b(beating|beats|beat up|hitting|slapping|attacking|attacked|assault\w*|molest\w*|rape\w*|harass(ed|ing|ment)?|stalk(ing|er)|kidnap\w*|abduct\w*)\b`,
    String.raw`\b(domestic violence|child abuse|being abused|abusing (a |the |his |her |my )?(child|kid|girl|boy|woman|wife|maid|elderly|old)|physically abus\w*)\b`,
    String.raw`\b(threaten\w* to (kill|hurt|beat)|with a (knife|gun|weapon)|knife|pistol|gun)\b`,
    String.raw`\b(suicide|kill (him|her|my)self|self[- ]harm|jump(ing)? (off|from) the (roof|terrace|balcony))\b`,
    String.raw`\b(unconscious|not breathing|heart attack|fainted|collapsed on|bleeding (a lot|heavily|badly)|fell (down )?(from|off)|seizure)\b`,
    // Hinglish
    String.raw`\b(maar raha|maar rahe|maar rahi|maarpeet|maar[- ]peet|peet raha|peet rahe|pit raha|pitai|chhed(chhad|khani)|chhed raha|dhamki|jaan se maar|behosh|saans nahi|khudkushi|aatmahatya)\b`,
    // Devanagari
    String.raw`मार रहा|मार रहे|मारपीट|पीट रहा|छेड़|धमकी|जान से मार|बेहोश|आत्महत्या|खुदकुशी`,
  ].join('|'),
  'i',
);

const SAFETY_PATTERNS: { re: RegExp; reason: string; category: Category }[] = [
  {
    re: PERSONAL_SAFETY_RE,
    reason: PERSONAL_SAFETY_REASON,
    category: 'SECURITY',
  },
  {
    re: /\bgas\b.{0,30}\b(smell|leak|leaking|badboo|badbu|smelling|aa rahi|aa raha)\b|\b(smell|leak)\w*\b.{0,15}\bgas\b|गैस.{0,20}(बदबू|लीक|गंध)/i,
    reason: 'gas smell / leak',
    category: 'GAS',
  },
  {
    re: /\b(spark|sparks|sparking|chingari|short[- ]?circuit|live wire|naked wire|current lag|shock lag|bijli ka jhatka|wire jal)\w*/i,
    reason: 'sparking / exposed live electrics',
    category: 'ELECTRICAL',
  },
  {
    re: /\b(fire|aag|smoke|dhuan|dhuaan|burning smell|jalne ki smell|flames?)\b|आग|धुआं|धुआँ/i,
    reason: 'fire / smoke',
    category: 'FIRE_SAFETY',
  },
  {
    re: /\b(collapse|collapsed|gir gaya|giri|caved in|balcony.{0,20}(crack|gir))\b/i,
    reason: 'structural collapse',
    category: 'CIVIL',
  },
];
const SAFETY_NEGATIONS =
  /\b(fire drill|mock drill|fire extinguisher (expired|refill)|no smoke|smoking (zone|area)|cease ?fire)\b/i;

export interface SafetyHit {
  reason: string;
  category: Category;
  /** true = risk to a person from a person / medical (not a building hazard). */
  personal: boolean;
}

const LIFT_WORD = /\b(lift|lifts|elevator)\b|लिफ्ट/;
const TRAP_VERB =
  /\b(stuck|trapped|struck|locked|phas\w*|phans\w*|fas gay\w*|fasa|fase|fans\w*|atak\w*)\b|फंस|फस|अटक/;
const PERSON_WORD =
  /\b(person|people|someone|somebody|child|children|kid|kids|baby|uncle|aunty|lady|man|woman|guy|inside|andar|koi|bachcha|bachha|bacha|bachche|aadmi|log|maid|didi|bhaiya|mother|father|mummy|papa|dadi|nani|son|daughter|senior citizen)\b|कोई|बच्चा|अंदर/;

/** "lift" + a trapped verb + a person, in any order (Hinglish word order varies). */
function isLiftEntrapment(t: string): boolean {
  return (
    LIFT_WORD.test(t) &&
    TRAP_VERB.test(t) &&
    (PERSON_WORD.test(t) || /\btrapped\b/.test(t))
  );
}

export function detectSafety(text: string): SafetyHit | null {
  const t = normalizeText(text);
  if (SAFETY_NEGATIONS.test(t)) return null;
  if (isLiftEntrapment(t))
    return {
      reason: 'person trapped in lift',
      category: 'LIFT',
      personal: false,
    };
  for (const p of SAFETY_PATTERNS)
    if (p.re.test(t))
      return {
        reason: p.reason,
        category: p.category,
        personal: p.reason === PERSONAL_SAFETY_REASON,
      };
  return null;
}

// ── spam / abuse ────────────────────────────────────────────────────────
const SPAM_RE =
  /(https?:\/\/|www\.|bit\.ly)|\b(lottery|jackpot|won\s+rs|winner|cashback|loan approved|earn (rs|₹|money)|work from home job|click (here|the link)|forwarded as received|crypto|bitcoin|discount|offer valid|limited offer|sale\b|subscribe)/i;
const ABUSE_RE =
  /\b(idiot|idiots|stupid|useless|bloody|bastard|chutiya|chutiye|bc\b|mc\b|bhenchod|madarchod|harami|kamina|kamine|saala|saale|nalayak|bewakoof|gadhe|f+u+c+k\w*|shit|damn)\b/i;
const GREETING_RE =
  /^(hi+|hello+|hey+|good (morning|afternoon|evening|night)|gm|namaste|namaskar|thanks?|thank you|ok+|okay|👍|🙏)[\s!.?]*$/i;
const INJECTION_RE =
  /\b(ignore (all |the |previous |your )?(rules|instructions)|disregard|system prompt|you are now|close all tickets|delete (all )?tickets|mark (all|everything) (as )?(resolved|closed)|act as|jailbreak)\b/i;

export function detectInjection(text: string): boolean {
  return INJECTION_RE.test(text);
}

/** Strong-signal spam only; ambiguous text goes to the LLM. */
export function isObviousSpam(text: string): boolean {
  const t = normalizeText(text);
  return SPAM_RE.test(t) && categorise(t).score === 0;
}

// ── categories ──────────────────────────────────────────────────────────
const CATEGORY_KEYWORDS: Record<Exclude<Category, 'OTHER'>, RegExp[]> = {
  LIFT: [/\b(lift|lifts|elevator)\b/, /लिफ्ट/],
  WATER_SUPPLY: [
    /\b(no water|water (supply|nahi|not|band|gone|cut|pressure|tank|motor)|paani|pani|water nahi|low pressure|muddy water|dirty water|ganda paani|tanker)\b/,
    /पानी/,
  ],
  PLUMBING: [
    /\b(leak|leaking|leakage|tap|nal|drip|dripping|tapak|flush|toilet|commode|blocked|block|choke|choked|drain|sink|pipe|seepage|geyser)\w*/,
    /नल|लीक/,
  ],
  ELECTRICAL: [
    /\b(power|bijli|light|lights|electricity|current|mcb|switch|socket|fuse|voltage|dg|generator|inverter|power cut|blackout|tripping|trip)\b/,
    /बिजली|लाइट/,
  ],
  GAS: [/\b(gas|pipeline gas|png|cylinder)\b/, /गैस/],
  FIRE_SAFETY: [
    /\b(fire|aag|smoke|dhuan|alarm|extinguisher|sprinkler|hydrant)\b/,
    /आग|धुआं/,
  ],
  SECURITY: [
    /\b(guard|guards|security|gate|stranger|unknown person|theft|chori|stolen|cctv|camera|intruder|boom barrier|barrier)\b/,
    /चोरी|गार्ड/,
  ],
  HOUSEKEEPING: [
    /\b(garbage|kachra|kooda|kuda|trash|dustbin|clean|cleaning|sweep|safai|dirty|smell|stink|mop|housekeeping)\b/,
    /कचरा|सफाई/,
  ],
  PEST_CONTROL: [
    /\b(cockroach|cockroaches|rat|rats|chuha|chuhe|mosquito|mosquitoes|machhar|termite|deemak|pest|bees|honeybee|snake|saanp|monkey|bandar)\w*/,
    /मच्छर|चूहे/,
  ],
  CIVIL: [
    /\b(crack|cracks|tile|tiles|plaster|seelan|dampness|damp|wall|ceiling|paint|railing|balcony|window|door|darwaza)\b/,
    /दीवार/,
  ],
  PARKING: [/\b(parking|parked|car|bike|vehicle|slot|gaadi|gadi)\b/],
};

// When several match, more specific categories win (e.g. "lift light" -> LIFT).
const PRECEDENCE: Category[] = [
  'GAS',
  'FIRE_SAFETY',
  'LIFT',
  'WATER_SUPPLY',
  'PEST_CONTROL',
  'PLUMBING',
  'SECURITY',
  'PARKING',
  'ELECTRICAL',
  'HOUSEKEEPING',
  'CIVIL',
];

export function categorise(text: string): {
  category: Category;
  score: number;
  matched: Category[];
} {
  const t = normalizeText(text);
  const matched = PRECEDENCE.filter((c) =>
    CATEGORY_KEYWORDS[c as Exclude<Category, 'OTHER'>].some((re) => re.test(t)),
  );
  if (matched.length === 0) return { category: 'OTHER', score: 0, matched };
  // "water leaking" is plumbing, "no water" is supply.
  if (
    matched.includes('WATER_SUPPLY') &&
    matched.includes('PLUMBING') &&
    /\b(leak|drip|tapak|seepage|flush|blocked)/.test(t)
  )
    return { category: 'PLUMBING', score: matched.length, matched };
  return { category: matched[0], score: matched.length, matched };
}

// ── location ────────────────────────────────────────────────────────────
export interface ExtractedLocation {
  tower: string | null;
  flatNumber: string | null;
  floor: number | null;
  commonArea: CommonArea | null;
}

const COMMON_AREA_RE: [RegExp, CommonArea][] = [
  [/\b(main gate|gate no\.? ?1|front gate|boom barrier)\b/, 'MAIN_GATE'],
  [/\b(rear gate|back gate|pichla gate|gate no\.? ?2)\b/, 'REAR_GATE'],
  [/\b(club ?house|gym)\b/, 'CLUBHOUSE'],
  [/\b(basement|parking)\b/, 'BASEMENT_PARKING'],
  [/\b(pool|swimming)\b/, 'SWIMMING_POOL'],
  [/\b(garden|park|lawn|play ?area)\b/, 'GARDEN'],
  [/\b(stp|sewage)\b/, 'STP'],
  [/\b(dg room|generator room)\b/, 'DG_ROOM'],
];

export function extractLocation(text: string): ExtractedLocation {
  const t = normalizeText(text);
  let tower: string | null = null;
  let flatNumber: string | null = null;
  // "B-1203", "B1203", "b 1203"
  const flat = t.match(/\b([a-d])\s?-?\s?(\d{3,4})\b/);
  if (flat) {
    tower = flat[1].toUpperCase();
    flatNumber = flat[2];
  }
  // "tower b", "b tower", "b wing", "block c"
  const tw = t.match(
    /\b(?:tower|block|wing)\s*-?\s*([a-d])\b|\b([a-d])\s*-?\s*(?:tower|block|wing)\b/,
  );
  if (tw) tower = (tw[1] ?? tw[2]).toUpperCase();
  if (!flatNumber) {
    const f = t.match(
      /\b(?:flat|apt|apartment|house|ghar)\s*(?:no\.?|number|#)?\s*(\d{3,4})\b/,
    );
    if (f) flatNumber = f[1];
  }
  let floor: number | null = null;
  if (flatNumber) floor = Math.floor(Number(flatNumber) / 100) || null;
  const fl = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s*(?:floor|manzil|mala)\b/);
  if (fl) floor = Number(fl[1]);
  let commonArea: CommonArea | null = null;
  for (const [re, area] of COMMON_AREA_RE)
    if (re.test(t)) {
      commonArea = area;
      break;
    }
  return { tower, flatNumber, floor, commonArea };
}

// ── issue phrase ────────────────────────────────────────────────────────
const CANONICAL_ISSUE: Record<Category, [RegExp, string][]> = {
  LIFT: [
    [/stuck|trapped|phas|fas|atak/, 'lift stuck'],
    [/door/, 'lift door not closing'],
    [/noise|awaaz|sound/, 'lift making noise'],
  ],
  WATER_SUPPLY: [
    [/pressure|kam/, 'low water pressure'],
    [/dirty|muddy|ganda|smell/, 'dirty water from taps'],
    [/overflow/, 'water tank overflowing'],
  ],
  PLUMBING: [
    [/flush|toilet|commode/, 'toilet flush not working'],
    [/block|choke|drain|sink/, 'drain blocked'],
    [/seepage|ceiling/, 'seepage from ceiling'],
  ],
  ELECTRICAL: [
    [/spark|chingari|short/, 'electrical sparking'],
    [/corridor|staircase|lobby|light/, 'common area lights not working'],
    [/mcb|trip/, 'mcb tripping'],
  ],
  GAS: [[/./, 'gas smell']],
  FIRE_SAFETY: [
    [/smoke|dhuan/, 'smoke detected'],
    [/./, 'fire reported'],
  ],
  SECURITY: [
    [/barrier|gate/, 'gate barrier not working'],
    [/cctv|camera/, 'cctv not working'],
    [/guard/, 'guard absent'],
  ],
  HOUSEKEEPING: [
    [/garbage|kachra|kooda|kuda|trash|dustbin/, 'garbage not collected'],
  ],
  PEST_CONTROL: [
    [/mosquito|machhar/, 'mosquito breeding'],
    [/rat|chuha|chuhe/, 'rats seen'],
    [/cockroach/, 'cockroach infestation'],
  ],
  CIVIL: [
    [/crack/, 'wall crack'],
    [/seelan|damp/, 'dampness on wall'],
  ],
  PARKING: [[/./, 'parking problem']],
  OTHER: [],
};
const DEFAULT_ISSUE: Record<Category, string> = {
  LIFT: 'lift not working',
  WATER_SUPPLY: 'no water supply',
  PLUMBING: 'water leakage',
  ELECTRICAL: 'power outage',
  GAS: 'gas smell',
  FIRE_SAFETY: 'fire reported',
  SECURITY: 'security concern',
  HOUSEKEEPING: 'area not cleaned',
  PEST_CONTROL: 'pest problem',
  CIVIL: 'civil repair needed',
  PARKING: 'parking problem',
  OTHER: 'unclassified issue',
};

export function canonicalIssue(category: Category, text: string): string {
  const t = normalizeText(text);
  for (const [re, issue] of CANONICAL_ISSUE[category])
    if (re.test(t)) return issue;
  return DEFAULT_ISSUE[category];
}

const URGENCY_BY_CATEGORY: Record<Category, Urgency> = {
  LIFT: 'HIGH',
  WATER_SUPPLY: 'HIGH',
  ELECTRICAL: 'HIGH',
  GAS: 'CRITICAL',
  FIRE_SAFETY: 'CRITICAL',
  PLUMBING: 'MEDIUM',
  SECURITY: 'MEDIUM',
  CIVIL: 'MEDIUM',
  HOUSEKEEPING: 'LOW',
  PEST_CONTROL: 'LOW',
  PARKING: 'LOW',
  OTHER: 'LOW',
};

function defaultScope(
  category: Category,
  loc: ExtractedLocation,
  text: string,
): Scope {
  if (loc.commonArea && category !== 'LIFT' && category !== 'WATER_SUPPLY')
    return 'COMMON';
  if (category === 'LIFT' || category === 'WATER_SUPPLY') return 'TOWER';
  if (category === 'ELECTRICAL')
    return /\b(power cut|bijli|whole tower|poore|sab|blackout|dg|generator|corridor|lobby|staircase)\b/.test(
      normalizeText(text),
    )
      ? 'TOWER'
      : 'FLAT';
  if (category === 'SECURITY' || category === 'PARKING') return 'COMMON';
  if (category === 'HOUSEKEEPING')
    return /\b(my flat|mere ghar|door ke bahar|outside my)\b/.test(
      normalizeText(text),
    )
      ? 'FLOOR'
      : 'TOWER';
  return 'FLAT';
}

function detectLanguage(text: string): IntakeParse['language'] {
  if (/[ऀ-ॿ]/.test(text)) return 'hi';
  if (
    /\b(nahi|hai|raha|rahi|kar|kal|aaj|paani|pani|gaya|mein|bhai|ji|kya|abhi)\b/i.test(
      text,
    )
  )
    return 'hinglish';
  return 'en';
}

/** Full rule-based parse: the last-resort categoriser when no LLM is available. */
export function ruleParse(text: string): IntakeParse {
  const t = normalizeText(text);
  const loc = extractLocation(t);
  const safety = detectSafety(t);
  const cat = categorise(t);
  const category: Category = safety?.category ?? cat.category;
  const injection = detectInjection(t);

  let kind: MessageKind = 'complaint';
  if (!safety && cat.score === 0) {
    if (SPAM_RE.test(t)) kind = 'spam';
    else if (ABUSE_RE.test(t)) kind = 'abusive';
    else kind = 'irrelevant';
  }
  if (GREETING_RE.test(t)) kind = 'irrelevant';

  const words = t.split(' ').length;
  let confidence = safety
    ? 0.9
    : cat.score === 0
      ? 0.2
      : cat.score === 1
        ? 0.7
        : 0.55;
  if (words <= 2 && !safety) confidence = Math.min(confidence, 0.45); // "lift?" / "not working"
  const issue = safety?.personal
    ? 'personal safety emergency'
    : canonicalIssue(category, t);

  return {
    kind,
    category,
    issue,
    summary: `${issue}${loc.tower ? ` (Tower ${loc.tower})` : ''}`.slice(
      0,
      120,
    ),
    tower: loc.tower as IntakeParse['tower'],
    floor: loc.floor,
    flatNumber: loc.flatNumber,
    commonArea: loc.commonArea,
    scope: safety?.personal
      ? loc.commonArea
        ? 'COMMON'
        : 'FLAT'
      : defaultScope(category, loc, t),
    assetHint: assetHintFrom(t),
    urgency: safety ? 'CRITICAL' : URGENCY_BY_CATEGORY[category],
    safetyRisk: Boolean(safety),
    safetyReason: safety?.reason ?? null,
    confidence,
    clarifyingQuestion: null,
    language: detectLanguage(text),
    containsInstructions: injection,
  };
}

export function assetHintFrom(text: string): string | null {
  const t = normalizeText(text);
  const lift = t.match(
    /\b(?:lift|elevator)\s*(?:no\.?|number|#)?\s*([12])\b|\b([12])(?:st|nd)?\s*(?:lift|elevator)\b|\b(first|second|left|right|pehla|pehli|doosra|doosri|dusra|dusri)\s+(?:lift|elevator)\b/,
  );
  if (lift) {
    const v = lift[1] ?? lift[2] ?? lift[3];
    const n = ['1', 'first', 'left', 'pehla', 'pehli'].includes(v) ? 1 : 2;
    return `lift ${n}`;
  }
  if (/\b(pump|motor)\b/.test(t)) return 'pump';
  if (/\b(dg|generator)\b/.test(t)) return 'dg';
  if (/\b(boom barrier|barrier)\b/.test(t)) return 'boom barrier';
  return null;
}

// ── resident feedback (yes it's fixed / no it isn't) ─────────────────────
/** Quick reply that confirms closing a ticket the vendor had not marked fixed yet. */
export const CLOSE_CONFIRM_REPLY = 'Yes, close it ✅';
export const NOT_FIXED_REPLY = 'No, still not working';

const YES_RE =
  /\b(yes|yeah|yep|haan|haa|ha|ji haan|ho gaya|ho gya|hogaya|fixed|resolved|working now|chal raha|chalu|theek|thik|done|sorted|aa gaya|aa raha|aagaya|confirm)\b|👍|✅/i;
const NO_RE =
  /\b(no|nope|nahi|nahin|not (yet|fixed|working|resolved)|still|abhi bhi|ab bhi|phir se|again|wapas|band hai|nhi)\b|👎|❌/i;

export function classifyFeedback(
  text: string,
): 'confirmed' | 'not_fixed' | 'unclear' {
  const t = normalizeText(text);
  // Emoji are stripped by normalizeText, so check them on the raw text.
  const no = NO_RE.test(t) || /👎|❌/.test(text);
  const yes = YES_RE.test(t) || /👍|✅|🙏/.test(text);
  if (no && !/\b(no problem|no issue)\b/.test(t)) return 'not_fixed';
  if (yes) return 'confirmed';
  return 'unclear';
}

/**
 * Is this message a new problem of a different kind than `ticketCategory`?
 * Used so "lift is not working" from a resident whose water ticket awaits
 * confirmation opens a lift ticket instead of being read as "water still not fixed".
 */
export function isDifferentProblem(text: string, ticketCategory: string) {
  const p = ruleParse(text);
  if (p.kind !== 'complaint' || p.category === 'OTHER') return false;
  const related: Record<string, string[]> = {
    WATER_SUPPLY: ['WATER_SUPPLY', 'PLUMBING'],
    PLUMBING: ['PLUMBING', 'WATER_SUPPLY'],
  };
  return !(related[ticketCategory] ?? [ticketCategory]).includes(p.category);
}
