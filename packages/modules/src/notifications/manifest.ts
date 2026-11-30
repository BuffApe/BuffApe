import { defineModule, type ModuleManifest } from '@buffcore/server';
import { channelCounts as statusChannels } from '../ops/index.ts';
import { alertKinds, alertRoutes } from './alerts.ts';
import { askKind } from './ask.ts';
import { digestJob } from './digest.ts';
import { sendThroughService } from './email.ts';
import { notificationEntities } from './entities.ts';
import { inboundRoutes } from './inbound.ts';
import { alertsJob, watchJobProcesses } from './incidents.ts';
import { notificationKinds } from './kinds.ts';
import { listRoutes } from './list-routes.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import migrations from './migrations/index.ts';
import { privacyHooks } from './privacy.ts';
import { inboundService } from './providers/inbound.ts';
import { resendService } from './providers/resend.ts';
import { sesService } from './providers/ses.ts';
import { smtpService } from './providers/smtp.ts';
import { routes } from './routes.ts';
import { sendJob } from './send.ts';
import { sesWebhook } from './ses-webhook.ts';
import { channelCounts } from './status.ts';
import { resendWebhook } from './webhook.ts';

/**
 * Notifications (core): `notify` sends the kinds modules declare by email, push and the in-app
 * list (the `in-app-notifications` feature), and keeps one delivery log. Operator alerts (BR4):
 * incidents from Status's lines and modules, to the operators who can see Status.
 */
export function notificationsModule(): ModuleManifest {
  return defineModule({
    key: 'notifications',
    description:
      "Notifications: notify sends the message kinds modules declare to members, operators and devices, by email, push and the in-app list, each in its recipient's language, honouring each person's channels and quiet hours; one table is the delivery log and the in-app list. Operator alerts: an incident (a Status line going down, or one a module raises) reaches the operators who can see Status at once by email and push, once more when it recovers, and in a daily digest, as each chose.",
    requires: { modules: ['identity'] },
    entities: notificationEntities,
    migrations,
    routes: [...routes, ...listRoutes, ...alertRoutes],
    jobs: [sendJob, alertsJob, digestJob],
    services: {
      resend: resendService,
      ses: sesService,
      smtp: smtpService,
      inbound: inboundService,
    },
    hooks: { 'server.sendMail': sendThroughService, 'server.everyMinute': watchJobProcesses },
    // Its part of privacy, Operations › Status's channel lines, and operator alerts' messages.
    contributes: [
      ...privacyHooks,
      statusChannels.add(channelCounts),
      notificationKinds.add(alertKinds),
      // A member's own AI client or key asking first (the user door).
      notificationKinds.add(askKind),
    ],
    // Resend's and Amazon SES's (SNS) delivery events, and the inbound mail seam: raw routes, each
    // off until its service is.
    plugin: async (fastify, app) => {
      await resendWebhook(fastify, app);
      await sesWebhook(fastify, app);
      await inboundRoutes(fastify, app);
    },
    events: {
      // `account`: the account the mail was sent for, so a subscriber can name it when the mail has
      // no delivery row (and so no subject)
      email_delivered: { subject: 'notification', props: { account: 'id' } },
      email_bounced: {
        subject: 'notification',
        props: { kind: ['permanent', 'transient', 'undetermined'], account: 'id' },
      },
      email_complained: { subject: 'notification', props: { account: 'id' } },
      inbound_mail_received: {
        props: { service: ['ses', 'post', 'mailbox'], size: ['small', 'medium', 'large'] },
      },
      inbound_mail_refused: {
        props: { service: ['ses', 'post', 'mailbox'], kind: ['unsupported', 'shape', 'gave_up'] },
      },
    },
    catalog: { en, es },
  });
}

export default notificationsModule();
