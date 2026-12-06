import { createHash, timingSafeEqual } from 'node:crypto';
import { HOST_KEY_HEADER, HOST_KIND } from '@buffcore/contracts/services';
import { type Actor, type App, AppError, type Ctx } from '@buffcore/server';
import { actorKinds } from '../identity/index.ts';

/**
 * The host's key (HS1): the host makes a random key and keeps it; the product holds only its
 * SHA-256 (`APE_HOST_KEY_SHA256`). A request whose `x-host-key` hashes to it is the `host` kind,
 * which reaches only the two routes that name it. The key carries no scope of its own: what it
 * reaches is the product's `hostSettings`, so whoever holds it can't widen it. Changing the hash
 * stops the old key at once, and a proposal it left waiting can't run. The host actor's ID, kept on
 * audit rows and as `changedBy`, is `key:` and the first 12 hex characters of that hash: a
 * fingerprint that tells keys apart, never the key.
 */

export const hostKind = actorKinds.add({
  [HOST_KIND]: {
    description:
      "The host's agent on the product's machine, signed in with the host's key: it reads the allow-listed fields of the product's one host service and proposes changes an Owner approves.",
    header: HOST_KEY_HEADER,
  },
});

/** One answer for every key that doesn't work here, so it tells a guesser nothing. */
export const hostKeyInvalid = new AppError({
  code: 'host_key_invalid',
  status: 401,
  messageKey: 'host.errors.keyInvalid',
});

/** The host actor's ID: a short fingerprint of the hash, so a new key is a new requester. */
const idOf = (hash: string) => `key:${hash.slice(0, 12)}`;

/** The `server.authenticate` hook's part: null without the header; else the host or a refusal. */
export async function authenticateHost(
  request: { headers: Record<string, string | string[] | undefined> },
  app: App,
): Promise<Actor | null> {
  const key = request.headers[HOST_KEY_HEADER];
  if (key === undefined) return null;
  const expected = app.env.APE_HOST_KEY_SHA256;
  // A key is random, 32 bytes or more: anything shorter is refused, whatever its hash.
  if (typeof key !== 'string' || key.length < 32 || key.length > 200 || !expected)
    throw hostKeyInvalid;
  const given = createHash('sha256').update(key).digest();
  if (!timingSafeEqual(given, Buffer.from(expected, 'hex'))) throw hostKeyInvalid;
  return { kind: HOST_KIND, id: idOf(expected) };
}

/** Whether the host that asked for a held call still holds the key in force (`requesterLive`). */
export async function hostIsLive(ctx: Ctx, actor: Actor): Promise<boolean | undefined> {
  if (actor.kind !== HOST_KIND) return undefined;
  const expected = ctx.app.env.APE_HOST_KEY_SHA256;
  return Boolean(expected) && actor.id === idOf(expected as string);
}
