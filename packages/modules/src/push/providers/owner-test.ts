import type { Ctx, ServiceFields, ServiceTestResult } from '@buffcore/server';
import { PushToken } from '../entities.ts';
import type { PushProvider } from './index.ts';

/**
 * A push service's test in Admin › Services: a test message to each of the Owner's own tokens of
 * its kind (passing when one is sent; a dead one is deleted), or, with none, its credentials
 * checked alone. A thrown error fails the test, its message the reason.
 */
export async function testPushService(
  ctx: Ctx,
  provider: Pick<PushProvider, 'kind' | 'send'>,
  config: ServiceFields,
  checkCredentials: () => Promise<void>,
): Promise<ServiceTestResult> {
  const owner = ctx.actor?.kind === 'operator' ? ctx.actor.id : null;
  const tokens = owner
    ? await ctx.em.find(PushToken, {
        kind: provider.kind,
        recipientKind: 'operator',
        recipientId: owner,
      })
    : [];
  if (tokens.length === 0) {
    await checkCredentials();
    return { ok: true };
  }
  const product = ctx.app.product.name;
  const message = {
    notificationId: 'service-test',
    title: ctx.t('push.serviceTest.title', { product }),
    body: ctx.t('push.serviceTest.body', { product }),
  };
  const reasons: string[] = [];
  for (const token of tokens) {
    const result = await provider.send(
      ctx,
      { kind: token.kind, value: token.value },
      message,
      config,
    );
    if (result.status === 'sent') return { ok: true };
    if (result.status === 'failed') reasons.push(result.reason);
    else {
      await ctx.em.nativeDelete(PushToken, { id: token.id });
      reasons.push('dead_token');
    }
  }
  return { ok: false, reason: [...new Set(reasons)].join('; ') };
}
