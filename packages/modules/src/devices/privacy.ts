import type { Contribution } from '@buffcore/server';
import { onDeleteAccount, onExportAccount, privacySubjects } from '../privacy/index.ts';
import { onDeleteProfile } from '../profiles/index.ts';
import { DEVICE } from './claims.ts';
import { forgetGrants, listDevices } from './grants.ts';
import { accountDeviceIds } from './lookups.ts';

/**
 * The devices module's part of privacy requests (PRIVACY_SECURITY.md). A device is a subject of
 * privacy (`privacySubjects`): an account's deletion reads its devices first, so the others
 * forget their IDs. Devices hold no content: an export lists them; deleting a profile takes it off
 * every device; deleting an account removes its devices and its PIN. Each change also clears the
 * grants' cache entries.
 */
export const devicesPrivacy: Contribution[] = [
  privacySubjects.add({
    [DEVICE]: { ofAccount: (ctx, accountId) => accountDeviceIds(ctx.em, accountId) },
  }),
  onExportAccount.add(async (ctx, { accountId }) => {
    const { items } = await listDevices(ctx, accountId);
    return items.length ? { json: { 'devices/devices.json': items } } : {};
  }),
  onDeleteProfile.add(async (ctx, { profileId, accountId }) => {
    if (!accountId) return {};
    const rows = await ctx.em.execute<{ secret_hash: string }[]>(
      `update devices set profile_ids = array_remove(profile_ids, ?)
       where account_id = ? and ? = any(profile_ids) returning secret_hash`,
      [profileId, accountId, profileId],
    );
    await forgetGrants(
      ctx.app,
      rows.map((r) => r.secret_hash),
    );
    return {};
  }),
  onDeleteAccount.add(async (ctx, { accountId }) => {
    const rows = await ctx.em.execute<{ secret_hash: string }[]>(
      'delete from devices where account_id = ? returning secret_hash',
      [accountId],
    );
    await ctx.em.execute('delete from profile_gates where account_id = ?', [accountId]);
    await forgetGrants(
      ctx.app,
      rows.map((r) => r.secret_hash),
    );
    return {};
  }),
];
