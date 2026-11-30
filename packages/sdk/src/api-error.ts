import type { ApiError } from '@buffcore/contracts';

/** A failed API call, in the one error shape. Show `text(t)`. */
export class ApiCallError extends Error implements ApiError {
  override name = 'ApiCallError';
  readonly status: number;
  readonly code: string;
  readonly messageKey: string;
  readonly details?: Record<string, unknown>;
  readonly requestId?: string;
  /** Whether `message` is the server's sentence (it is the code otherwise). */
  private readonly told: boolean;

  constructor(status: number, body: Partial<ApiError>) {
    super(body.message ?? body.code ?? `http_${status}`);
    this.status = status;
    this.code = body.code ?? 'internal';
    this.messageKey = body.messageKey ?? 'core.errors.internal';
    this.told = Boolean(body.message);
    if (body.details) this.details = body.details;
    if (body.requestId) this.requestId = body.requestId;
  }

  /**
   * The error in the reader's words: `t(messageKey)` when the client's catalogs have the key (`t`
   * gives the key back when they don't), else the sentence the server sent in the same language.
   */
  text(t: (key: string, values?: Record<string, unknown>) => string): string {
    const own = t(this.messageKey, this.details);
    return own === this.messageKey && this.told ? this.message : own;
  }
}
