import type { ProfileRow, Profile as ProfileView } from '@buffcore/contracts/profiles';
import type { InferEntity } from '@buffcore/db';
import { validationErrors } from '@buffcore/i18n';
import { AppError, type Ctx, forbidden, notFound, pageOf, type Subject } from '@buffcore/server';
import { findAccount, type PreviewShown } from '../identity/index.ts';
import { newDisplayId } from '../shared/display-id.ts';
import { must } from '../shared/must.ts';
import { profilesConfig } from './config.ts';
import { Profile } from './entities.ts';
import { onProfileCreated } from './points.ts';

type Settings = Record<string, unknown>;

/** A profile as the API shows it. */
export const toProfile = (p: InferEntity<typeof Profile>): ProfileView => ({
  id: p.id,
  displayId: p.displayId,
  accountId: p.accountId ?? null,
  displayName: p.displayName,
  locale: p.locale,
  settings: p.settings,
  isTest: p.isTest,
  createdAt: p.createdAt.toISOString(),
});

/** A profile as an admin list row: no settings. */
export function toRow(p: InferEntity<typeof Profile>): ProfileRow {
  const { settings: _settings, ...row } = toProfile(p);
  return row;
}

/** The product's schema decides what settings are valid; a refusal is the usual validation error. */
function checkSettings(ctx: Ctx, settings: Settings): Settings {
  const result = profilesConfig(ctx.app).settings.safeParse(settings, {
    error: validationErrors(ctx.locale),
  });
  if (result.success) return result.data;
  throw new AppError('validation_failed', {
    issues: result.error.issues.map((issue) => ({
      path: ['body', 'settings', ...issue.path.map(String)].join('/'),
      message: issue.message,
    })),
  });
}

/** The member's own accounts only. */
export function requireMemberOf(ctx: Ctx, accountId: string): void {
  if (!ctx.actor?.accountIds?.includes(accountId)) throw forbidden();
}

export async function listForAccount(ctx: Ctx, accountId: string, cursor?: string, limit = 25) {
  requireMemberOf(ctx, accountId);
  const rows = await ctx.em.find(
    Profile,
    { accountId, isTest: false, deletedAt: null, ...(cursor ? { id: { $gt: cursor } } : {}) },
    { orderBy: { id: 'asc' }, limit: limit + 1 },
  );
  return pageOf(rows.map(toProfile), limit);
}

/**
 * Create a profile and tell the product's modules (`onProfileCreated`) in the same transaction,
 * so a failing answer leaves no half-made profile.
 */
export async function createProfile(
  ctx: Ctx,
  input: {
    accountId: string | null;
    displayName: string;
    locale: string;
    settings?: Settings | undefined;
    isTest?: boolean;
  },
): Promise<ProfileView> {
  const settings = checkSettings(ctx, input.settings ?? {});
  // Display IDs are the product's prefix and six characters, e.g. L-7KQ2MD.
  const displayId = await newDisplayId(ctx.em, Profile, profilesConfig(ctx.app).displayPrefix);
  return ctx.em.transactional(async (tx) => {
    const profile = tx.create(Profile, {
      displayId,
      accountId: input.accountId,
      displayName: input.displayName,
      locale: input.locale,
      settings,
      isTest: input.isTest ?? false,
    });
    await tx.flush();
    await onProfileCreated.call(
      ctx.app,
      { ...ctx, em: tx },
      { id: profile.id, accountId: profile.accountId ?? null, isTest: profile.isTest },
    );
    return toProfile(profile);
  });
}

/** A member adds a profile to one of their accounts; it starts in the account's language. */
export async function createForAccount(
  ctx: Ctx,
  accountId: string,
  input: { displayName: string; locale?: string | undefined; settings?: Settings | undefined },
): Promise<ProfileView> {
  requireMemberOf(ctx, accountId);
  const account = await must(findAccount(ctx.em, accountId), 'The account');
  return createProfile(ctx, {
    ...input,
    accountId,
    locale: input.locale ?? account.defaultLocale ?? ctx.locale,
  });
}

/** An operator makes a profile with no account, for synthetic data only. */
export const createTest = (
  ctx: Ctx,
  input: { displayName: string; locale?: string | undefined; settings?: Settings | undefined },
) =>
  createProfile(ctx, {
    ...input,
    accountId: null,
    locale: input.locale ?? ctx.locale,
    isTest: true,
  });

/**
 * Profiles' answer to identity's `previewSubject`: a test profile that exists, else null (a
 * preview may show only one, synthetic data only).
 */
export async function previewProfile(ctx: Ctx, subject: Subject): Promise<PreviewShown | null> {
  if (subject.type !== 'profile') return null;
  const where = { id: subject.id, isTest: true, accountId: null, deletedAt: null };
  const p = await ctx.em.findOne(Profile, where);
  return p && { id: p.id, displayName: p.displayName, locale: p.locale, settings: p.settings };
}

/** A member changes a profile in one of their accounts. Settings given are merged into the current ones. */
export async function updateProfile(
  ctx: Ctx,
  profileId: string,
  changes: {
    displayName?: string | undefined;
    locale?: string | undefined;
    settings?: Settings | undefined;
  },
): Promise<ProfileView> {
  const profile = await ctx.em.findOne(Profile, { id: profileId, isTest: false, deletedAt: null });
  if (!profile?.accountId || !ctx.actor?.accountIds?.includes(profile.accountId)) throw notFound();
  if (changes.displayName !== undefined) profile.displayName = changes.displayName;
  if (changes.locale !== undefined) profile.locale = changes.locale;
  if (changes.settings !== undefined)
    profile.settings = checkSettings(ctx, { ...profile.settings, ...changes.settings });
  await ctx.em.flush();
  return toProfile(profile);
}
