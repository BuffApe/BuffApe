// The API runs through tsx, which applies a tsconfig only to the product's own files, so
// this file names its JSX runtime itself.
/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { formatDate } from '@buffcore/i18n';
import { Text } from '@react-email/components';
import { codeStyle, defineEmail, textStyle } from '../email.tsx';

/** A one-time code for checking an email address or signing in. */
export const signInCode = defineEmail<{ code: string; minutes: number }>({
  key: 'emails.signInCode',
  subject: ({ code }, { t, productName }) =>
    t('emails.signInCode.subject', { code, product: productName }),
  preview: ({ minutes }, { t }) => t('emails.signInCode.expires', { minutes }),
  Body: ({ code, minutes, ctx }) => (
    <>
      <Text style={textStyle}>{ctx.t('emails.signInCode.intro')}</Text>
      <Text style={codeStyle}>{code}</Text>
      <Text style={textStyle}>{ctx.t('emails.signInCode.expires', { minutes })}</Text>
      <Text style={textStyle}>{ctx.t('emails.signInCode.ignore')}</Text>
    </>
  ),
});

/**
 * To an address that already has an account, when someone signs up with it: sign in, or reset
 * the password. Sign-up answers alike for every address; only the address's owner learns this.
 */
export const accountExists = defineEmail<Record<string, never>>({
  key: 'emails.accountExists',
  subject: (_props, { t, productName }) =>
    t('emails.accountExists.subject', { product: productName }),
  Body: ({ ctx }) => (
    <>
      <Text style={textStyle}>
        {ctx.t('emails.accountExists.intro', { product: ctx.productName })}
      </Text>
      <Text style={textStyle}>{ctx.t('emails.accountExists.signIn')}</Text>
      <Text style={textStyle}>{ctx.t('emails.accountExists.notYou')}</Text>
    </>
  ),
});

/** A one-time invitation token is long: smaller, and free to wrap. */
const tokenStyle = {
  ...codeStyle,
  fontSize: 14,
  letterSpacing: 0,
  wordBreak: 'break-all' as const,
};

/**
 * An invitation into an account: the one-time token to accept with, signed in (or after signing
 * up free), the product's link that carries it when it has one, and until when it works.
 */
export const accountInvite = defineEmail<{ token: string; link: string | null; expiresAt: Date }>({
  key: 'emails.accountInvite',
  subject: (_props, { t, productName }) =>
    t('emails.accountInvite.subject', { product: productName }),
  preview: (_props, { t, productName }) =>
    t('emails.accountInvite.intro', { product: productName }),
  Body: ({ token, link, expiresAt, ctx: { t, locale, productName } }) => (
    <>
      <Text style={textStyle}>{t('emails.accountInvite.intro', { product: productName })}</Text>
      {link && <Text style={textStyle}>{t('emails.accountInvite.open', { link })}</Text>}
      <Text style={textStyle}>{t('emails.accountInvite.token')}</Text>
      <Text style={tokenStyle}>{token}</Text>
      <Text style={textStyle}>
        {t('emails.accountInvite.expires', {
          at: formatDate(locale, expiresAt, {
            dateStyle: 'long',
            timeStyle: 'short',
            timeZone: 'UTC',
          }),
        })}
      </Text>
      <Text style={textStyle}>{t('emails.accountInvite.ignore')}</Text>
    </>
  ),
});
