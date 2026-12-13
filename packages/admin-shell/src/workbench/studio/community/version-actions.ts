// The version notice's two calls to the studio's own server (C3): the read and a choice.
import {
  type VersionAnswer,
  type VersionBody,
  versionAnswerSchema,
} from '@buffcore/contracts/workbench';

export interface VersionActions {
  /** The last answer while it is under ten minutes old, else a fresh one. */
  read: (signal?: AbortSignal) => Promise<VersionAnswer | undefined>;
  act: (body: VersionBody) => Promise<VersionAnswer | undefined>;
}

/** An answer of the right shape, or undefined: an unreachable server never shows a chip. */
async function answer(response: Promise<Response>): Promise<VersionAnswer | undefined> {
  try {
    const res = await response;
    const parsed = versionAnswerSchema.safeParse(await res.json());
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** The server's own check runs at most once a day; the page asks it at most every ten minutes. */
const FRESH = 10 * 60_000;

export function versionActions(
  fetch: typeof globalThis.fetch,
  headers: Record<string, string>,
  clock: () => number = Date.now,
): VersionActions {
  let last: { at: number; answer: VersionAnswer } | undefined;
  const keep = (got: VersionAnswer | undefined) => {
    if (got) last = { at: clock(), answer: got };
    return got;
  };
  return {
    read: async (signal) =>
      last && clock() - last.at < FRESH
        ? last.answer
        : keep(await answer(fetch('/api/version', { headers, signal }))),
    act: async (body) =>
      keep(
        await answer(
          fetch('/api/version', {
            method: 'POST',
            headers: { ...headers, 'content-type': 'application/json' },
            body: JSON.stringify(body),
          }),
        ),
      ),
  };
}
