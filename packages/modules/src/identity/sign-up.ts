// Sign-up (`POST /v1/sign-up`): open to anyone who passes the bot check (BC-D29: no invite code).
import { signInSettings } from '@buffcore/config';
import { AppError, type Ctx } from '@buffcore/server';
import { APIError } from 'better-auth/api';
import { getAuth } from './auth.ts';
import { requireHuman } from './bot-check.ts';
import { signupContext } from './new-account.ts';
import { queueCodeSignUp } from './sign-up-code.ts';
import { signupCookies } from './signup-points.ts';

export const passwordLeaked = new AppError({
  code: 'password_leaked',
  status: 400,
  messageKey: 'identity.errors.passwordLeaked',
});

/** A password where the product's members don't use one (`signIn.methods` without `password`). */
export const passwordOff = new AppError({
  code: 'password_off',
  status: 400,
  messageKey: 'identity.errors.passwordOff',
});

/** No password where members sign up with one (`signIn.methods` without `email-code`). */
export const passwordNeeded = new AppError({
  code: 'password_needed',
  status: 400,
  messageKey: 'identity.errors.passwordNeeded',
});

interface SignUpInput {
  name: string;
  email: string;
  password?: string | undefined;
  locale?: string | undefined;
  check?: string | undefined;
}

/**
 * Sign up: the member, their account (`new-account.ts`) and an emailed code. An address that
 * already has an account gets the same answer, and nothing is made or spent: only that address
 * learns it already has one, by email. With a password, the code checks the address and the
 * library emails a known one to sign in instead (`onExistingUserSignUp`, auth.ts); a password
 * found in known leaks is refused for every address alike (`leaked-passwords.ts`). Without one
 * (`email-code` on), a queued job does the rest for every address alike (`sign-up-code.ts`).
 */
export async function signUp(
  ctx: Ctx,
  input: SignUpInput,
): Promise<'verify-email' | 'sign-in-code'> {
  const { methods } = signInSettings(ctx.app.product);
  if (input.password !== undefined && !methods.includes('password')) throw passwordOff;
  if (input.password === undefined && !methods.includes('email-code')) throw passwordNeeded;
  await requireHuman(ctx.app, input.check);
  const locale = input.locale ?? ctx.locale;
  if (input.password === undefined) {
    await queueCodeSignUp(ctx, { name: input.name, email: input.email, locale });
    return 'sign-in-code';
  }
  try {
    await signupContext.run(ctx, () =>
      getAuth(ctx.app).api.signUpEmail({
        headers: { cookie: signupCookies.get(ctx) ?? '' },
        // `locale` is an extra user field; the library's inferred body type doesn't list it.
        body: { name: input.name, email: input.email, password: input.password, locale } as never,
      }),
    );
  } catch (error) {
    if (error instanceof APIError && error.body?.code === 'PASSWORD_LEAKED') throw passwordLeaked;
    throw error;
  }
  return 'verify-email';
}
