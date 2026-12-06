import { createHash, randomBytes } from 'node:crypto';
import { signInSettings } from '@buffcore/config';
import { SIGN_IN_DEVICE_HEADER } from '@buffcore/contracts/identity';
import { uuidv7 } from '@buffcore/db';
import type { App } from '@buffcore/server';
import type { GenericEndpointContext } from 'better-auth';
import { deviceLabel } from './device-label.ts';
import { askToConfirm } from './new-device-confirm.ts';
import { PASSWORD_SESSION_PATHS } from './password-off.ts';

/**
 * A member's new device is confirmed once (`signIn.newDevice: 'confirm'`, IDENTITY_ACCESS.md).
 * A device is a random ID the server makes: in an httpOnly cookie on the web, and in the app's
 * secure storage on a phone, which the SDK sends as `x-ape-sign-in-device` (and gets a new one
 * back in the same header). Identity keeps only its hash, per member, with its browser, system
 * and when it was first and last seen (`sign_in_devices`). Every member sign-in but a password's
 * confirms its own device: an emailed code, a passkey, Apple or Google, and the confirmation step
 * itself. A password sign-in from a device the member hasn't confirmed answers `confirm_device`
 * with no session (`new-device-confirm.ts`). Active operators are never asked: they have two-step
 * sign-in. Each session is bound to its device, so removing the device signs it out.
 */

const COOKIE = 'sign_in_device';
/** Browsers keep a cookie at most 400 days; it is renewed on each sign-in. */
export const DEVICE_DAYS = 400;
/** 32 random bytes, base64url: anything else is no device. */
const DEVICE_ID = /^[A-Za-z0-9_-]{43}$/;

export const newDeviceOn = (app: App): boolean =>
  signInSettings(app.product).newDevice === 'confirm';

export const hashDeviceId = (id: string): string => createHash('sha256').update(id).digest('hex');

/** The device ID the request carries: the phone's header first, else the browser's cookie. */
function sentDevice(ctx: GenericEndpointContext): { id: string | null; phone: boolean } {
  const header = ctx.headers?.get(SIGN_IN_DEVICE_HEADER);
  if (header !== null && header !== undefined) {
    return { id: DEVICE_ID.test(header) ? header : null, phone: true };
  }
  const cookie = ctx.getCookie(deviceCookie(ctx).name);
  return { id: cookie && DEVICE_ID.test(cookie) ? cookie : null, phone: false };
}

type Cookie = ReturnType<GenericEndpointContext['context']['createAuthCookie']>;

/**
 * A secure cookie is named `__Host-`: only this host sets it, never a sibling host with `Domain=`
 * the parent, so nobody plants an ID in a member's browser from next door.
 */
export function hostOnly(cookie: Cookie): Cookie {
  if (!cookie.attributes.secure) return cookie;
  const { domain: _domain, ...attributes } = cookie.attributes;
  return {
    name: `__Host-${cookie.name.replace(/^__(Secure|Host)-/, '')}`,
    attributes: { ...attributes, path: '/' },
  };
}

const deviceCookie = (ctx: GenericEndpointContext) =>
  hostOnly(ctx.context.createAuthCookie(COOKIE, { maxAge: DEVICE_DAYS * 86_400 }));

/** Give the device its ID back (renewed): in the phone's header, or the browser's cookie. */
function giveDevice(ctx: GenericEndpointContext, id: string, phone: boolean): void {
  if (phone) return void ctx.setHeader(SIGN_IN_DEVICE_HEADER, id);
  const cookie = deviceCookie(ctx);
  ctx.setCookie(cookie.name, id, cookie.attributes);
}

/** This member's known device with this ID, seen now; null when it isn't theirs. */
async function knownDevice(app: App, userId: string, id: string): Promise<string | null> {
  const rows = await app.orm.em
    .fork()
    .execute<{ id: string }[]>(
      'update sign_in_devices set last_seen_at = now() where user_id = ? and id_hash = ? returning id',
      [userId, hashDeviceId(id)],
    );
  return rows[0]?.id ?? null;
}

/**
 * Record the device this member just signed in on as theirs. Its ID is kept only when it is
 * already this member's own device; any other ID (one the client chose, or another member's that
 * someone planted) is replaced by a new one, so nobody can make a device of theirs the member's.
 * A browser two members share confirms again when the other signs in.
 */
async function confirmDevice(
  app: App,
  userId: string,
  sent: { id: string | null; phone: boolean },
  ctx: GenericEndpointContext,
): Promise<string> {
  const em = app.orm.em.fork();
  const known = sent.id ? await knownDevice(app, userId, sent.id) : null;
  if (known && sent.id) {
    giveDevice(ctx, sent.id, sent.phone);
    return known;
  }
  const id = randomBytes(32).toString('base64url');
  const { browser, system } = deviceLabel(ctx.headers?.get('user-agent'));
  const [row] = await em.execute<{ id: string }[]>(
    `insert into sign_in_devices (id, user_id, id_hash, browser, system, first_seen_at, last_seen_at)
     values (?, ?, ?, ?, ?, now(), now())
     on conflict (user_id, id_hash) do update set last_seen_at = now() returning id`,
    [uuidv7(), userId, hashDeviceId(id), browser, system],
  );
  giveDevice(ctx, id, sent.phone);
  return (row as { id: string }).id;
}

/**
 * The sign-in library's `session.create.before` for members while `newDevice` is `confirm`: a
 * password sign-in goes on only from a known device, and every other sign-in confirms its own.
 * The session is marked with its device. Asked only once the password (and two-step code) is
 * right, so a wrong password answers as it always has.
 */
export async function deviceSession<S extends { userId: string }>(
  app: App,
  session: S,
  ctx: GenericEndpointContext | null | undefined,
): Promise<{ data: S & { deviceId: string } } | undefined> {
  if (!ctx || !newDeviceOn(app)) return undefined;
  const [person] = await app.orm.em
    .fork()
    .execute<{ email: string; staff: boolean; two_step: boolean | null }[]>(
      `select u.email, u.two_factor_enabled as two_step,
            exists (select 1 from operators o
                     where o.user_id = u.id and o.status = 'active') as staff
       from users u where u.id = ?`,
      [session.userId],
    );
  if (!person || person.staff) return undefined;
  const sent = sentDevice(ctx);
  if (!PASSWORD_SESSION_PATHS.has(ctx.path)) {
    return { data: { ...session, deviceId: await confirmDevice(app, session.userId, sent, ctx) } };
  }
  const known = sent.id ? await knownDevice(app, session.userId, sent.id) : null;
  // With two-step sign-in on, the library takes this session back and asks for the code (the
  // device is asked about once that is right), or keeps it for a two-step "trusted device", which
  // was trusted from a confirmed device: a known device is bound, so removing it ends the session.
  if (ctx.path === '/sign-in/email' && person.two_step) {
    return known ? { data: { ...session, deviceId: known } } : undefined;
  }
  if (!known) throw await askToConfirm(app, session.userId, person.email, ctx);
  giveDevice(ctx, sent.id as string, sent.phone);
  return { data: { ...session, deviceId: known } };
}
