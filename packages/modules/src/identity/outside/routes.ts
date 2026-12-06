import {
  disconnectOutside,
  listOutsideIdentities,
  unlinkOutsideIdentity,
} from '@buffcore/contracts/identity';
import { forbidden, handle } from '@buffcore/server';
import { listIdentities, unlinkIdentity } from './tokens.ts';

/** Staff list and unlink a person's outside identities; a person disconnects their own. */
export const outsideRoutes = [
  handle(listOutsideIdentities, async ({ params }, ctx) => ({
    items: await listIdentities(ctx, params.userId),
  })),
  handle(unlinkOutsideIdentity, async ({ params }, ctx) => {
    await unlinkIdentity(ctx, params.userId, params.provider);
    return { ok: true };
  }),
  handle(disconnectOutside, async ({ params }, ctx) => {
    if (!ctx.actor) throw forbidden();
    await unlinkIdentity(ctx, ctx.actor.id, params.provider);
    return { ok: true };
  }),
];
