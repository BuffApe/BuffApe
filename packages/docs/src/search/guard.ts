// What holds docs search back: a search reads every live doc's text (about 1 s at 1,000 docs), so
// each address may ask 30 times a minute across the three search paths (a fixed window counted in
// the product's Redis, keyed by the address the server trusts), and each process runs at most 4
// searches at once. Past either, a short answer: 429 or 503, with `Retry-After`, never a render.
import { escapeHtml } from '@buffcore/publish';
import type { Ctx, PageHtml, PageRequest } from '@buffcore/server';

/** Asks an address may make a minute, across the search paths. */
export const SEARCH_LIMIT = 30;
/** Searches one process runs at once. */
export const MAX_RUNNING = 4;

const WINDOW_MS = 60_000;

/** One atomic step: count the ask, and give a new key its expiry, so none lives without one. */
const COUNT = `
local count = redis.call('incr', KEYS[1])
if count == 1 then redis.call('pexpire', KEYS[1], ARGV[1]) end
return count`;
let running = 0;

/** A refusal: the status, how many seconds to wait, and the catalog key saying why. */
export interface Refusal {
  status: 429 | 503;
  retryAfter: number;
  message: 'docs.search.limited' | 'docs.search.busy';
}

/**
 * Count this ask against the address's minute. The seconds left in the minute once it is over the
 * limit, else null. No address, or an error Redis returns (logged), lets the ask through; a Redis
 * that hangs holds the ask as long as its client waits.
 */
export async function overLimit(ctx: Ctx, ip: string | undefined): Promise<number | null> {
  if (!ip) return null;
  const now = Date.now();
  const window = Math.floor(now / WINDOW_MS);
  const key = `${ctx.app.keyPrefix}docs:search:${window}:${ip}`;
  try {
    const count = Number(await ctx.app.redis.eval(COUNT, 1, key, WINDOW_MS));
    if (count <= SEARCH_LIMIT) return null;
    return Math.max(1, Math.ceil(((window + 1) * WINDOW_MS - now) / 1000));
  } catch (error) {
    ctx.log.warn({ err: error }, 'docs search limit not counted');
    return null;
  }
}

/** The address's limit only: for the script, which is cheap. */
export async function limited(request: Pick<PageRequest, 'ip'>, ctx: Ctx): Promise<Refusal | null> {
  const wait = await overLimit(ctx, request.ip);
  return wait === null ? null : { status: 429, retryAfter: wait, message: 'docs.search.limited' };
}

/** Run a search under the address's limit and the process's cap, or say why not. */
export async function guarded<T>(
  request: Pick<PageRequest, 'ip'>,
  ctx: Ctx,
  work: () => Promise<T>,
): Promise<T | Refusal> {
  const refused = await limited(request, ctx);
  if (refused) return refused;
  if (running >= MAX_RUNNING) return { status: 503, retryAfter: 2, message: 'docs.search.busy' };
  running += 1;
  try {
    return await work();
  } finally {
    running -= 1;
  }
}

export const isRefusal = (value: unknown): value is Refusal =>
  typeof value === 'object' && value !== null && 'retryAfter' in value;

/** A refusal as the page door sends it: JSON, a small HTML page or plain text, never kept. */
export function refusalAnswer(
  refusal: Refusal,
  text: string,
  as: 'json' | 'html' | 'text',
  locale: string,
): PageHtml {
  const headers = {
    'cache-control': 'no-store',
    'retry-after': String(refusal.retryAfter),
    'content-language': locale,
  };
  if (as === 'json') {
    const error = refusal.status === 429 ? 'rate_limited' : 'busy';
    const html = JSON.stringify({ error, summary: text, results: [] });
    return { status: refusal.status, type: 'application/json', html, headers };
  }
  if (as === 'text') return { status: refusal.status, type: 'text/plain', html: text, headers };
  const safe = escapeHtml(text);
  const html = `<!doctype html><html lang="${escapeHtml(locale)}" dir="auto"><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${safe}</title></head><body><main><p role="alert">${safe}</p></main></body></html>`;
  return { status: refusal.status, html, headers };
}
