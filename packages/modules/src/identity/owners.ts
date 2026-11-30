import { PASSWORD_MIN_LENGTH } from '@buffcore/contracts/identity';
import { uuidv7 } from '@buffcore/db';
import type { Ctx } from '@buffcore/server';
import { hashPassword } from 'better-auth/crypto';
import { z } from 'zod';
import { AuthAccount, Operator, User } from './entities.ts';

/** The sign-in library's longest password (its default `maxPasswordLength`). */
const PASSWORD_MAX_LENGTH = 128;

export interface NewOwner {
  email: string;
  /** Their name in the console; the address's first part when not given. */
  name?: string | undefined;
  /** Add one although an Owner exists (otherwise refused). */
  another?: boolean | undefined;
}

/**
 * An Owner made from the command line (`ape owner add`): how a production server gets its first
 * one, since `ape seed` is development only and an emailed code needs the email service, which
 * only an Owner can set up. Refused, before the password is asked for, when an Owner exists
 * (unless `another`) or the address already signs in. The password is never an argument: the
 * command asks for it, and it is stored hashed. The address counts as checked (whoever runs this
 * on the server vouches for it). The console then asks the Owner to set up two-step sign-in with
 * an authenticator app before anything else. Audited as the command line.
 */
export async function addOwner(
  ctx: Ctx,
  input: NewOwner,
  askPassword: () => Promise<string>,
): Promise<{ userId: string; email: string }> {
  const email = input.email.trim().toLowerCase();
  await refusals(ctx, email, input);
  const password = await askPassword();
  if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
    throw new Error(
      `The password must be ${PASSWORD_MIN_LENGTH} to ${PASSWORD_MAX_LENGTH} characters long.`,
    );
  }
  const name = input.name?.trim() || (email.split('@')[0] as string);
  const userId = await create(ctx, { email, name }, password);
  await ctx.app.hooks.call('server.audit', ctx, {
    action: 'ape owner add',
    objectType: 'operator',
    objectId: userId,
    result: 'ok',
    via: 'cli',
    ...(input.another ? { detail: { another: true } } : {}),
  });
  return { userId, email };
}

/** Why no Owner is made for this address, said before anything is asked or written. */
async function refusals(ctx: Ctx, email: string, input: NewOwner): Promise<void> {
  if (!z.email().safeParse(email).success) {
    throw new Error(`${input.email} is not an email address.`);
  }
  const owners = await ctx.em.count(Operator, {
    status: 'active',
    roles: { $contains: ['owner'] },
  });
  if (owners > 0 && !input.another) {
    throw new Error(
      'An Owner already exists. To add another, run this again with --another (or have an Owner add them in Admin › Operators).',
    );
  }
  if (await ctx.em.count(User, { email })) {
    throw new Error(
      `${email} already signs in here: an Owner makes them one in Admin › Operators.`,
    );
  }
}

/** The person, their password (hashed) and their Owner role, written together. */
async function create(
  ctx: Ctx,
  person: { email: string; name: string },
  password: string,
): Promise<string> {
  const { em } = ctx;
  const now = new Date();
  const userId = uuidv7();
  em.create(User, {
    id: userId,
    ...person,
    emailVerified: true,
    locale: ctx.app.product.locales[0] ?? 'en',
    createdAt: now,
    updatedAt: now,
  });
  em.create(AuthAccount, {
    id: uuidv7(),
    accountId: userId,
    providerId: 'credential',
    userId,
    password: await hashPassword(password),
    createdAt: now,
    updatedAt: now,
  });
  em.create(Operator, { userId, roles: ['owner'], status: 'active' });
  await em.flush();
  return userId;
}
