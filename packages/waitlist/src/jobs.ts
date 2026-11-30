import { type EmailTemplate, renderEmail } from '@buffcore/emails';
import { type Ctx, type JobDef, sendMail } from '@buffcore/server';
import { waitlistInvited, waitlistJoined } from './emails.ts';
import { EntryEntity } from './entity.ts';
import { statusLink } from './links.ts';

export const SEND_LINK = 'waitlist.send_link';
export const SEND_INVITE = 'waitlist.send_invite';

/** Email one entry, in the language they joined in; an entry gone by then gets nothing. */
async function emailEntry(ctx: Ctx, entryId: string, template: EmailTemplate<{ link: string }>) {
  const entry = await ctx.em.findOne(EntryEntity, { id: entryId });
  if (!entry) return;
  const { app } = ctx;
  const link = template === waitlistJoined ? statusLink(app, entry.id) : app.env.APE_APP_URL;
  const email = await renderEmail(
    template,
    { link },
    { t: app.i18n.forLocale(entry.locale), locale: entry.locale, productName: app.product.name },
  );
  await sendMail(app, {
    to: entry.email,
    ...email,
    template: template.key,
    ...(ctx.job ? { idempotencyKey: ctx.job.key } : {}),
  });
}

/**
 * The emails go on the worker, through the one send path (`sendMail`, the email service that is
 * on), each queued by the entry's ID only: the status link is made again from it.
 */
export const jobs: JobDef[] = [
  {
    name: SEND_LINK,
    run: (payload, ctx) =>
      emailEntry(ctx, (payload as { entryId: string }).entryId, waitlistJoined),
  },
  {
    name: SEND_INVITE,
    run: (payload, ctx) =>
      emailEntry(ctx, (payload as { entryId: string }).entryId, waitlistInvited),
  },
];
