import { signInSettings } from '@buffcore/config';
import type { MemberDevice, MemberSignIn } from '@buffcore/contracts/identity';
import { type Ctx, forbidden, notFound } from '@buffcore/server';
import { getAuth } from './auth.ts';
import { auditPasskey, memberPasskeys } from './passkeys.ts';

/**
 * "Your sign-in" in the app: the signed-in member's own passkeys while the product offers them
 * (`signIn.members.passkeys`), and removing one; their known devices (`signIn.newDevice`), and
 * removing one, which signs it out and has its next password sign-in confirmed again. Staff keep theirs in the console, under its
 * rules (`your-sign-in.ts`), so they have none here.
 */

/** The signed-in member; staff, a preview and a machine have no "Your sign-in" here. */
async function memberOf(ctx: Ctx): Promise<string> {
  if (ctx.actor?.kind !== 'member' || ctx.actor.preview || ctx.actor.via) throw forbidden();
  const staff = await ctx.em.execute('select 1 from operators where user_id = ?', [ctx.actor.id]);
  if (staff.length > 0) throw forbidden();
  return ctx.actor.id;
}

interface PasskeyRow {
  id: string;
  name: string | null;
  created_at: Date | null;
  last_used_at: Date | null;
}

interface DeviceRow {
  id: string;
  browser: string | null;
  system: string | null;
  first_seen_at: Date;
  last_seen_at: Date;
}

const iso = (at: Date | null) => (at ? new Date(at).toISOString() : null);

export async function memberSignIn(ctx: Ctx): Promise<MemberSignIn> {
  const userId = await memberOf(ctx);
  const rows = await ctx.em.execute<PasskeyRow[]>(
    `select id, name, created_at, last_used_at from auth_passkeys
      where user_id = ? order by created_at, id`,
    [userId],
  );
  const devices = await ctx.em.execute<DeviceRow[]>(
    `select id, browser, system, first_seen_at, last_seen_at from sign_in_devices
      where user_id = ? order by last_seen_at desc, id`,
    [userId],
  );
  return {
    devices: {
      policy: signInSettings(ctx.app.product).newDevice,
      list: devices.map(
        (d): MemberDevice => ({
          id: d.id,
          browser: d.browser,
          system: d.system,
          firstSeenAt: new Date(d.first_seen_at).toISOString(),
          lastSeenAt: new Date(d.last_seen_at).toISOString(),
        }),
      ),
    },
    passkeys: {
      policy: memberPasskeys(ctx.app),
      list: rows.map((r) => ({
        id: r.id,
        name: r.name || '—',
        createdAt: iso(r.created_at) ?? new Date(0).toISOString(),
        lastUsedAt: iso(r.last_used_at),
      })),
    },
  };
}

/** Remove one of the signed-in member's passkeys; another member's is not found. */
export async function removeMemberPasskey(ctx: Ctx, passkeyId: string): Promise<void> {
  const userId = await memberOf(ctx);
  const gone = await ctx.em.execute<{ name: string | null }[]>(
    'delete from auth_passkeys where id = ? and user_id = ? returning name',
    [passkeyId, userId],
  );
  if (!gone[0]) throw notFound();
  await auditPasskey(ctx.app, 'identity.remove_your_passkey', userId, gone[0].name ?? '', 'member');
}

/**
 * Remove one of the signed-in member's known devices; another member's is not found. Its sessions
 * end now (this one too, when it's on it), and its next password sign-in is confirmed again.
 */
export async function removeMemberDevice(ctx: Ctx, deviceId: string): Promise<void> {
  const userId = await memberOf(ctx);
  const gone = await ctx.em.execute<{ id: string }[]>(
    'delete from sign_in_devices where id = ? and user_id = ? returning id',
    [deviceId, userId],
  );
  if (!gone[0]) throw notFound();
  const sessions = await ctx.em.execute<{ token: string }[]>(
    'select token from auth_sessions where device_id = ? and user_id = ?',
    [deviceId, userId],
  );
  const { internalAdapter } = await getAuth(ctx.app).$context;
  for (const { token } of sessions) await internalAdapter.deleteSession(token);
  await ctx.app.hooks.call('server.audit', ctx, {
    action: 'identity.remove_your_device',
    objectType: 'member',
    objectId: userId,
    result: 'ok',
    detail: { device: deviceId },
  });
}
