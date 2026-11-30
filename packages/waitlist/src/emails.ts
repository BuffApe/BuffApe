import { defineEmail, paragraphs } from '@buffcore/emails';

/** "You're on the list": the link to their status (their place and referral link). */
export const waitlistJoined = defineEmail<{ link: string }>({
  key: 'waitlist.emails.joined',
  subject: (_props, { t, productName }) =>
    t('waitlist.emails.joined.subject', { product: productName }),
  Body: ({ link, ctx: { t, productName } }) =>
    paragraphs(
      t('waitlist.emails.joined.intro', { product: productName }),
      t('waitlist.emails.joined.open', { link }),
      t('waitlist.emails.joined.notYou'),
    ),
});

/** The invitation: their turn has come. */
export const waitlistInvited = defineEmail<{ link: string }>({
  key: 'waitlist.emails.invited',
  subject: (_props, { t, productName }) =>
    t('waitlist.emails.invited.subject', { product: productName }),
  Body: ({ link, ctx: { t, productName } }) =>
    paragraphs(
      t('waitlist.emails.invited.intro', { product: productName }),
      t('waitlist.emails.invited.open', { link }),
    ),
});
