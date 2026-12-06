import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { signInSettings } from '@buffcore/config';
import type { ConfirmDevice } from '@buffcore/contracts/identity';
import type { App } from '@buffcore/server';
import type { BetterAuthPlugin, GenericEndpointContext } from 'better-auth';
import { APIError, createAuthEndpoint } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { parseUserOutput } from 'better-auth/db';
import { z } from 'zod';
import { CODE_MINUTES, CODE_TRIES, codesKey, wrongCode } from './auth-rules.ts';
import { deviceLabel } from './device-label.ts';
import { sendNewDeviceCode } from './emails.ts';
import { clearTries, countWrong, locked, pausedFor } from './password-lock.ts';

/**
 * The step that confirms a member's new device (`new-device.ts`). A right password from a device
 * the member hasn't confirmed answers 403 `confirm_device` with no session, a one-time token and
 * the ways to confirm; the member is emailed a 6-digit code at once. The code works for
 * `CODE_MINUTES`, `CODE_TRIES` tries and once, like every emailed code, and only with its token:
 * `POST /v1/auth/sign-in/confirm-device { token, code }` then gives the session, on the device
 * that sent it. A passkey confirms by signing in with it. A wrong, expired or used code answers
 * as a wrong code anywhere and counts toward the address's pause (`password-lock.ts`), which holds
 * this step too. The token and code live in Redis for an hour, the code hashed with its token.
 * An address is sent at most `NEW_DEVICE_CODES_PER_HOUR` of these emails; past that the answer is
 * the same, and only a passkey (or the hour) confirms. The session keeps the sign-in's
 * `rememberMe: false`.
 */

/** New-device emails one address is sent in an hour, so a password holder can't flood it. */
export const NEW_DEVICE_CODES_PER_HOUR = 5;

export const CONFIRM_PATH = '/sign-in/confirm-device';
/** A confirmation is kept this long after it's made, so a late or second use still counts. */
const KEEP_SECONDS = 3_600;

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const pendingKey = (app: App, token: string) => `${app.keyPrefix}new-device:${sha256(token)}`;
const codeHash = (token: string, code: string) => sha256(`${token}:${code}`);

/** Whether the product confirms members' new devices (`signIn.newDevice`). */
const confirming = (app: App) => signInSettings(app.product).newDevice === 'confirm';

/**
 * A right password on a device to confirm: email the member a code, and answer with the token
 * that goes with it. Only the person who sent the right password ever sees this answer.
 */
export async function askToConfirm(
  app: App,
  userId: string,
  email: string,
  ctx: GenericEndpointContext,
): Promise<APIError> {
  const token = randomBytes(32).toString('base64url');
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const key = pendingKey(app, token);
  const sent = codesKey(app, 'new-device-codes', email);
  const results = await app.redis
    .multi()
    .hset(key, {
      userId,
      email,
      code: codeHash(token, code),
      until: String(Date.now() + CODE_MINUTES * 60_000),
      tries: '0',
      forget: (await forgetful(ctx)) ? '1' : '0',
    })
    .expire(key, KEEP_SECONDS)
    .incr(sent)
    .expire(sent, 3_600, 'NX')
    .exec();
  if (Number(results?.[2]?.[1] ?? 0) <= NEW_DEVICE_CODES_PER_HOUR) {
    sendNewDeviceCode(app, email, {
      code,
      minutes: CODE_MINUTES,
      ...deviceLabel(ctx.headers?.get('user-agent')),
    });
  }
  const details: ConfirmDevice = {
    token,
    ways:
      signInSettings(app.product).members.passkeys === 'offer'
        ? ['email-code', 'passkey']
        : ['email-code'],
    minutes: CODE_MINUTES,
  };
  return new APIError('FORBIDDEN', {
    code: 'confirm_device',
    message: 'Confirm this device with the code we emailed you.',
    details,
  });
}

/** A sign-in that asked not to be remembered: `rememberMe: false`, or two-step's own mark of it. */
async function forgetful(ctx: GenericEndpointContext): Promise<boolean> {
  if ((ctx.body as { rememberMe?: unknown } | undefined)?.rememberMe === false) return true;
  const mark = ctx.context.authCookies.dontRememberToken.name;
  return Boolean(await ctx.getSignedCookie(mark, ctx.context.secret));
}

const same = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** A refusal: the address's pause when this try starts it, else a wrong code's answer. */
const refuse = async (app: App, email: string) => (await countWrong(app, email)) ?? wrongCode();

/** The sign-in library's plugin with the confirmation step. */
export function newDeviceConfirm(app: App) {
  return {
    id: 'buffcore-new-device',
    endpoints: {
      confirmDevice: createAuthEndpoint(
        CONFIRM_PATH,
        {
          method: 'POST',
          body: z.object({ token: z.string().min(1).max(100), code: z.string().max(20) }),
        },
        async (ctx) => {
          if (!confirming(app)) throw new APIError('NOT_FOUND');
          const { token, code } = ctx.body;
          const key = pendingKey(app, token);
          const pending = await app.redis.hgetall(key);
          const { userId, email } = pending;
          if (!userId || !email) return wrongCode();
          const left = await pausedFor(app, email);
          if (left > 0) return locked(left);
          // Counted at once, so parallel tries can't share one; a key that ran out meanwhile
          // isn't left behind with no expiry.
          const counted = await app.redis
            .multi()
            .hincrby(key, 'tries', 1)
            .expire(key, KEEP_SECONDS, 'NX')
            .exec();
          const tries = Number(counted?.[0]?.[1] ?? CODE_TRIES + 1);
          const right =
            tries <= CODE_TRIES &&
            Date.now() <= Number(pending.until) &&
            same(codeHash(token, code.trim()), pending.code ?? '');
          // The first right try takes it: a second use, even at once, is a wrong code.
          if (!right || (await app.redis.hsetnx(key, 'used', '1')) !== 1) return refuse(app, email);
          const staff = await app.orm.em
            .fork()
            .execute("select 1 from operators where user_id = ? and status = 'active'", [userId]);
          const user = staff.length ? null : await ctx.context.internalAdapter.findUserById(userId);
          if (!user) return wrongCode();
          const forget = pending.forget === '1';
          const session = await ctx.context.internalAdapter.createSession(user.id, forget);
          await setSessionCookie(ctx, { session, user }, forget);
          await clearTries(app, email);
          // The answer a password sign-in gives.
          return ctx.json({
            redirect: false,
            token: session.token,
            user: parseUserOutput(ctx.context.options, user),
          });
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}
