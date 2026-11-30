import type { Contribution, Ctx, PrivacyDeletion } from '@buffcore/server';
import {
  onDeleteAccount,
  onDeleteSubject,
  onExportAccount,
  privacySubjects,
  type SubjectDeletion,
} from '../privacy/index.ts';
import { Profile } from './entities.ts';
import { setProfileDeleted } from './lookups.ts';
import { onDeleteProfile } from './points.ts';
import { toProfile } from './service.ts';

/**
 * The profiles feature's part of privacy requests (PRIVACY_SECURITY.md). A profile is a subject of
 * privacy (`privacySubjects`): an account's export and deletion read its profiles first, and a
 * member may delete one alone. An export lists the account's profiles; deleting a profile tells
 * the packages that answer `onDeleteProfile`, then deletes its row (the name is a `contact` mark,
 * the settings the product's data about the person); deleting an account deletes its profiles.
 * Nothing expires on its own.
 */

export const PROFILE = 'profile';

/** The account's profiles, those being deleted too. */
export async function accountProfileIds(ctx: Ctx, accountId: string): Promise<string[]> {
  const rows = await ctx.em.find(Profile, { accountId }, { fields: ['id'] });
  return rows.map((p) => p.id);
}

async function exportProfiles(ctx: Ctx, { accountId }: { accountId: string }) {
  const rows = await ctx.em.find(Profile, { accountId }, { orderBy: { createdAt: 'asc' } });
  return rows.length ? { json: { 'profiles/profiles.json': rows.map(toProfile) } } : {};
}

/** A profile deleted alone: every answer to `onDeleteProfile`, then its row. */
async function deleteProfile(ctx: Ctx, subject: SubjectDeletion): Promise<PrivacyDeletion> {
  if (subject.type !== PROFILE) return {};
  const { id: profileId, accountId, anonymousId } = subject;
  const answers = await onDeleteProfile.call(ctx.app, ctx, { profileId, accountId, anonymousId });
  await ctx.em.nativeDelete(Profile, { id: profileId });
  return { storageKeys: answers.flatMap((a) => a?.storageKeys ?? []) };
}

export const profilesPrivacy: Contribution[] = [
  privacySubjects.add({
    [PROFILE]: {
      ofAccount: accountProfileIds,
      async name(ctx, id) {
        const profile = await ctx.em.findOne(Profile, { id }, { fields: ['displayName'] });
        return profile?.displayName ?? null;
      },
      alone: {
        async find(ctx, id) {
          const found = await ctx.em.findOne(Profile, { id, isTest: false });
          return found ? { accountId: found.accountId ?? null, name: found.displayName } : null;
        },
        setDeleted: setProfileDeleted,
      },
    },
  }),
  onExportAccount.add(exportProfiles),
  onDeleteSubject.add(deleteProfile),
  onDeleteAccount.add(async (ctx, { accountId }) => {
    await ctx.em.nativeDelete(Profile, { accountId });
    return {};
  }),
];
