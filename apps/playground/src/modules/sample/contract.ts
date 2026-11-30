import { ok, route, zId } from '@buffcore/contracts';
import { z } from 'zod';

const account = {
  params: z.object({ accountId: zId }),
  part: { type: 'account', param: 'accountId' },
  response: ok,
  flow: true,
  closedBecause: 'Only a signed-in member or a delegated job may call this route',
} as const;

export const readStatus = route({
  ...account,
  method: 'GET',
  path: '/v1/ext/sample/accounts/:accountId/status',
  name: 'read_status',
  description: 'Read whether the account is available for a sample signal.',
});

export const sendSignal = route({
  ...account,
  method: 'POST',
  path: '/v1/ext/sample/accounts/:accountId/signals',
  name: 'send_signal',
  carries: [],
  description: 'Record a sample signal for the account and return whether it was accepted.',
  action: { risk: 'low' },
});
