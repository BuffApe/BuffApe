// The API runs through tsx, which applies a tsconfig only to the product's own files, so
// this file names its JSX runtime itself.
/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { formatDate } from '@buffcore/i18n';
import { Text } from '@react-email/components';
import { defineEmail, textStyle } from '../email.tsx';

/**
 * The receipt for a consent, sent to the member who gave it in the language they read the text
 * in (render it with that locale): what they agreed to, for whom, when (in the account's time
 * zone), and which version of the text.
 */
export const consentReceipt = defineEmail<{
  /** The legal text's title, in the language read. */
  title: string;
  /** The profile it is about, or null when it is about the whole account. */
  profileName: string | null;
  givenAt: Date;
  timeZone: string;
  versionNo: number;
}>({
  key: 'emails.consentReceipt',
  subject: (_props, { t, productName }) =>
    t('emails.consentReceipt.subject', { product: productName }),
  preview: ({ title }, { t }) => t('emails.consentReceipt.preview', { title }),
  Body: ({ title, profileName, givenAt, timeZone, versionNo, ctx }) => {
    const { t, locale, productName } = ctx;
    const when = formatDate(locale, givenAt, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZone,
      timeZoneName: 'short',
    });
    const language = new Intl.DisplayNames([locale], { type: 'language' }).of(locale) ?? locale;
    return (
      <>
        <Text style={textStyle}>{t('emails.consentReceipt.intro')}</Text>
        <Text style={{ ...textStyle, fontWeight: 600 }}>{title}</Text>
        {profileName ? (
          <Text style={textStyle}>{t('emails.consentReceipt.for', { name: profileName })}</Text>
        ) : null}
        <Text style={textStyle}>{t('emails.consentReceipt.when', { when })}</Text>
        <Text style={textStyle}>
          {t('emails.consentReceipt.version', { version: versionNo, language })}
        </Text>
        <Text style={textStyle}>
          {t('emails.consentReceipt.withdraw', { product: productName })}
        </Text>
        <Text style={textStyle}>{t('emails.consentReceipt.keep')}</Text>
      </>
    );
  },
});
