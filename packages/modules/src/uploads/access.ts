import { zId } from '@buffcore/contracts';
import type { UploadTarget } from '@buffcore/contracts/uploads';
import { type Actor, AppError, type Ctx, forbidden, has, notFound } from '@buffcore/server';
import { refuseUnconsented } from '../consent/index.ts';
import { findAccount } from '../identity/index.ts';
import { findProfiles } from '../profiles/index.ts';
import { type UploadKind, uploadsConfig } from './config.ts';
import { Upload, type UploadRow } from './entities.ts';

/**
 * Who may upload, and who may read an upload. An upload belongs to an account and may be about
 * one of its profiles. Its account's members read it; a device reads it only while acting as the
 * profile it is about. Nobody else does: not another account's member, another profile on the
 * same device, a device with no profile picked, an operator who isn't a member of the account
 * (there is no operator door), or a preview. A kind the product owns is uploaded and read only by
 * operators with Owner or one of its roles.
 */

/**
 * The account an upload goes to, and the profile it is about; for a kind the product owns, no
 * account, and the operator who uploads it.
 */
export interface UploadOwner {
  accountId: string | null;
  profileId: string | null;
  uploadedBy?: string;
}

/** An account's upload: its account, and the profile it is about. */
interface AccountOwner {
  accountId: string;
  profileId: string | null;
}

/** A signed-in person (a member, or an operator who is one), never a preview. */
const isPerson = (actor: Actor) =>
  (actor.kind === 'member' || actor.kind === 'operator') && !actor.preview;

/**
 * Where the caller's upload goes. A device acting as a profile uploads for that profile (the
 * device's grant and the profile were checked as the request came in); a member names one of
 * their accounts, not being deleted, and may name one of its live profiles. An upload about a
 * profile needs the profile's required consents, as a device does (consent's `refuseUnconsented`;
 * none while `consent` is off).
 */
export async function uploadOwner(ctx: Ctx, target: UploadTarget): Promise<AccountOwner> {
  const owner = await ownerOf(ctx, target);
  if (owner.profileId) {
    await refuseUnconsented(ctx, { profileId: owner.profileId, accountId: owner.accountId });
  }
  return owner;
}

async function ownerOf(ctx: Ctx, target: UploadTarget): Promise<AccountOwner> {
  const { actor } = ctx;
  if (!actor) throw new AppError('unauthenticated');
  if (actor.kind === 'profile' && actor.accountId && !actor.preview) {
    return { accountId: actor.accountId, profileId: actor.id };
  }
  const { accountId, profileId = null } = target;
  if (!isPerson(actor) || !accountId || !actor.accountIds?.includes(accountId)) throw forbidden();
  const account = await findAccount(ctx.em, accountId, { live: true });
  if (!account) throw notFound();
  if (profileId && !(await isLiveProfile(ctx, accountId, profileId))) throw notFound({ profileId });
  return { accountId, profileId };
}

/** Whether the profile is one of the account's, not being deleted (none while profiles is off). */
async function isLiveProfile(ctx: Ctx, accountId: string, profileId: string): Promise<boolean> {
  if (!has(ctx.app, 'profiles')) return false;
  return (await findProfiles(ctx.em, [profileId], { accountId, live: true })).length > 0;
}

/**
 * Whether the actor may upload and read files of a kind the product owns: a signed-in operator
 * (never a preview) with Owner or one of the kind's roles.
 */
export function mayUseProductKind(actor: Actor, kind: UploadKind | undefined): boolean {
  if (actor.kind !== 'operator' || actor.preview || !kind) return false;
  return Boolean(actor.roles?.some((role) => role === 'owner' || kind.roles?.includes(role)));
}

/** Who uploads a file of a kind the product owns: such an operator, for no account. */
export function productUploader(ctx: Ctx, kind: UploadKind): UploadOwner {
  if (!ctx.actor) throw new AppError('unauthenticated');
  if (!mayUseProductKind(ctx.actor, kind)) throw forbidden();
  return { accountId: null, profileId: null, uploadedBy: ctx.actor.id };
}

/** Whether the actor may read the upload: a member of its account, or the profile it is about. */
export function canRead(
  actor: Actor,
  upload: { accountId: string; profileId?: string | null },
): boolean {
  if (actor.preview) return false;
  if (actor.kind === 'profile') {
    return actor.id === upload.profileId && actor.accountId === upload.accountId;
  }
  return isPerson(actor) && Boolean(actor.accountIds?.includes(upload.accountId));
}

/**
 * An upload the caller may read, until its day: 404 for anyone else, so an ID tells a stranger
 * nothing. Past its day it is gone, even before the daily job removes it.
 */
export async function readableUpload(ctx: Ctx, uploadId: string): Promise<UploadRow> {
  if (!ctx.actor) throw new AppError('unauthenticated');
  const row = zId.safeParse(uploadId).success
    ? await ctx.em.findOne(Upload, { id: uploadId, deleteAfter: { $gt: new Date() } })
    : null;
  if (!row) throw notFound();
  const may = row.accountId
    ? canRead(ctx.actor, { accountId: row.accountId, profileId: row.profileId ?? null })
    : mayUseProductKind(ctx.actor, uploadsConfig(ctx.app).kinds[row.kind]);
  if (!may) throw notFound();
  return row;
}
