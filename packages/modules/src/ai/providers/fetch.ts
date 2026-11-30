import { Agent } from 'undici';

/**
 * Node's fetch waits at most 300 s for a response's headers and between its chunks, below the
 * 600 s a profile's `timeoutMs` allows: a model that thinks a long answer through before it
 * streams (Gemini drawing a 200-node map) failed with "Headers Timeout Error". Every provider
 * calls through this fetch instead, with those waits off, so the profile's limit governs: the
 * call's abort signal ends it.
 */
const unlimited = new Agent({ headersTimeout: 0, bodyTimeout: 0 });

/** Node's fetch, read when called (tests stub it), without its own time limits. */
export const providerFetch: typeof fetch = (input, init) =>
  globalThis.fetch(input, { ...init, dispatcher: unlimited } as RequestInit);
