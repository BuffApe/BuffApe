// The API runs through tsx, which applies a tsconfig only to the product's own files, so
// this file names its JSX runtime itself.
/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { Text } from '@react-email/components';
import { defineEmail, textStyle } from '../email.tsx';

/** Tells the Owner about a new kind of error, or one that came back after being resolved. */
export const errorAlert = defineEmail<{
  title: string;
  where: string;
  count: number;
  regressed: boolean;
  link: string;
}>({
  key: 'emails.errorAlert',
  subject: ({ regressed }, { t, productName }) =>
    t(regressed ? 'emails.errorAlert.subjectBack' : 'emails.errorAlert.subjectNew', {
      product: productName,
    }),
  Body: ({ title, where, count, regressed, link, ctx }) => (
    <>
      <Text style={textStyle}>
        {ctx.t(regressed ? 'emails.errorAlert.introBack' : 'emails.errorAlert.introNew')}
      </Text>
      <Text
        style={{ ...textStyle, fontFamily: '"IBM Plex Mono", Consolas, monospace', fontSize: 14 }}
      >
        {title}
      </Text>
      <Text style={textStyle}>{ctx.t('emails.errorAlert.where', { where, count })}</Text>
      <Text style={textStyle}>{ctx.t('emails.errorAlert.open', { link })}</Text>
    </>
  ),
});
