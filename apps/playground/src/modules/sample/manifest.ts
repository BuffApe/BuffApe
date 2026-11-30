import { emit } from '@buffcore/modules/events';
import { defineExtension, handle } from '@buffcore/server';
import { readStatus, sendSignal } from './contract.ts';

export default defineExtension({
  key: 'sample',
  description: 'An account status read and a sample signal.',
  requires: { modules: ['identity', 'events'] },
  offers: ['sample.read_status', 'sample.send_signal'],
  events: { 'sample.sent': { subject: 'account' } },
  routes: [
    handle(readStatus, async () => ({ ok: true })),
    handle(sendSignal, async ({ params }, ctx) => {
      await emit(ctx, 'sample.sent', { subject: { type: 'account', id: params.accountId } });
      return { ok: true };
    }),
  ],
});
