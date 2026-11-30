import type { LegalContent } from '@buffcore/contracts/consent';
import { consentReceipt, renderEmail } from '@buffcore/emails';
import { type JobDef, sendMail } from '@buffcore/server';
import { findVersion } from '../content/index.ts';
import { findAccount, findPeople } from '../identity/index.ts';
import { findProfiles } from '../profiles/index.ts';
import { must } from '../shared/must.ts';
import { Consent } from './entities.ts';
import { RECEIPT_JOB } from './give.ts';

/**
 * The receipt, emailed on the worker to the member who gave the consent, in the language they
 * read the text in, with the text's title from the exact version read. A record or person gone
 * by then gets no email.
 */
export const receiptJob: JobDef = {
  name: RECEIPT_JOB,
  async run(payload, ctx) {
    const { consentId } = payload as { consentId: string };
    const record = await ctx.em.findOne(Consent, { id: consentId });
    const [member] = record ? await findPeople(ctx.em, [record.givenBy]) : [];
    if (!record || !member) return;
    const version = await must(findVersion(ctx.em, { id: record.textVersionId }), 'The text');
    const account = await findAccount(ctx.em, record.accountId);
    const [profile] = record.profileId ? await findProfiles(ctx.em, [record.profileId]) : [];
    const locale = record.textLocale;
    const props = {
      title: (version.content as LegalContent).title,
      profileName: profile?.displayName ?? null,
      givenAt: record.givenAt,
      timeZone: account?.timeZone ?? 'UTC',
      versionNo: record.textVersionNo,
    };
    const { app } = ctx;
    const email = await renderEmail(consentReceipt, props, {
      t: app.i18n.forLocale(locale),
      locale,
      productName: app.product.name,
    });
    await sendMail(app, { to: member.email, ...email, template: consentReceipt.key });
  },
};
