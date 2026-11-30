// What the privacy tests call: every package's answer to privacy's hook points, with what the
// privacy module passes them (its export and deletion read the people first, as here).
import type { App, Ctx, PrivacyDeletion, PrivacyExport, RetentionDays } from '@buffcore/server';
import { deletionPeople, exportPeople } from '../../privacy/people.ts';
import {
  onDeleteAccount,
  onDeleteSubject,
  onExportAccount,
  onRetention,
} from '../../privacy/points.ts';

/** Every package's part of an account's export, as the export job asks for them. */
export async function exportParts(app: App, accountId: string): Promise<PrivacyExport[]> {
  const ctx = app.ctx();
  return onExportAccount.call(app, ctx, await exportPeople(ctx, accountId));
}

/** The export's JSON files, merged across packages. */
export async function exportFiles(app: App, accountId: string): Promise<Record<string, unknown>> {
  return Object.assign({}, ...(await exportParts(app, accountId)).map((p) => p.json ?? {}));
}

/** One profile's deletion, through privacy's `onDeleteSubject` (profiles tells its own hook point). */
export const deleteProfile = (
  ctx: Ctx,
  s: { profileId: string; accountId: string; anonymousId: string },
): Promise<PrivacyDeletion[]> =>
  onDeleteSubject.call(ctx.app, ctx, {
    type: 'profile',
    id: s.profileId,
    accountId: s.accountId,
    anonymousId: s.anonymousId,
  });

/**
 * An account's deletion with the people given, or (`read`) those the privacy module would read.
 * Profiles and devices are its subjects of those types.
 */
export async function deleteAccount(
  ctx: Ctx,
  s: {
    accountId: string;
    anonymousId: string;
    userIds?: readonly string[];
    profileIds?: readonly string[];
    deviceIds?: readonly string[];
  },
  read = false,
): Promise<PrivacyDeletion[]> {
  const { accountId, userIds = [], profileIds = [], deviceIds = [] } = s;
  const people = read
    ? await deletionPeople(ctx, accountId)
    : { accountId, userIds, subjects: { profile: profileIds, device: deviceIds } };
  return onDeleteAccount.call(ctx.app, ctx, { ...people, anonymousId: s.anonymousId });
}

/** Every package's retention, in one go (the daily job runs each on its own). */
export const retain = async (app: App, days: RetentionDays): Promise<void> => {
  await onRetention.call(app, app.ctx(), days);
};
