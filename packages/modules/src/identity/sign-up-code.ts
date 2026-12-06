import { randomUUID } from 'node:crypto';
import { type Ctx, enqueue } from '@buffcore/server';
import { getAuth } from './auth.ts';
import { signupContext } from './new-account.ts';
import { signupCookies } from './signup-points.ts';

/**
 * Sign-up by emailed code, with no password. The answer does the same work for every address:
 * the details wait in Redis under a random ID for an hour, and one job carries that ID, so no
 * lookup and no insert happen before the answer. The job then makes the member unconfirmed (their
 * account with them, `giveAccount`) unless the address has one, and sends a sign-in code either
 * way; signing in with it confirms the address (the library's code sign-in). A parallel sign-up
 * that made the address first counts as a known address. A job that runs more than an hour late
 * finds no details and is dropped, with a warning in the log.
 */

export const CODE_SIGN_UP_JOB = 'identity.code_sign_up';

const HOUR = 3_600;
const keyOf = (ctx: Pick<Ctx, 'app'>, id: string) => `${ctx.app.keyPrefix}code-sign-up:${id}`;

interface Waiting {
  name: string;
  email: string;
  locale: string;
  cookie: string;
}

export async function queueCodeSignUp(ctx: Ctx, input: Omit<Waiting, 'cookie'>): Promise<void> {
  const id = randomUUID();
  const waiting: Waiting = {
    ...input,
    email: input.email.toLowerCase(),
    cookie: signupCookies.get(ctx) ?? '',
  };
  await ctx.app.redis.set(keyOf(ctx, id), JSON.stringify(waiting), 'EX', HOUR);
  await enqueue(ctx, CODE_SIGN_UP_JOB, { id });
}

/** The users' own email constraint only: any other failure is a real one. */
const EMAIL_TAKEN = 'users_email_unique';
function emailTaken(error: unknown): boolean {
  const e = error as { code?: unknown; constraint?: unknown; message?: unknown; cause?: unknown };
  if (e?.cause && emailTaken(e.cause)) return true;
  if (e?.code === '23505' && e.constraint === EMAIL_TAKEN) return true;
  return e?.code === '23505' && String(e.message).includes(`"${EMAIL_TAKEN}"`);
}

export async function runCodeSignUp(payload: unknown, ctx: Ctx): Promise<void> {
  const { id } = payload as { id: string };
  // Read, and deleted only once the code went: a run that fails is retried with it.
  const raw = await ctx.app.redis.get(keyOf(ctx, id));
  if (!raw) {
    ctx.app.log.warn(
      { job: CODE_SIGN_UP_JOB },
      'code sign-up dropped: its details expired or were used',
    );
    return;
  }
  const { name, email, locale, cookie } = JSON.parse(raw) as Waiting;
  const auth = getAuth(ctx.app);
  const { internalAdapter } = await auth.$context;
  if (!(await internalAdapter.findUserByEmail(email))) {
    signupCookies.set(ctx, cookie);
    try {
      await signupContext.run(ctx, () =>
        internalAdapter.createUser(
          { name, email, emailVerified: false, locale } as never,
          { method: 'email-otp' } as never,
        ),
      );
    } catch (error) {
      // Made by a parallel sign-up, or by this one's earlier try: a known address now.
      if (!emailTaken(error)) throw error;
    }
  }
  await auth.api.sendVerificationOTP({ body: { email, type: 'sign-in' } });
  await ctx.app.redis.del(keyOf(ctx, id));
}
