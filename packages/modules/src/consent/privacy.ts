import type { Contribution } from '@buffcore/server';
import { onDeleteAccount, onExportAccount } from '../privacy/index.ts';
import { onDeleteProfile } from '../profiles/index.ts';
import { Consent } from './entities.ts';
import { toConsent } from './records.ts';

/**
 * Consent's part of privacy: an account's export holds its records; deleting a profile or an
 * account deletes the records about it, inside the deletion's transaction (`ctx.em`).
 */
export const privacyHooks: Contribution[] = [
  onExportAccount.add(async (ctx, { accountId }) => {
    const rows = await ctx.em.find(Consent, { accountId }, { orderBy: { id: 'asc' } });
    return { json: { 'consent/consents.json': rows.map(toConsent) } };
  }),
  onDeleteProfile.add(async (ctx, { profileId }) => {
    await ctx.em.nativeDelete(Consent, { profileId });
    return {};
  }),
  onDeleteAccount.add(async (ctx, { accountId }) => {
    await ctx.em.nativeDelete(Consent, { accountId });
    return {};
  }),
];
