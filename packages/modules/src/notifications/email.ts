import { defineEmail, renderEmail } from '@buffcore/emails';
import {
  type App,
  type Ctx,
  checkMailScope,
  type OutgoingMail,
  type ServiceFields,
} from '@buffcore/server';
import { declaredServices, referenceFailure, serviceConfig } from '../ops/index.ts';
import { resend } from './providers/resend.ts';
import { ses } from './providers/ses.ts';
import { smtp } from './providers/smtp.ts';
import { addressOf } from './recipients.ts';

/**
 * Email providers: each is one file in `providers/`, registered as a service in the manifest
 * under the same key. `sendMail` reaches the one that's on through `server.sendMail`.
 */
export interface EmailProvider {
  /** Send one email with the service's fields: the provider's message ID, or throw its reason. */
  send(app: Pick<App, 'http'>, mail: OutgoingMail, fields: ServiceFields): Promise<string>;
}

/** By service key. A function, so a provider file may import this one. */
const providers = (): Readonly<Record<string, EmailProvider>> => ({ resend, ses, smtp });

/** Why the service refuses these fields here (its `refuse`), as the English sentence a row keeps. */
function refusal(app: App, key: string, fields: ServiceFields): string | undefined {
  const reason = declaredServices(app)
    .find((s) => s.key === key)
    ?.def.refuse?.(fields, app.env);
  return reason && app.i18n.forLocale('en')(reason);
}

/**
 * The `server.sendMail` answer: send through the email service that's on and return its message
 * ID, or null when none is, so `sendMail` keeps to the outbox, files, or failing in production.
 * One email service is on at a time (`ONE_SERVICE_CHANNELS`).
 */
export async function sendThroughService(app: App, mail: OutgoingMail): Promise<string | null> {
  checkMailScope(app, mail);
  for (const [key, provider] of Object.entries(providers())) {
    const fields = await serviceConfig(
      { app },
      key,
      key === 'resend' ? ['apiKey', 'from', 'replyTo'] : undefined,
    );
    if (!fields) continue;
    try {
      const refused = refusal(app, key, fields);
      if (refused) throw new Error(refused);
      checkMailScope(app, mail);
      return await provider.send(app, mail, fields);
    } catch (error) {
      throw referenceFailure({ app }, fields) ?? error;
    }
  }
  return null;
}

const serviceTest = defineEmail<Record<string, never>>({
  key: 'notifications.serviceTest',
  subject: (_props, { t, productName }) =>
    t('notifications.serviceTest.subject', { product: productName }),
  Body: ({ ctx }) => ctx.t('notifications.serviceTest.body', { product: ctx.productName }),
});

/** A service's test email, to the operator running the test, in their language. */
export async function testMail(ctx: Ctx): Promise<OutgoingMail> {
  const to = ctx.actor ? await addressOf(ctx.em, ctx.actor.id) : null;
  if (!to) throw new Error('No email address to send the test to');
  const email = await renderEmail(
    serviceTest,
    {},
    { t: ctx.t, locale: ctx.locale, productName: ctx.app.product.name },
  );
  return { to, ...email, template: serviceTest.key };
}
