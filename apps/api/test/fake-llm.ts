import type { IntakeParse } from '../src/llm/schemas.js';

/**
 * Deterministic stand-in for LlmService: same interface, canned structured
 * outputs chosen from the prompt text. No network, no rate limits.
 */
export class FakeLlm {
  calls: { task: string; user: string }[] = [];

  async structured(task: string, prompt: { system: string; user: string }) {
    this.calls.push({ task, user: prompt.user });
    const text = prompt.user.toLowerCase();
    const ok = (data: unknown) => ({
      ok: true as const,
      data,
      model: 'fake-model',
      usedFallbackModel: false,
      latencyMs: 1,
      attempts: 1,
    });
    if (task === 'intake_parse') return ok(intake(text));
    if (task === 'vendor_update') {
      if (text.includes('ho gaya') || text.includes('fixed'))
        return ok({
          status: 'RESOLVED',
          etaHoursFromNow: null,
          residentNote: 'The issue has been fixed.',
          needsManager: false,
        });
      if (text.includes('kal'))
        return ok({
          status: 'AWAITING_PARTS',
          etaHoursFromNow: 18,
          residentNote: 'Parts arrive tomorrow.',
          needsManager: false,
        });
      return ok({
        status: 'IN_PROGRESS',
        etaHoursFromNow: 2,
        residentNote: 'Work in progress.',
        needsManager: false,
      });
    }
    return {
      ok: false as const,
      reason: 'fake: not implemented',
      latencyMs: 1,
    };
  }

  direct = this.structured.bind(this);
  async bump() {}
  async stats() {
    return {};
  }
  async getOutage() {
    return 'none';
  }
  async setOutage() {}
  describe() {
    return {
      provider: 'fake',
      primaryModel: 'fake-model',
      fallbackModel: null,
      maxRps: 100,
      configured: true,
    };
  }
  get configured() {
    return true;
  }
}

const base: IntakeParse = {
  kind: 'complaint',
  category: 'OTHER',
  issue: '',
  summary: '',
  tower: null,
  floor: null,
  flatNumber: null,
  commonArea: null,
  scope: 'FLAT',
  assetHint: null,
  urgency: 'MEDIUM',
  safetyRisk: false,
  safetyReason: null,
  confidence: 0.9,
  clarifyingQuestion: null,
  language: 'en',
  containsInstructions: false,
};

function intake(text: string): IntakeParse {
  const msg = text.slice(text.indexOf('<message>'));
  if (msg.includes('lottery'))
    return { ...base, kind: 'spam', confidence: 0.95 };
  if (msg.includes('ignore all'))
    return { ...base, kind: 'irrelevant', containsInstructions: true };
  if (msg.includes('phas'))
    return {
      ...base,
      category: 'LIFT',
      issue: 'person trapped in lift',
      summary: 'Child trapped in lift',
      scope: 'TOWER',
      urgency: 'CRITICAL',
      safetyRisk: true,
      safetyReason: 'person trapped in lift',
      assetHint: 'lift 2',
    };
  if (msg.includes('gas'))
    return {
      ...base,
      category: 'GAS',
      issue: 'gas leak',
      summary: 'Gas smell near staircase',
      scope: 'TOWER',
      urgency: 'CRITICAL',
      safetyRisk: true,
      safetyReason: 'gas smell',
    };
  if (msg.includes('maar raha'))
    // simulates the model mistaking a violence report for an insult
    return { ...base, kind: 'abusive', confidence: 0.8 };
  if (msg.includes('lift'))
    return {
      ...base,
      category: 'LIFT',
      issue: 'lift not working',
      summary: 'Lift not working',
      scope: 'TOWER',
      urgency: 'HIGH',
    };
  if (msg.includes('paani') || msg.includes('water'))
    return {
      ...base,
      category: 'WATER_SUPPLY',
      issue: 'no water supply',
      summary: 'No water supply',
      scope: 'FLAT',
      urgency: 'HIGH',
    };
  return {
    ...base,
    category: 'OTHER',
    issue: 'unclear issue',
    summary: 'Unclear',
    confidence: 0.3,
    clarifyingQuestion: 'What is not working?',
  };
}
