// The API runs through tsx, which applies a tsconfig only to the product's own files, so
// this file names its JSX runtime itself.
/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { Text } from '@react-email/components';
import { codeStyle, defineEmail, textStyle } from '../email.tsx';

/**
 * The code that lets a person choose a new password. The code stays out of the subject and the
 * preview, which a locked phone shows to anyone nearby.
 */
export const passwordResetCode = defineEmail<{ code: string; minutes: number }>({
  key: 'emails.passwordResetCode',
  subject: (_props, { t, productName }) =>
    t('emails.passwordResetCode.subject', { product: productName }),
  preview: ({ minutes }, { t }) => t('emails.passwordResetCode.expires', { minutes }),
  Body: ({ code, minutes, ctx }) => (
    <>
      <Text style={textStyle}>{ctx.t('emails.passwordResetCode.intro')}</Text>
      <Text style={codeStyle}>{code}</Text>
      <Text style={textStyle}>{ctx.t('emails.passwordResetCode.expires', { minutes })}</Text>
      <Text style={textStyle}>{ctx.t('emails.passwordResetCode.signsOut')}</Text>
      <Text style={textStyle}>{ctx.t('emails.passwordResetCode.ignore')}</Text>
    </>
  ),
});

/**
 * Tells a person their password was just changed (a reset or a change while signed in), so a
 * change they didn't make is noticed, and says what to do then.
 */
export const passwordChanged = defineEmail<Record<string, never>>({
  key: 'emails.passwordChanged',
  subject: (_props, { t, productName }) =>
    t('emails.passwordChanged.subject', { product: productName }),
  Body: ({ ctx }) => (
    <>
      <Text style={textStyle}>
        {ctx.t('emails.passwordChanged.intro', { product: ctx.productName })}
      </Text>
      <Text style={textStyle}>{ctx.t('emails.passwordChanged.wasYou')}</Text>
      <Text style={textStyle}>
        {ctx.t('emails.passwordChanged.notYou', { product: ctx.productName })}
      </Text>
    </>
  ),
});
