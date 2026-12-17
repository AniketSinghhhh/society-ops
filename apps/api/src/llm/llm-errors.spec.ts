import {
  classifyLlmError,
  isRetryable,
  SimulatedProviderError,
} from './llm-errors.js';

describe('classifyLlmError', () => {
  it.each([
    [{ status: 429, message: 'Rate limit reached for model' }, 'rate_limit'],
    [new SimulatedProviderError(503, 'outage'), 'server'],
    [
      {
        status: 404,
        message: 'The model `x` does not exist',
        error: { error: { code: 'model_not_found' } },
      },
      'model_not_found',
    ],
    [{ status: 401, message: 'Invalid API Key' }, 'auth'],
    [{ name: 'TimeoutError', message: 'Request timed out.' }, 'timeout'],
    [{ code: 'ECONNRESET', message: 'socket hang up' }, 'network'],
    [
      { name: 'OutputParserException', message: 'Failed to parse' },
      'bad_output',
    ],
  ])('%o -> %s', (err, kind) => {
    expect(classifyLlmError(err)).toBe(kind);
  });

  it('retries transient errors but not model_not_found / auth / bad output', () => {
    expect(isRetryable('rate_limit')).toBe(true);
    expect(isRetryable('server')).toBe(true);
    expect(isRetryable('model_not_found')).toBe(false);
    expect(isRetryable('auth')).toBe(false);
    expect(isRetryable('bad_output')).toBe(false);
  });
});
