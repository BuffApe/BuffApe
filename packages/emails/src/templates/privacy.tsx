// The API runs through tsx, which applies a tsconfig only to the product's own files, so
// this file names its JSX runtime itself.
/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { formatDate } from '@buffcore/i18n';
import { Text } from '@react-email/components';
import { defineEmail, textStyle } from '../email.tsx';

/**
 * Privacy emails, each sent to every member of the account in their own language. They name a
 * profile only when the request is about one, and link to the app's privacy screen, where a
 * member acts signed in; no link carries a secret.
 */

/** An export of the account is ready to download, for so many days. */
export const privacyExportReady = defineEmail<{ link: string; days: number }>({
  key: 'emails.privacyExportReady',
  subject: (_props, { t, productName }) =>
    t('emails.privacyExportReady.subject', { product: productName }),
  preview: (_props, { t }) => t('emails.privacyExportReady.intro'),
  Body: ({ link, days, ctx: { t } }) => (
    <>
      <Text style={textStyle}>{t('emails.privacyExportReady.intro')}</Text>
      <Text style={textStyle}>{t('emails.privacyExportReady.download', { link })}</Text>
      <Text style={textStyle}>{t('emails.privacyExportReady.days', { days })}</Text>
      <Text style={textStyle}>{t('emails.privacyExportReady.members')}</Text>
    </>
  ),
});

/** A deletion was asked: when it will run (in the account's time zone), and how to cancel it. */
export const privacyDeletionAsked = defineEmail<{
  /** The profile to delete, or null for the whole account. */
  profileName: string | null;
  holdUntil: Date;
  timeZone: string;
  link: string;
}>({
  key: 'emails.privacyDeletionAsked',
  subject: ({ profileName }, { t, productName }) =>
    profileName
      ? t('emails.privacyDeletionAsked.subjectProfile', { name: profileName, product: productName })
      : t('emails.privacyDeletionAsked.subjectAccount', { product: productName }),
  Body: ({ profileName, holdUntil, timeZone, link, ctx: { t, locale } }) => {
    const when = formatDate(locale, holdUntil, {
      dateStyle: 'long',
      timeStyle: 'short',
      timeZone,
    });
    return (
      <>
        <Text style={textStyle}>
          {profileName
            ? t('emails.privacyDeletionAsked.introProfile', { name: profileName })
            : t('emails.privacyDeletionAsked.introAccount')}
        </Text>
        <Text style={textStyle}>{t('emails.privacyDeletionAsked.when', { when })}</Text>
        <Text style={textStyle}>{t('emails.privacyDeletionAsked.cancel', { link })}</Text>
      </>
    );
  },
});

/** A deletion has run. Sent to the addresses read before deleting. */
export const privacyDeletionDone = defineEmail<{ profileName: string | null }>({
  key: 'emails.privacyDeletionDone',
  subject: ({ profileName }, { t, productName }) =>
    profileName
      ? t('emails.privacyDeletionDone.subjectProfile', { name: profileName, product: productName })
      : t('emails.privacyDeletionDone.subjectAccount', { product: productName }),
  Body: ({ profileName, ctx: { t } }) => (
    <>
      <Text style={textStyle}>
        {profileName
          ? t('emails.privacyDeletionDone.introProfile', { name: profileName })
          : t('emails.privacyDeletionDone.introAccount')}
      </Text>
      <Text style={textStyle}>{t('emails.privacyDeletionDone.totals')}</Text>
    </>
  ),
});
