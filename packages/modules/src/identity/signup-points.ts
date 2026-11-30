import { type Ctx, hookPoint } from '@buffcore/server';

/** Request cookies stay off actors, events and logs. Only the sign-up boundary reads them. */
export const signupCookies = new WeakMap<Ctx, string>();

/** Only non-auth cookies cross the sign-up hook, including when a provider creates the user. */
export function signupCookieValues(
  product: string,
  header?: string | null,
): Readonly<Record<string, string>> {
  // The sign-in library's own prefix when a product has no name (`cookiePrefix` in auth.ts).
  const prefix = product || 'better-auth';
  const cookies: Record<string, string> = Object.create(null);
  for (const part of (header ?? '').split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    const name = part.slice(0, separator).trim();
    if (!name || name.replace(/^__(Secure|Host)-/, '').startsWith(`${prefix}.`)) continue;
    if (!Object.hasOwn(cookies, name)) cookies[name] = part.slice(separator + 1).trim();
  }
  return Object.freeze(cookies);
}

export interface Signup {
  accountId: string;
  userId: string;
  at: Date;
  cookies: Readonly<Record<string, string>>;
}

/** Each answer runs in a savepoint of the new account's transaction, for email and providers. */
export const onSignup = hookPoint<(ctx: Ctx, signup: Signup) => Promise<void>>(
  'identity.onSignup',
  'all',
);
