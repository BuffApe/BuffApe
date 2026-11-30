// The API runs through tsx, which applies a tsconfig only to the product's own files, so
// this file names its JSX runtime itself.
/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { formatDate } from '@buffcore/i18n';
import { Text } from '@react-email/components';
import { defineEmail, textStyle } from '../email.tsx';

/**
 * Tells a member that their account's profile gate PIN changed, and when (in the account's time
 * zone), so a change they didn't make is noticed. Props travel as JSON, so the time is a string.
 */
export const pinChanged = defineEmail<{ changedAt: string; timeZone: string }>({
  key: 'emails.pinChanged',
  subject: (_props, { t, productName }) => t('emails.pinChanged.subject', { product: productName }),
  Body: ({ changedAt, timeZone, ctx }) => {
    const { t, locale, productName } = ctx;
    const when = formatDate(locale, new Date(changedAt), {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZone,
      timeZoneName: 'short',
    });
    return (
      <>
        <Text style={textStyle}>{t('emails.pinChanged.intro', { when })}</Text>
        <Text style={textStyle}>{t('emails.pinChanged.notYou', { product: productName })}</Text>
      </>
    );
  },
});
