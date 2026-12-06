import { defineRequestState } from '@better-auth/core/context';
import { SIGN_IN_PROVIDERS } from '@buffcore/contracts/identity';
import { encrypt } from '@buffcore/db';
import type { App } from '@buffcore/server';
import { APIError, getOAuthState } from 'better-auth/api';
import { AuthAccount, User } from '../entities.ts';
import { activeOperator } from '../staff-sign-in.ts';
import { declaredOutside } from './provider.ts';

/**
 * The sign-in library's user and account hooks for providers. Tokens are sealed (AES-256-GCM,
 * `APE_ENCRYPTION_KEY`) on every write. A provider's identity is never added to an active
 * operator (staff sign in with password and authenticator). An outside identity is linked to an
 * existing person only by that person, signed in (`/link-social`): never by a matching email,
 * whatever sign-in rows they have, and only one per provider.
 */

const SEALED = /^v1\./;
const seal = (value: unknown) =>
  typeof value === 'string' && value && !SEALED.test(value) ? encrypt(value) : value;

type AccountData = Record<string, unknown> & { providerId?: string; userId?: string };

function sealed<T extends AccountData>(data: T): T {
  return {
    ...data,
    ...('accessToken' in data ? { accessToken: seal(data.accessToken) } : {}),
    ...('refreshToken' in data ? { refreshToken: seal(data.refreshToken) } : {}),
  };
}

/** The addresses of the people this request created: a sign-up, not an existing person. */
const createdHere = defineRequestState(() => new Set<string>());

const refuse = (code: string, message: string) => new APIError('FORBIDDEN', { code, message });

/** `databaseHooks.user.create.before`: note who this request creates. */
export async function noteNewUser(user: { email?: unknown }): Promise<void> {
  if (typeof user.email !== 'string') return;
  try {
    (await createdHere.get()).add(user.email.toLowerCase());
  } catch {
    // Made outside a sign-in request (a seed, a server call): nothing to link it to.
  }
}

export function outsideAccountHooks(app: App) {
  const outside = () => new Set(declaredOutside(app).map((p) => p.id));
  const social = (id: string) =>
    (SIGN_IN_PROVIDERS as readonly string[]).includes(id) || outside().has(id);
  return {
    create: {
      async before(data: AccountData) {
        const { providerId, userId } = data;
        if (providerId && userId && social(providerId)) {
          if (await activeOperator(app, userId))
            throw refuse(
              'USE_PASSWORD',
              'Staff sign in with their password and authenticator app.',
            );
        }
        if (providerId && userId && outside().has(providerId)) {
          const em = app.orm.em.fork();
          if (await em.count(AuthAccount, { userId, providerId }))
            throw refuse('ALREADY_LINKED', 'Another account of this provider is linked already.');
          const state = await getOAuthState();
          const user = await em.findOne(User, { id: userId }, { fields: ['email'] });
          const isNew =
            user &&
            (await createdHere.get().catch(() => new Set<string>())).has(user.email.toLowerCase());
          if (!state?.link && !isNew)
            throw refuse(
              'ACCOUNT_NOT_LINKED',
              'Sign in, then link this account from your settings.',
            );
        }
        return { data: sealed(data) };
      },
    },
    update: { before: async (data: AccountData) => ({ data: sealed(data) }) },
  };
}
