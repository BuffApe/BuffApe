import type { Consent as ConsentView } from '@buffcore/contracts/consent';
import type { EntityManager } from '@buffcore/db';
import { type App, type Ctx, enqueue, notFound } from '@buffcore/server';
import { accountMembers } from '../identity/index.ts';
import { findProfiles } from '../profiles/index.ts';
import { seedCtx } from '../shared/seeding.ts';
import { type ConsentKind, consentConfig, SEED_METHOD, TEST_METHOD } from './config.ts';
import { Consent } from './entities.ts';
import * as refuse from './errors.ts';
import { liveVersion } from './legal.ts';
import { requireMemberOf, toConsent } from './records.ts';

export interface GiveInput {
  kind: string;
  profileId?: string | undefined;
  method: string;
  /** The text read: its language and version number. */
  text: { locale: string; versionNo: number };
  proof?: unknown;
}

/** The job that emails the receipt (`receipt.ts`). */
export const RECEIPT_JOB = 'consent.receipt';

/**
 * A member gives consent for their account or one of its profiles. Everything is checked before
 * the method runs (it may charge a card): the kind, who it is about, that the kind accepts the
 * method, that the text read is the live version in a language that has it, and that no record of
 * the kind is in force. Then the method verifies, the record is written, and the receipt is
 * queued, in the language read.
 */
export async function giveConsent(
  ctx: Ctx,
  accountId: string,
  input: GiveInput,
): Promise<ConsentView> {
  const memberId = requireMemberOf(ctx, accountId);
  const kind = kindOf(ctx, input.kind);
  const profileId = await about(ctx, accountId, kind, input.profileId);
  if (!kind.methods.includes(input.method)) throw refuse.methodRefused;
  const version = await liveText(ctx, kind, input.text.locale);
  if (version.versionNo !== input.text.versionNo) throw refuse.textChanged;
  if (await inForce(ctx, accountId, input.kind, profileId)) throw refuse.alreadyGiven;
  const reference = await verify(ctx, input.method, {
    accountId,
    profileId,
    kind: input.kind,
    proof: input.proof,
  });
  const record = await write(ctx, {
    ...{ accountId, profileId, kind: input.kind, method: input.method, reference },
    ...{ version, locale: input.text.locale, givenBy: memberId },
  });
  await enqueue(ctx, RECEIPT_JOB, { consentId: record.id });
  return toConsent(record);
}

/** A consent a product's seed records: a member of the account gave it, in a language. */
export interface SeedConsent {
  accountId: string;
  /** Required when the kind is about a profile; refused when it is about the account. */
  profileId?: string;
  kind: string;
  /** The member who gave it. */
  givenBy: string;
  /** The language of the text: the product's first by default. */
  locale?: string;
}

/**
 * For a product's seeds (development and staging): record a consent in force as a member's give
 * does (the kind, who it is about, the live text in a language that has it), with `seed` as its
 * method and reference, so it says it came from a seed, and no receipt. A record of the kind
 * already in force is left alone, so the seed can run again.
 */
export async function seedConsent(em: EntityManager, app: App, input: SeedConsent): Promise<void> {
  const ctx = seedCtx(em, app);
  const { accountId, givenBy } = input;
  const kind = kindOf(ctx, input.kind);
  const profileId = await about(ctx, accountId, kind, input.profileId);
  if (!(await accountMembers(em, accountId)).some((m) => m.userId === givenBy)) {
    throw new Error(`${givenBy} is not a member of the account ${accountId}`);
  }
  const locale = input.locale ?? app.product.locales[0] ?? 'en';
  const version = await liveText(ctx, kind, locale);
  if (await inForce(ctx, accountId, input.kind, profileId)) return;
  const seeded = { method: SEED_METHOD, reference: SEED_METHOD };
  await write(ctx, { accountId, profileId, kind: input.kind, ...seeded, version, locale, givenBy });
}

const kindOf = (ctx: Ctx, key: string): ConsentKind => {
  const { kinds } = consentConfig(ctx.app);
  const kind = Object.hasOwn(kinds, key) ? kinds[key] : undefined;
  if (!kind) throw refuse.kindUnknown;
  return kind;
};

/** The profile the record is about: one of the account's, when the kind is about a profile. */
async function about(
  ctx: Ctx,
  accountId: string,
  kind: ConsentKind,
  profileId: string | undefined,
): Promise<string | null> {
  if (kind.about === 'account') {
    if (profileId) throw refuse.profileUnexpected;
    return null;
  }
  if (!profileId) throw refuse.profileNeeded;
  const found = await findProfiles(ctx.em, [profileId], { accountId, live: true });
  if (!found.length) throw notFound();
  return profileId;
}

/** The live version of the kind's text in this language. */
async function liveText(ctx: Ctx, kind: ConsentKind, locale: string) {
  const version = await liveVersion(ctx, kind.text, locale);
  if (!version) throw refuse.textUnavailable;
  return version;
}

const inForce = async (ctx: Ctx, accountId: string, kind: string, profileId: string | null) =>
  (await ctx.em.count(Consent, { accountId, kind, profileId, withdrawnAt: null })) > 0;

interface NewRecord {
  accountId: string;
  profileId: string | null;
  kind: string;
  method: string;
  reference: string;
  version: { id: string; versionNo: number };
  locale: string;
  givenBy: string;
}

/** Write the record. Two gives at once: the unique index lets one through. */
async function write(ctx: Ctx, r: NewRecord) {
  const record = ctx.em.create(Consent, {
    ...{ accountId: r.accountId, profileId: r.profileId, kind: r.kind, method: r.method },
    ...{ reference: r.reference, textVersionId: r.version.id, textVersionNo: r.version.versionNo },
    ...{ textLocale: r.locale, givenBy: r.givenBy },
  });
  await ctx.em.flush().catch((error: unknown) => {
    throw (error as { code?: string }).code === '23505' ? refuse.alreadyGiven : error;
  });
  return record;
}

/**
 * Run the method and answer its evidence reference. BuffCore's `test` method passes in
 * development and tests only; in production it is refused like a method the kind doesn't accept.
 */
async function verify(
  ctx: Ctx,
  method: string,
  input: { accountId: string; profileId: string | null; kind: string; proof: unknown },
): Promise<string> {
  if (method === TEST_METHOD) {
    if (ctx.app.env.APE_ENV === 'development' || ctx.app.env.APE_ENV === 'test') return 'test';
    throw refuse.methodRefused;
  }
  const check = consentConfig(ctx.app).methods[method];
  if (!check) throw refuse.methodRefused;
  const result = await check(ctx, input);
  if (!result.ok) throw refuse.notVerified(result.reason);
  return result.reference;
}
