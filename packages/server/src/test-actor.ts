import type { CoreEnv } from '@buffcore/config';
import type { Actor } from './module.ts';

/** The header a test acts through (`actAs` in `@buffcore/server/testing` sets it). */
export const TEST_ACTOR_HEADER = 'x-test-actor';

/**
 * Who a test says is acting: the actor in the test header, read only when APE_ENV is `test`.
 * In development and production the header is ignored, so it is never a way in.
 */
export function testActor(
  headers: Record<string, string | string[] | undefined>,
  env: Pick<CoreEnv, 'APE_ENV'>,
): Actor | null {
  const header = headers[TEST_ACTOR_HEADER];
  if (env.APE_ENV !== 'test' || typeof header !== 'string') return null;
  return JSON.parse(header) as Actor;
}
