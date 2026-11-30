import { ok, route } from '@buffcore/contracts';
import { type Ctx, handle } from '@buffcore/server';
import { vi } from 'vitest';
import { z } from 'zod';

export const sent = vi.fn(async (_body: unknown, _ctx: Ctx) => ({ ok: true as const }));
const send = route({
  method: 'POST',
  path: '/v1/admin/library/plan-send',
  name: 'plan_send',
  roles: ['support'],
  mcp: true,
  action: { risk: 'high', sendMicroUsd: 120 },
  body: z.object({
    text: z.string().min(1).describe('Message'),
    subject: z.string().optional().describe('Subject'),
    reply_to: z.string().optional(),
    recipients: z.array(z.string()).optional(),
  }),
  response: ok,
  description:
    'Send a synthetic message to the recipients provided in the input, testing approved plan execution.',
});
export const planActions = [
  handle(
    route({
      ...send,
      name: 'scoped',
      path: '/v1/admin/library/accounts/:accountId/send',
      params: z.object({ accountId: z.uuid() }),
      part: { type: 'account', param: 'accountId' },
    }),
    ({ body }, ctx) => sent(body, ctx),
  ),
  handle(send, ({ body }, ctx) => sent(body, ctx)),
  handle(
    route({
      ...send,
      name: 'human',
      path: '/v1/admin/library/human',
      action: { risk: 'high', alwaysHuman: true },
    }),
    ({ body }, ctx) => sent(body, ctx),
  ),
  handle(route({ ...send, name: 'held', path: '/v1/admin/library/held' }), ({ body }, ctx) =>
    sent(body, ctx),
  ),
  handle(route({ ...send, name: 'fail', path: '/v1/admin/library/fail' }), async () => {
    throw new Error('PRIVATE_FAILURE');
  }),
];
