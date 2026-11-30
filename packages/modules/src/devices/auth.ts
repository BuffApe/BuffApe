import { DEVICE_HEADER, PROFILE_HEADER } from '@buffcore/contracts/devices';
import type { Actor, App, Ctx } from '@buffcore/server';
import { refuseUnconsented } from '../consent/index.ts';
import { IDENTITY_SQL } from '../identity/index.ts';
import { PROFILES_SQL, profilePaused } from '../profiles/index.ts';
import { DEVICE, deviceActor, deviceOf, PROFILE, profileActor } from './claims.ts';
import { deviceUnknown, profileNotOnDevice } from './errors.ts';
import { grantKey, hashSecret } from './grants.ts';

/**
 * Who is behind a device request (the `server.authenticate` hook): the device's grant comes from
 * the `x-ape-device` header, the profile it acts as from `x-ape-profile`. The header wins over a
 * session cookie (identity steps aside for it), so a device in profile mode never acts as the
 * member whose session may still be stored on it. Closed by default: the server lets a device or
 * profile actor reach only routes that name its kind (`actors`, `claims.ts`).
 */

/**
 * How long a grant stays cached; also how often `last_seen_at` moves while the device is used.
 * The cache finds a secret's device; whether the device may still act is the database's answer.
 */
const CACHE_SECONDS = 5 * 60;

interface Grant {
  deviceId: string;
  accountId: string;
  profileIds: string[];
}

/** The grant behind a secret's hash: from the cache, else from its row, marking the device seen. */
async function readGrant(app: App, secretHash: string): Promise<Grant | null> {
  const key = grantKey(app, secretHash);
  const cached = await app.redis.get(key);
  if (cached) return JSON.parse(cached) as Grant;
  const [row] = await app.orm.em
    .fork()
    .execute<{ id: string; account_id: string; profile_ids: string[] }[]>(
      'update devices set last_seen_at = now() where secret_hash = ? returning id, account_id, profile_ids',
      [secretHash],
    );
  if (!row) return null;
  const grant = { deviceId: row.id, accountId: row.account_id, profileIds: row.profile_ids };
  await app.redis.set(key, JSON.stringify(grant), 'EX', CACHE_SECONDS);
  return grant;
}

/**
 * Read from the database on every request, so removing the device, taking a profile off it,
 * deleting the account or the profile, or pausing the profile stops it at once, whatever the
 * cache still holds: null when the device or its account is gone; otherwise the picked profile's
 * language, null when the device may not act as that profile now, and whether it is paused.
 */
async function live(app: App, deviceId: string, profileId: string | null) {
  const [row] = await app.orm.em.fork().execute<{ locale: string | null; paused: boolean }[]>(
    `select p.locale, p.paused_at is not null as paused from devices d
     join ${IDENTITY_SQL.liveAccounts} a on a.id = d.account_id
     left join ${PROFILES_SQL.live} p on p.id = ? and p.account_id = d.account_id
       and not p.is_test and p.id::text = any(d.profile_ids)
     where d.id = ?`,
    [profileId, deviceId],
  );
  return row ?? null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Whether a device or a profile that asked for a held call is still there, for the rules
 * package's `requesterLive` (BC-D23): the device's grant not removed and its account live, and a
 * profile still on the grant and not deleted. Undefined for any other kind.
 */
export async function deviceIsLive(ctx: Ctx, actor: Actor): Promise<boolean | undefined> {
  if (actor.kind !== DEVICE && actor.kind !== PROFILE) return undefined;
  const device = deviceOf(actor);
  const profileId = actor.kind === PROFILE ? actor.id : null;
  if (!device || !UUID.test(device.deviceId) || (profileId && !UUID.test(profileId))) return false;
  const found = await live(ctx.app, device.deviceId, profileId);
  return found !== null && (profileId === null || found.locale !== null);
}

export async function authenticateDevice(
  request: { headers: Record<string, string | string[] | undefined> },
  app: App,
): Promise<Actor | null> {
  const secret = request.headers[DEVICE_HEADER];
  if (secret === undefined) return null;
  // An unknown grant is refused, not treated as anonymous, so the app knows to set up again.
  if (typeof secret !== 'string' || secret.length > 100) throw deviceUnknown;
  const grant = await readGrant(app, hashSecret(secret));
  if (!grant) throw deviceUnknown;
  const { deviceId, accountId, profileIds } = grant;
  const picked = request.headers[PROFILE_HEADER];
  if (picked === undefined) {
    if (!(await live(app, deviceId, null))) throw deviceUnknown;
    return deviceActor(grant);
  }
  if (typeof picked !== 'string' || !profileIds.includes(picked)) throw profileNotOnDevice;
  const found = await live(app, deviceId, picked);
  if (!found) throw deviceUnknown;
  if (!found.locale) throw profileNotOnDevice;
  if (found.paused) throw profilePaused;
  // A profile actor carries its account, never `accountIds`, so every member check refuses it.
  const actor = profileActor(grant, picked, found.locale);
  await refuseUnconsented(app.ctx({ actor }), { profileId: picked, accountId });
  return actor;
}
