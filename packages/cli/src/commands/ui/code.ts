import { randomInt, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { codeExchangeBodySchema } from '@buffcore/contracts/workbench';
import { allowedHost } from './guard.ts';
import { bodyOf } from './routes.ts';

const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const lifetime = 5 * 60_000;

export interface LocalCode {
  /** Print once, starting the monotonic lifetime at that moment. */
  print: (write: (code: string) => void) => void;
  redeem: (given: unknown) => boolean;
}

/** One run, one secret, held only in this closure. No replacement after use or five guesses. */
export function localCode(
  notice: (event: 'used' | 'killed') => void,
  now: () => number = () => performance.now(),
): LocalCode {
  const secret = Buffer.from(
    Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join(''),
  );
  let printed: number | undefined;
  let ended = false;
  let wrong = 0;
  return {
    print(write) {
      if (printed !== undefined) return;
      printed = now();
      const text = secret.toString();
      write(`${text.slice(0, 3)}-${text.slice(3)}`);
    },
    redeem(given) {
      if (printed === undefined || ended || now() - printed >= lifetime) return false;
      const text = typeof given === 'string' ? given.toUpperCase().replace(/[\s-]/g, '') : '';
      const candidate = Buffer.from(text);
      const matches = timingSafeEqual(
        candidate.length === secret.length ? candidate : Buffer.alloc(6),
        secret,
      );
      if (matches && candidate.length === secret.length) {
        ended = true;
        secret.fill(0);
        notice('used');
        return true;
      }
      if (++wrong === 5) {
        ended = true;
        secret.fill(0);
        notice('killed');
      }
      return false;
    },
  };
}

/** No token is needed here; a same-origin JSON POST and the in-memory code are required. */
export async function exchangeCode(
  req: IncomingMessage,
  code: LocalCode,
  port: number,
  token: string,
): Promise<{ status: number; body: { token: string } | { reason: 'code-refused' } }> {
  const refused = { status: 403, body: { reason: 'code-refused' as const } };
  const origin = req.headers.origin;
  if (
    req.method !== 'POST' ||
    !allowedHost(req.headers.host, port) ||
    origin !== `http://${req.headers.host}` ||
    !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')
  )
    return refused;
  let given: unknown;
  try {
    given = codeExchangeBodySchema.parse(await bodyOf(req, 2_000)).code;
  } catch {
    // Malformed JSON and invalid bodies spend a guess too, without echoing the input.
  }
  // redeem ends the code synchronously, before any further await or response.
  return code.redeem(given) ? { status: 200, body: { token } } : refused;
}
