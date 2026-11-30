import { getPushSetup, registerPushToken, removePushToken } from '@buffcore/contracts/push';
import { handle } from '@buffcore/server';
import { pushSetup } from './send.ts';
import { registerToken, removeToken } from './tokens.ts';

export const routes = [
  handle(getPushSetup, (_req, ctx) => pushSetup(ctx)),
  handle(registerPushToken, ({ body }, ctx) => registerToken(ctx, body)),
  handle(removePushToken, async ({ params }, ctx) => {
    await removeToken(ctx, params.tokenId);
    return { ok: true as const };
  }),
];
