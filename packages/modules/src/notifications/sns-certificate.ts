import { X509Certificate } from 'node:crypto';
import type { App } from '@buffcore/server';

/**
 * The certificates Amazon SNS signs with (docs/plans/ses-email.md, slice 2, row 7): fetched from
 * the address a message names (the caller has checked its shape), kept, and never allowed to
 * starve the fetching of the real one.
 */

/** A message that is not what it claims: the reason is a closed code for our log, never shown. */
export class SnsRefusal extends Error {
  readonly reason: 'shape' | 'topic' | 'old' | 'certificate' | 'signature';
  constructor(reason: 'shape' | 'topic' | 'old' | 'certificate' | 'signature') {
    super(`sns refused: ${reason}`);
    this.reason = reason;
  }
}

/** We could not fetch what is needed to check it (the message may be fine): ask SNS to send again. */
export class SnsUnavailable extends Error {
  /** The address answered that the certificate is not there (403, 404, 410), not that it is down. */
  readonly gone: boolean;
  constructor(gone = false) {
    super('sns unavailable');
    this.gone = gone;
  }
}

const CERT_MS = 6 * 60 * 60_000;
/** A certificate is served past its 6 hours only after a network error or 5xx, and not past 24 h in all. */
const STALE_MAX_MS = 24 * 60 * 60_000;
const FAILED_MS = 10_000;
const MAX_CERTS = 8;
const MAX_FAILED = 16;
const FETCH_PER_MINUTE = 10;
const CERT_MAX_BYTES = 16 * 1024;

interface Certs {
  /** Certificates valid when fetched, least recently used first; `at` is the last good fetch. */
  good: Map<string, { at: number; cert: X509Certificate }>;
  /** Addresses that failed, with why, for a few seconds: never in the same map as a good one. */
  failed: Map<string, { at: number; error: SnsRefusal | SnsUnavailable }>;
  inflight: Map<string, Promise<X509Certificate>>;
  /** When each fetch of an address not known to be good started (the budget). */
  fetches: number[];
}
const caches = new WeakMap<object, Certs>();

export const validAt = (cert: X509Certificate, now: number) =>
  now >= cert.validFromDate.getTime() && now <= cert.validToDate.getTime();

/** One fetch of the certificate; a redirect, a long answer or a slow one fails, and so does bad PEM. */
async function fetchCertificate(app: Pick<App, 'http'>, url: string): Promise<X509Certificate> {
  let res: Awaited<ReturnType<App['http']['request']>>;
  try {
    res = await app.http.request({
      method: 'GET',
      url,
      redirect: 'error',
      maxBytes: CERT_MAX_BYTES,
      timeoutMs: 5_000,
      retries: 0,
    });
  } catch {
    throw new SnsUnavailable();
  }
  if (res.status !== 200) throw new SnsUnavailable([403, 404, 410].includes(res.status));
  try {
    return new X509Certificate(res.text);
  } catch {
    throw new SnsRefusal('certificate');
  }
}

const remember = <V>(map: Map<string, V>, url: string, value: V, max: number) => {
  map.delete(url);
  map.set(url, value);
  while (map.size > max) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
};

/**
 * The certificate at an address.
 * - A good one is kept 6 hours (a use keeps it among the 8 kept); only a certificate valid now is
 *   kept, so an old AWS file cannot push out the current one.
 * - One past its 6 hours is fetched again outside the budget. If that fails with a network error
 *   or a 5xx it is served for up to 24 hours in all; after a 403, 404 or 410, or past its own
 *   validity, it is dropped and never served.
 * - Every failure, of an unknown address or a refetch, is remembered 10 seconds in a map of its
 *   own (at most 16), so no failure pushes a good certificate out and none is fetched in a loop.
 * - Only an address not known to be good spends the budget of 10 fetches a minute.
 */
export function certificate(app: Pick<App, 'http'>, url: string): Promise<X509Certificate> {
  const state = caches.get(app) ?? {
    good: new Map(),
    failed: new Map(),
    inflight: new Map(),
    fetches: [],
  };
  caches.set(app, state);
  const now = Date.now();
  let known = state.good.get(url);
  if (known && !validAt(known.cert, now)) {
    state.good.delete(url);
    known = undefined;
  }
  if (known) remember(state.good, url, known, MAX_CERTS);
  if (known && now - known.at < CERT_MS) return Promise.resolve(known.cert);
  const shared = state.inflight.get(url);
  if (shared) return shared;
  const failed = state.failed.get(url);
  if (failed && now - failed.at < FAILED_MS) {
    const transient = failed.error instanceof SnsUnavailable && !failed.error.gone;
    if (known && transient && now - known.at < STALE_MAX_MS) return Promise.resolve(known.cert);
    return Promise.reject(failed.error);
  }
  if (!known) {
    state.fetches = state.fetches.filter((at) => now - at < 60_000);
    if (state.fetches.length >= FETCH_PER_MINUTE) return Promise.reject(new SnsUnavailable());
    state.fetches.push(now);
  }
  const fetching = fetchCertificate(app, url).then(
    (cert) => {
      state.inflight.delete(url);
      if (!validAt(cert, Date.now())) {
        // not kept: it cannot push out a current certificate, and it is refused each time
        state.good.delete(url);
        const error = new SnsRefusal('certificate');
        remember(state.failed, url, { at: Date.now(), error }, MAX_FAILED);
        throw error;
      }
      state.failed.delete(url);
      remember(state.good, url, { at: Date.now(), cert }, MAX_CERTS);
      return cert;
    },
    (error: unknown) => {
      state.inflight.delete(url);
      const why = error instanceof SnsRefusal ? error : (error as SnsUnavailable);
      remember(state.failed, url, { at: Date.now(), error: why }, MAX_FAILED);
      const transient = why instanceof SnsUnavailable && !why.gone;
      if (known && transient && Date.now() - known.at < STALE_MAX_MS) return known.cert;
      state.good.delete(url);
      throw why;
    },
  );
  state.inflight.set(url, fetching);
  return fetching;
}
