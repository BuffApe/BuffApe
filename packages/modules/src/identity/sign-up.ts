// Sign-up (`POST /v1/sign-up`): open to anyone who passes the bot check (BC-D29: no invite code).
import { AppError, type Ctx } from '@buffcore/server';
import { APIError } from 'better-auth/api';
import { getAuth } from './auth.ts';
import { requireHuman } from './bot-check.ts';
import { signupContext } from './new-account.ts';
import { signupCookies } from './signup-points.ts';

export const passwordLeaked = new AppError({
  code: 'password_leaked',
  status: 400,
  messageKey: 'identity.errors.passwordLeaked',
});

/**
 * Sign up: the member, their account (`new-account.ts`) and an emailed code to check the address.
 * An address that already has an account gets the same answer, and nothing is made or spent: the
 * sign-in library answers as for a new address and emails it to sign in instead
 * (`onExistingUserSignUp`, auth.ts), so no answer says whether an address has an account. A
 * password found in known leaks is refused for every address alike (`leaked-passwords.ts`).
 */
export async function signUp(
  ctx: Ctx,
  input: {
    name: string;
    email: string;
    password: string;
    locale?: string | undefined;
    check?: string | undefined;
  },
): Promise<void> {
  await requireHuman(ctx.app, input.check);
  const locale = input.locale ?? ctx.locale;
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
}
