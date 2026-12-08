/**
 * The test kit (docs/TESTING.md): a product's whole app on a throwaway database, seeded with the
 * `minimal` people, and the headers that act as one of them. A product's tests import only this.
 */
import { runSeeds } from '@buffcore/db';
import type { Actor, Composition, HttpClient } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { closeAuth } from './identity/auth.ts';
import { MINIMAL } from './identity/seeds.ts';

export {
  actAs,
  drainJobs,
  type QueuedJob,
  queuedJobs,
  type TestApp,
  testEnv,
} from '@buffcore/server/testing';
export { type RawMailOptions, receiveRawMail } from './receive-raw-mail.ts';
export { MINIMAL };

/** The seeded owner, an operator with every role: `actAs(owner)`. */
export const owner: Actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] };

/** The seeded member, signed in to their account: `actAs(member)`. */
export const member: Actor = {
  kind: 'member',
  id: MINIMAL.member.id,
  accountIds: [MINIMAL.account.id],
};

/**
 * The product's own composition (`apps/api/src/app.ts`) as a test app: a throwaway database,
 * migrated and seeded with `minimal`, Redis keys under a random prefix, and no outbound calls.
 * `close()` ends it all, the sign-in library's connections too.
 */
export async function createProductTestApp(
  composition: Composition,
  options: { http?: HttpClient; env?: Record<string, string> } = {},
): Promise<TestApp> {
  // The sign-in library opens its own connections when the server starts; they end before the
  // database drops, after a start that another module refuses too.
  const t = await createTestApp({ ...composition, ...options, close: closeAuth });
  try {
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  } catch (error) {
    await t.close().catch(() => undefined);
    throw error;
  }
  return t;
}
