import { AsyncLocalStorage } from 'node:async_hooks';
import type { EntityManager } from '@buffcore/db';
import type { App, Ctx } from '@buffcore/server';
import { newDisplayId } from '../shared/display-id.ts';
import { Account } from './entities.ts';
import { addAccountMember } from './membership-checks.ts';
import { identityOptions } from './options.ts';
import { OWNER } from './rights.ts';
import { onSignup, signupCookieValues } from './signup-points.ts';

/** Carries the caller into the sign-in library's user-created hook. */
export const signupContext = new AsyncLocalStorage<Ctx>();

type AccountOwner = { id: string; locale?: string | null | undefined };

/** Create the account and its primary membership in the caller's transaction. */
export async function createAccount(
  em: EntityManager,
  app: App,
  owner: AccountOwner,
  fixed?: { id: string; displayCode: string },
) {
  const { displayPrefix, accountKind } = identityOptions(app);
  const account = em.create(Account, {
    ...(fixed ? { id: fixed.id } : {}),
    displayId: fixed
      ? `${displayPrefix}-${fixed.displayCode}`
      : await newDisplayId(em, Account, displayPrefix),
    kind: accountKind,
    defaultLocale: owner.locale ?? null,
  });
  addAccountMember(em, { accountId: account.id, userId: owner.id, role: OWNER, isPrimary: true });
  return account;
}

/**
 * Everyone the sign-in library adds (who signs up with email, Apple or Google) gets their own
 * account, as its owner, in their language. It runs once the person is saved, so an address that
 * already has an account, which the library never adds again, gets none.
 */
export async function giveAccount(
  ctx: Ctx,
  user: AccountOwner,
  cookie?: string | null,
): Promise<void> {
  const { app } = ctx;
  await app.orm.em.fork().transactional(async (em) => {
    const account = await createAccount(em, app, user);
    await em.flush();
    const signup = {
      accountId: account.id,
      userId: user.id,
      at: account.createdAt,
      cookies: signupCookieValues(app.product.name, cookie),
    };
    for (const [subscriber, answer] of onSignup.answers(app)) {
      try {
        await em.transactional(
          (tx) => answer({ ...ctx, em: tx, accountId: signup.accountId }, signup),
          { clear: true },
        );
      } catch {
        // A subscriber's error may contain cookie values: keep only its package name.
        app.log.warn({ subscriber }, 'Sign-up subscriber failed');
      }
    }
  });
}
