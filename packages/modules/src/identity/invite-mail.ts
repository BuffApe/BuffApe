import { accountInvite, renderEmail } from '@buffcore/emails';
import { AppError, type Ctx, sendMail } from '@buffcore/server';
import { mailFailed } from './emails.ts';
import { User } from './entities.ts';
import { inviteLink } from './membership-points.ts';

async function acceptPage(ctx: Ctx) {
  return (await inviteLink.call(ctx.app, ctx))?.split('#')[0];
}

export async function requestedInvitePage(ctx: Ctx, link?: true) {
  if (!link) return undefined;
  const page = await acceptPage(ctx);
  if (page) return page;
  throw new AppError({
    code: 'invite_link_unavailable',
    status: 409,
    messageKey: 'identity.errors.inviteLinkUnavailable',
  });
}

/**
 * The invitation goes through the product's configured email service (tests: the fake outbox),
 * in the invited person's language, or the product's first for an address with no login yet. It
 * carries the one-time token and the accept link when the product supplies a page.
 */
export async function sendInviteMail(
  ctx: Ctx,
  email: string,
  token: string,
  expiresAt: Date,
  page?: string,
) {
  try {
    await deliver(ctx, email, token, expiresAt, page);
    return true;
  } catch {
    // A delivery error can echo the entire message, including the token.
    await mailFailed(ctx.app, new Error('Invitation email delivery failed'), accountInvite.key);
    return false;
  }
}

async function deliver(
  ctx: Ctx,
  email: string,
  token: string,
  expiresAt: Date,
  requestedPage?: string,
) {
  const user = await ctx.em.findOne(User, { email });
  const locale = user?.locale ?? ctx.app.product.locales[0] ?? 'en';
  const page = requestedPage ?? (await acceptPage(ctx));
  const link = page ? `${page}#${token}` : null;
  const rendered = await renderEmail(
    accountInvite,
    { token, link, expiresAt },
    { t: ctx.app.i18n.forLocale(locale), locale, productName: ctx.app.product.name },
  );
  await sendMail(ctx.app, { to: email, ...rendered, template: accountInvite.key });
}
