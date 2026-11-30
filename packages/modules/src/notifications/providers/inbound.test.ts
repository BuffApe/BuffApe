import { describe, expect, it } from 'vitest';
import { inboundService } from './inbound.ts';

const env = { APE_ENV: 'production' };
const refuse = (fields: Record<string, string>) => inboundService.refuse?.(fields, env);
const TOPIC = 'arn:aws:sns:us-east-1:123456789012:made-up-mail';

describe('the inbound service', () => {
  it('is its own channel, with a source to choose and a secret that is never shown', () => {
    expect(inboundService.channel).toBe('inbound');
    expect(inboundService.fields.source?.choices).toEqual(['ses', 'post']);
    expect(inboundService.fields.sharedSecret).toMatchObject({ secret: true, optional: true });
  });

  it('takes the SES source only with an SNS topic ARN', () => {
    expect(refuse({ source: 'ses', topicArn: TOPIC })).toBeUndefined();
    expect(refuse({ source: 'ses' })).toBe('notifications.inbound.refused.topicArn');
    expect(refuse({ source: 'ses', topicArn: 'arn:aws:sns:nowhere' })).toBe(
      'notifications.inbound.refused.topicArn',
    );
  });

  it('takes the post source only with a shared secret of at least 24 characters, or one kept elsewhere', () => {
    expect(refuse({ source: 'post', sharedSecret: 'x'.repeat(24) })).toBeUndefined();
    expect(refuse({ source: 'post', sharedSecret: '[external]' })).toBeUndefined();
    expect(refuse({ source: 'post', sharedSecret: 'x'.repeat(23) })).toBe(
      'notifications.inbound.refused.sharedSecret',
    );
    expect(refuse({ source: 'post' })).toBe('notifications.inbound.refused.sharedSecret');
  });

  it('refuses no source, or one it does not know', () => {
    expect(refuse({})).toBe('notifications.inbound.refused.source');
    expect(refuse({ source: 'smtp' })).toBe('notifications.inbound.refused.source');
  });

  it('tests its settings alone: it sends nothing', async () => {
    expect(await inboundService.test({} as never, {})).toEqual({ ok: true });
  });
});
