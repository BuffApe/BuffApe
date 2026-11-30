import { createHash } from 'node:crypto';

/**
 * The few headers BuffCore reads of an inbound mail (docs/plans/inbound-email.md, rows 9 to 11):
 * Message-ID, In-Reply-To and References, from the header block alone. No MIME decoding. A field
 * that is malformed (a control character, a stray CR or LF, a byte beyond ASCII, a bad shape, given
 * twice) is simply absent; only a header block too big to read refuses the mail.
 */

/** The header block, up to the first blank line, may be this big and have this many lines. */
export const HEADER_MAX_BYTES = 64 * 1024;
export const HEADER_MAX_LINES = 1000;
const REFERENCES_MAX = 50;

/** One message ID as written in a header: angle brackets around printable ASCII, no space. */
const ID = /<[!-;=?-~]{1,200}>/g;
// biome-ignore lint/suspicious/noControlCharactersInRegex: that is the point
const BAD = /[\u0000-\u0008\u000a-\u001f\u007f-￿]/;

export interface ReadHeaders {
  messageId?: string;
  inReplyTo?: string;
  references?: string[];
}

/** The header block's lines, unfolded; undefined when the block is over its caps. */
function lines(raw: Uint8Array): string[] | undefined {
  const head = Buffer.from(raw.subarray(0, HEADER_MAX_BYTES + 4)).toString('latin1');
  const end = /\r?\n\r?\n/.exec(head);
  const block = end ? head.slice(0, end.index) : head;
  // no blank line within the cap: the block is over it (a message of only headers is allowed)
  if (!end && raw.length > HEADER_MAX_BYTES) return undefined;
  if (block.length > HEADER_MAX_BYTES) return undefined;
  const physical = block.split(/\r?\n/);
  if (physical.length > HEADER_MAX_LINES) return undefined;
  const out: string[] = [];
  for (const line of physical) {
    // a folded line continues the one before it
    if (/^[ \t]/.test(line) && out.length > 0) out[out.length - 1] += ` ${line.trim()}`;
    else out.push(line);
  }
  return out;
}

/** The value of each header named, or null when it is missing, given twice or malformed. */
function valuesOf(all: readonly string[], names: readonly string[]): Map<string, string | null> {
  const found = new Map<string, string | null>();
  for (const line of all) {
    const colon = line.indexOf(':');
    if (colon < 1) continue;
    const name = line.slice(0, colon).toLowerCase();
    if (!names.includes(name)) continue;
    const value = line.slice(colon + 1).trim();
    // given twice, or with a character that has no place in these headers: not trusted
    found.set(name, found.has(name) || BAD.test(value) ? null : value);
  }
  return found;
}

/** The three headers, or undefined when the header block is over its caps (the mail is refused). */
export function readHeaders(raw: Uint8Array): ReadHeaders | undefined {
  const all = lines(raw);
  if (!all) return undefined;
  const got = valuesOf(all, ['message-id', 'in-reply-to', 'references']);
  const ids = (name: string) => (got.get(name) ?? '').match(ID) ?? [];
  const only = (name: string) => {
    const value = got.get(name);
    const found = ids(name);
    return value && found.length === 1 && value === found[0] ? found[0] : undefined;
  };
  const replyTo = ids('in-reply-to')[0];
  const references = ids('references').slice(0, REFERENCES_MAX);
  const messageId = only('message-id');
  return {
    ...(messageId ? { messageId } : {}),
    ...(replyTo ? { inReplyTo: replyTo } : {}),
    ...(references.length > 0 ? { references } : {}),
  };
}

/** The ID a mail without one is given: its bytes' hash, so the same bytes are the same mail. */
export const syntheticMessageId = (raw: Uint8Array): string =>
  `<${createHash('sha256').update(raw).digest('hex')}@inbound.invalid>`;
