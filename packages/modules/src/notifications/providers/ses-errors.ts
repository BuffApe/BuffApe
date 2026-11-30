/**
 * SES's answers to a refused call, as one of a few plain sentences with the AWS request id. What
 * SES wrote is only read to choose the sentence, never repeated: it can quote an address, and a
 * signing mistake can make it quote parts of the request.
 */
const SENTENCES = {
  throttled:
    'Amazon SES is limiting how fast this account may send; this email is marked failed and is not retried',
  quota:
    "Amazon SES has reached a limit on tenants or identities for this AWS account (ask the AWS account's owner to raise it)",
  paused: "Amazon SES has paused this account's sending",
  unverified: "The sender's address or domain is not verified at Amazon SES",
  credentials:
    "Amazon SES did not accept the access key, its permissions or the server's clock (check the keys in Admin › Services)",
  sandbox:
    "The recipient is not verified at Amazon SES: the account may still be in SES's sandbox, which sends only to verified addresses",
  bad: 'Amazon SES did not accept the request as written',
  other: 'Amazon SES could not send the email',
} as const;

export type SesFailure = keyof typeof SENTENCES;

/** Whether the text names this address as a whole (`n@shop.test` is not inside `ann@shop.test`). */
function names(text: string, address: string): boolean {
  const escaped = address.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\w.+%-])${escaped}(?![\\w-]|\\.\\w)`, 'i').test(text);
}

/** The error's type name: from SES's header, else its JSON `__type`, without any namespace. */
export function errorType(headers: Headers, text: string): string {
  let raw = headers.get('x-amzn-errortype') ?? '';
  if (!raw) {
    try {
      const body = JSON.parse(text) as { __type?: unknown };
      if (typeof body.__type === 'string') raw = body.__type;
    } catch {
      // not JSON: the status alone says enough
    }
  }
  return raw.split(':')[0]?.split('#').pop() ?? '';
}

/** Which of the closed set this answer is. */
export function classify(
  status: number,
  headers: Headers,
  text: string,
  recipient?: string,
): SesFailure {
  const type = errorType(headers, text);
  if (status === 429 || /Throttl|TooManyRequests/i.test(type)) return 'throttled';
  // a quota (a count of tenants or identities), which waiting does not clear
  if (/LimitExceeded/i.test(type)) return 'quota';
  if (/SendingPaused|AccountSuspended/i.test(type)) return 'paused';
  if (/NotVerified/i.test(type)) return 'unverified';
  if (type === 'MessageRejected' && /not (?:been )?verified|not authorized/i.test(text)) {
    // SES names the identities that failed: the recipient's is the sandbox, ours is the sender.
    const named = recipient !== undefined && names(text, recipient);
    return named ? 'sandbox' : 'unverified';
  }
  if (
    status === 401 ||
    status === 403 ||
    /Signature|Expired|UnrecognizedClient|InvalidClientTokenId|AccessDenied|Authentication/i.test(
      type,
    )
  ) {
    return 'credentials';
  }
  if (status >= 400 && status < 500) return 'bad';
  return 'other';
}

/** A refused call: the fixed sentence, and its class, status and type for a caller to branch on. */
export class SesCallError extends Error {
  readonly failure: SesFailure;
  readonly status: number;
  /** SES's error type name (`AlreadyExistsException`), read only to choose what to do. */
  readonly type: string;

  constructor(message: string, failure: SesFailure, status: number, type: string) {
    super(message);
    this.name = 'SesCallError';
    this.failure = failure;
    this.status = status;
    this.type = type;
  }
}

/** The sentence for a refused call: what happened, the status and the request id when safe. */
export function sesRefusal(
  status: number,
  headers: Headers,
  text: string,
  recipient?: string,
): string {
  const id = /^[A-Za-z0-9-]{1,64}$/.exec(headers.get('x-amzn-requestid') ?? '')?.[0];
  return `${SENTENCES[classify(status, headers, text, recipient)]} (status ${status}${id ? `, request ${id}` : ''})`;
}
