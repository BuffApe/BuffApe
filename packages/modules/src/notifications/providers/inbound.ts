import type { ServiceDef } from '@buffcore/server';
import { SHARED_SECRET_MIN } from '../inbound-source.ts';
import { TOPIC_ARN } from '../sns-verify.ts';

/**
 * Inbound mail as a service in Admin › Services (docs/plans/inbound-email.md): one source, SES
 * receiving through an SNS topic or a provider's post with a shared secret. One service, so one
 * source is on at a time. It sends nothing, so its test checks the settings alone.
 */
const field = (name: string) => `admin.services.fields.inbound.${name}`;
const REFUSED = 'notifications.inbound.refused';

export const inboundService: ServiceDef = {
  channel: 'inbound',
  label: 'admin.services.names.inbound',
  note: 'admin.services.notes.inbound',
  fields: {
    source: { label: field('source'), choices: ['ses', 'post'] },
    topicArn: { label: field('topicArn'), optional: true },
    sharedSecret: { label: field('sharedSecret'), secret: true, optional: true },
  },
  refuse(fields) {
    if (fields.source === 'ses') {
      return TOPIC_ARN.test(fields.topicArn ?? '') ? undefined : `${REFUSED}.topicArn`;
    }
    if (fields.source === 'post') {
      const secret = fields.sharedSecret ?? '';
      // a secret kept elsewhere (a reference) cannot be measured here; it is read when a mail arrives
      return secret === '[external]' || secret.length >= SHARED_SECRET_MIN
        ? undefined
        : `${REFUSED}.sharedSecret`;
    }
    return `${REFUSED}.source`;
  },
  async test() {
    return { ok: true };
  },
};
