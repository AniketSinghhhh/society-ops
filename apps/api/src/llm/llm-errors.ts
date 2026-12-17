export type LlmErrorKind =
  | 'rate_limit'
  | 'server'
  | 'timeout'
  | 'network'
  | 'model_not_found'
  | 'bad_output'
  | 'auth'
  | 'unknown';

/** Thrown by the simulated-outage demo switch; looks like a real provider error. */
export class SimulatedProviderError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Classify a provider/LangChain error without depending on SDK error classes. */
export function classifyLlmError(err: unknown): LlmErrorKind {
  const e = err as {
    status?: number;
    code?: string;
    name?: string;
    message?: string;
    error?: { code?: string; error?: { code?: string } };
    lc_error_code?: string;
  };
  const status = e?.status;
  const code = e?.code ?? e?.error?.code ?? e?.error?.error?.code ?? '';
  const msg = (e?.message ?? '').toLowerCase();

  if (
    code === 'model_not_found' ||
    msg.includes('model_not_found') ||
    (status === 404 && msg.includes('model')) ||
    msg.includes('does not exist')
  )
    return 'model_not_found';
  if (
    status === 429 ||
    msg.includes('rate limit') ||
    msg.includes('rate_limit')
  )
    return 'rate_limit';
  if (status === 401 || status === 403) return 'auth';
  if (status !== undefined && status >= 500) return 'server';
  if (
    e?.name === 'TimeoutError' ||
    e?.name === 'AbortError' ||
    msg.includes('timed out') ||
    msg.includes('timeout')
  )
    return 'timeout';
  if (
    ['ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'].includes(code) ||
    msg.includes('fetch failed') ||
    msg.includes('connection error')
  )
    return 'network';
  if (
    e?.lc_error_code === 'OUTPUT_PARSING_FAILURE' ||
    e?.name === 'OutputParserException' ||
    status === 400 ||
    msg.includes('json') ||
    msg.includes('schema')
  )
    return 'bad_output';
  return 'unknown';
}

/** Worth retrying the same model after a backoff? */
export function isRetryable(kind: LlmErrorKind): boolean {
  return (
    kind === 'rate_limit' ||
    kind === 'server' ||
    kind === 'timeout' ||
    kind === 'network' ||
    kind === 'unknown'
  );
}
