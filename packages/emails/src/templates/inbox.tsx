// The API runs through tsx, which applies a tsconfig only to the product's own files, so
// this file names its JSX runtime itself.
/** @jsxRuntime automatic */
/** @jsxImportSource react */
// Inbox emails: a page to the Owners about a flag, and the reply to a report (v0.6).
import { Text } from '@react-email/components';
import { defineEmail, textStyle } from '../email.tsx';

/**
 * A page: a safety flag needs an Owner now. It names only the flag's severity and display ID and
 * links to it in the console; what the flag is about stays there. `minutes` is set on the second
 * page, sent when nobody touched the flag that long.
 */
export const flagPage = defineEmail<{
  severity: 'low' | 'medium' | 'high';
  displayId: string;
  link: string;
  minutes: number | null;
}>({
  key: 'emails.flagPage',
  subject: ({ severity, displayId, minutes }, { t }) =>
    minutes === null
      ? t('emails.flagPage.subject', { severity, displayId })
      : t('emails.flagPage.subjectAgain', { displayId }),
  Body: ({ severity, displayId, link, minutes, ctx }) => (
    <>
      <Text style={textStyle}>
        {minutes === null
          ? ctx.t('emails.flagPage.intro', { severity, displayId, product: ctx.productName })
          : ctx.t('emails.flagPage.introAgain', { displayId, minutes })}
      </Text>
      <Text style={textStyle}>{ctx.t('emails.flagPage.open', { link })}</Text>
      <Text style={textStyle}>{ctx.t('emails.flagPage.noDetails')}</Text>
    </>
  ),
});

/** A quoted reply: set off by a line at its start. */
const quoteStyle = { ...textStyle, borderInlineStart: '3px solid #e3e6ea', paddingInlineStart: 12 };

/** A reply's paragraphs (split at blank lines), each with its lines. */
const paragraphsOf = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((p) => p.split('\n'))
    .filter((lines) => lines.some((line) => line.trim()));

/**
 * The reply to a report, written by a person (or drafted by AI and sent by a person), to the
 * member who sent it, or, for a profile's report, to each of the account's members, naming the
 * profile. The reply is quoted as it was sent; the report itself is not.
 */
export const reportReply = defineEmail<{ text: string; profileName: string | null }>({
  key: 'emails.reportReply',
  subject: ({ profileName }, { t, productName }) =>
    profileName
      ? t('emails.reportReply.subjectProfile', { name: profileName, product: productName })
      : t('emails.reportReply.subject', { product: productName }),
  Body: ({ text, profileName, ctx }) => (
    <>
      <Text style={textStyle}>
        {profileName
          ? ctx.t('emails.reportReply.introProfile', {
              name: profileName,
              product: ctx.productName,
            })
          : ctx.t('emails.reportReply.intro', { product: ctx.productName })}
      </Text>
      {paragraphsOf(text).map((lines, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the reply's paragraphs never change order
        <Text key={i} style={quoteStyle}>
          {lines.flatMap((line, j) =>
            // biome-ignore lint/suspicious/noArrayIndexKey: nor do a paragraph's lines
            j === 0 ? [line] : [<br key={j} />, line],
          )}
        </Text>
      ))}
      <Text style={textStyle}>{ctx.t('emails.reportReply.again')}</Text>
    </>
  ),
});
