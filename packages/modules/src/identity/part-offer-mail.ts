import { defineEmail, paragraphs, renderEmail } from '@buffcore/emails';
import { type Ctx, sendMail } from '@buffcore/server';
import { mailFailed } from './emails.ts';
import { User } from './entities.ts';
import { partOfferLink } from './part-points.ts';

const template = defineEmail<{ token: string; link: string | null; expiresAt: Date }>({
  key: 'identity.partOffer',
  subject: (_props, { t, productName }) =>
    t('identity.mail.partOfferSubject', { product: productName }),
  Body: ({ token, link, expiresAt, ctx: { t, locale } }) =>
    paragraphs(
      t('identity.mail.partOfferIntro'),
      ...(link ? [t('identity.mail.partOfferLink', { link })] : []),
      t('identity.mail.partOfferToken', { token }),
      t('identity.mail.partOfferExpires', {
        at: new Intl.DateTimeFormat(locale, {
          dateStyle: 'long',
          timeStyle: 'short',
          timeZone: 'UTC',
        }).format(expiresAt),
      }),
    ),
});

/** Delivery follows the commit, so the email service never holds either account's lock. */
export async function sendPartOffer(ctx: Ctx, email: string, token: string, expiresAt: Date) {
  try {
    await deliver(ctx, email, token, expiresAt);
    return true;
  } catch (error) {
    await mailFailed(ctx.app, error, template.key);
    return false;
  }
}

async function deliver(ctx: Ctx, email: string, token: string, expiresAt: Date) {
  const user = await ctx.em.findOne(User, { email });
  const locale = user?.locale ?? ctx.app.product.locales[0] ?? 'en';
  const page = await partOfferLink.call(ctx.app, ctx);
  const link = page ? `${page.split('#')[0]}#${token}` : null;
  const rendered = await renderEmail(
    template,
    { token, link, expiresAt },
    {
      t: ctx.app.i18n.forLocale(locale),
      locale,
      productName: ctx.app.product.name,
    },
  );
  await sendMail(ctx.app, { to: email, ...rendered, template: template.key });
}
