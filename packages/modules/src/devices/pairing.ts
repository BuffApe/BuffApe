import { createHmac, randomInt } from 'node:crypto';
import { type DeviceGrant, pairDevice } from '@buffcore/contracts/devices';
import { type App, type Ctx, clientLimit, type ModuleManifest } from '@buffcore/server';
import { devicesConfig } from './config.ts';
import { pairingCodeInvalid } from './errors.ts';
import { checkProfiles, createGrant, memberOf, requirePin } from './grants.ts';

/**
 * Pairing codes: a member makes one, another device enters it and gets a grant. Codes are random
 * digits (the product's length), live in Redis only (the product's minutes), work once, and an
 * account has one live code at a time. The pair route answers anyone, so it is limited per client
 * address.
 */

/** Tries of the pair route per client address and window, on top of the global limit. */
export const PAIR_TRIES = 10;
export const PAIR_WINDOW_SECONDS = 15 * 60;

/** What a live code holds: whose account, which profiles, and the member who made it. */
interface Pending {
  accountId: string;
  profileIds: string[];
  createdBy: string;
}

/** A code has few digits, so it is stored keyed with the server's secret: Redis alone can't reverse it. */
const hashCode = (app: App, code: string) =>
  createHmac('sha256', app.env.APE_AUTH_SECRET).update(code).digest('hex');
const codeKey = (app: App, hash: string) => `${app.keyPrefix}devices:code:${hash}`;
const accountKey = (app: App, accountId: string) =>
  `${app.keyPrefix}devices:account-code:${accountId}`;

/**
 * A member makes a code for the profiles given, once the account has its PIN. It replaces the
 * account's last code.
 */
export async function createPairingCode(ctx: Ctx, accountId: string, profileIds: string[]) {
  const createdBy = memberOf(ctx, accountId);
  await requirePin(ctx, accountId);
  const pending: Pending = {
    accountId,
    profileIds: await checkProfiles(ctx, accountId, profileIds),
    createdBy,
  };
  const { digits, minutes } = devicesConfig(ctx.app).pairing;
  const { app } = ctx;
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = String(randomInt(0, 10 ** digits)).padStart(digits, '0');
    const hash = hashCode(app, code);
    const free = await app.redis.set(
      codeKey(app, hash),
      JSON.stringify(pending),
      'EX',
      minutes * 60,
      'NX',
    );
    if (free !== 'OK') continue; // another account's live code: draw again
    const last = await app.redis.set(accountKey(app, accountId), hash, 'EX', minutes * 60, 'GET');
    if (last && last !== hash) await app.redis.del(codeKey(app, last));
    return { code, expiresAt: new Date(Date.now() + minutes * 60_000).toISOString() };
  }
  throw new Error('No free pairing code: nearly every code of this length is live');
}

/**
 * A device enters a code: it works once (taken atomically), and the profiles are checked again,
 * since one may have been deleted or lost a required consent meanwhile.
 */
export async function pair(ctx: Ctx, input: { code: string; name: string }): Promise<DeviceGrant> {
  const digits = input.code.replace(/\D/g, '');
  const taken = digits
    ? await ctx.app.redis.getdel(codeKey(ctx.app, hashCode(ctx.app, digits)))
    : null;
  if (!taken) throw pairingCodeInvalid;
  const { accountId, profileIds, createdBy } = JSON.parse(taken) as Pending;
  const checked = await checkProfiles(ctx, accountId, profileIds);
  return createGrant(ctx, { accountId, name: input.name, profileIds: checked, createdBy });
}

/**
 * The pair route's own limit per client address, added to that route alone when it is registered
 * (the module's plugin runs just before its routes are): a code is guessed by trying them.
 */
export const pairingLimit: NonNullable<ModuleManifest['plugin']> = async (fastify, app) => {
  const limit = clientLimit(app, 'pair', PAIR_TRIES, PAIR_WINDOW_SECONDS);
  fastify.addHook('onRoute', (options) => {
    if (options.config?.def !== pairDevice) return;
    options.preHandler = [limit, ...[options.preHandler ?? []].flat()];
  });
};
