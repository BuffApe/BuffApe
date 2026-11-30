import { signUp as signUpRoute } from '@buffcore/contracts/identity';
import type { EntityManager } from '@buffcore/db';
import { type App, AppError, notFound } from '@buffcore/server';
import { hashPassword } from 'better-auth/crypto';
import { isDisplayCode } from '../shared/display-id.ts';
import { seedCtx } from '../shared/seeding.ts';
import { Account, AccountMember, AuthAccount, InviteCode, Operator, User } from './entities.ts';
import { hashInviteCode } from './invites.ts';
import { addAccountMember, lockAccount } from './membership-checks.ts';
import { createAccount } from './new-account.ts';
import { identityOptions } from './options.ts';

/** Synthetic people with fixed IDs. Development passwords are public on purpose. */
export const MINIMAL = {
  owner: {
    id: '01928c6e-0000-7000-8000-000000000001',
    credentialId: '01928c6e-0000-7000-8000-000000000101',
    name: 'Olivia Owner',
    email: 'owner@example.test',
    password: 'owner-dev-password',
  },
  member: {
    id: '01928c6e-0000-7000-8000-000000000002',
    credentialId: '01928c6e-0000-7000-8000-000000000102',
    name: 'Mia Member',
    email: 'member@example.test',
    password: 'member-dev-password',
  },
  account: { id: '01928c6e-0000-7000-8000-000000000010', displayCode: 'MINI01' },
  inviteCode: 'DEV1-INVT',
};

export interface SeedPerson {
  id: string;
  name: string;
  email: string;
  locale: string;
  password?: string;
}

export interface SeedAccount {
  id: string;
  displayCode: string;
  ownerId: string;
}

export interface SeedMember {
  accountId: string;
  userId: string;
  role: string;
}

function personFields({ id, name, email, locale }: SeedPerson, now: Date) {
  return {
    id,
    name,
    email: email.toLowerCase(),
    emailVerified: true,
    locale,
    createdAt: now,
    updatedAt: now,
  };
}

async function addPasswordCredential(
  em: EntityManager,
  userId: string,
  password: string,
  now: Date,
  id?: string,
) {
  em.create(AuthAccount, {
    ...(id === undefined ? {} : { id }),
    accountId: userId,
    providerId: 'credential',
    userId,
    password: await hashPassword(password),
    createdAt: now,
    updatedAt: now,
  });
}

/** A verified person, with a password credential only when the seed supplies a password. */
export async function seedPerson(em: EntityManager, app: App, input: SeedPerson): Promise<void> {
  const ctx = seedCtx(em, app);
  await ctx.em.transactional(async (tx) => {
    const { id, email, password } = input;
    if (await tx.count(User, { id })) return;
    const schema = signUpRoute.body.shape;
    if (
      !schema.email.safeParse(email).success ||
      !schema.password.optional().safeParse(password).success
    ) {
      throw new AppError('validation_failed');
    }
    const now = new Date();
    // Concurrent copies can collide on both ID and email. Only an existing ID is a valid retry.
    const inserted = await tx
      .createQueryBuilder(User)
      .insert({ ...personFields(input, now), signInMethod: 'seed' })
      .onConflict()
      .ignore()
      .returning('id')
      .execute('get');
    if (!inserted) {
      if (!(await tx.count(User, { id }))) throw new AppError('conflict');
      return;
    }
    if (password !== undefined) await addPasswordCredential(tx, id, password, now);
  });
}

/** The same account and primary Owner membership as sign-up, with IDs chosen by the seed. */
export async function seedAccount(em: EntityManager, app: App, input: SeedAccount): Promise<void> {
  const ctx = seedCtx(em, app);
  await ctx.em.transactional(async (tx) => {
    // Serialize seeds for the same owner until their primary membership commits.
    const [owner] = await tx.execute<{ id: string; locale: string | null }[]>(
      'select id, locale from users where id = ? for update',
      [input.ownerId],
    );
    if (await tx.count(Account, { id: input.id })) return;
    if (!owner) throw notFound();
    if (await tx.count(AccountMember, { userId: owner.id, isPrimary: true })) {
      throw new AppError('conflict');
    }
    if (!isDisplayCode(input.displayCode)) throw new AppError('validation_failed');
    await createAccount(tx, app, owner, input);
  });
}

/** The same non-primary membership as an accepted invitation for a product role. */
export async function seedMember(em: EntityManager, app: App, input: SeedMember): Promise<void> {
  const ctx = seedCtx(em, app);
  const { accountId, userId, role } = input;
  if (!role || !Object.hasOwn(identityOptions(app).accountRoles, role)) {
    throw new AppError('validation_failed');
  }
  await ctx.em.transactional(async (tx) => {
    await lockAccount({ ...ctx, em: tx }, accountId);
    if (await tx.findOne(AccountMember, { accountId, userId })) return;
    if (!(await tx.findOne(User, { id: userId }))) throw notFound();
    addAccountMember(tx, { accountId, userId, role });
  });
}

/**
 * `minimal`: one Owner operator (who sets up two-step sign-in on first visit to the admin
 * console), one account with one adult member, and an invite code for trying sign-up. Once the
 * Owner exists it does nothing, so `ape seed` can run again to add other modules' seeds.
 */
export async function minimal(em: EntityManager, app: App): Promise<void> {
  if (await em.findOne(User, { id: MINIMAL.owner.id })) return;
  const { accountKind, displayPrefix } = identityOptions(app);
  for (const person of [MINIMAL.owner, MINIMAL.member]) {
    const now = new Date();
    em.create(User, personFields({ ...person, locale: 'en' }, now));
    await addPasswordCredential(em, person.id, person.password, now, person.credentialId);
  }
  em.create(Operator, { userId: MINIMAL.owner.id, roles: ['owner'], status: 'active' });
  em.create(Account, {
    id: MINIMAL.account.id,
    displayId: `${displayPrefix}-${MINIMAL.account.displayCode}`,
    kind: accountKind,
    defaultLocale: 'en',
  });
  em.create(AccountMember, {
    accountId: MINIMAL.account.id,
    userId: MINIMAL.member.id,
    role: 'owner',
    isPrimary: true,
  });
  em.create(InviteCode, {
    codeHash: hashInviteCode(MINIMAL.inviteCode),
    createdBy: MINIMAL.owner.id,
    usesLeft: 100,
    expiresAt: new Date(Date.now() + 365 * 86_400_000),
  });
}
