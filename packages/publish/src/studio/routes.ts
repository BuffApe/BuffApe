// The starter notice's routes, bound for publish's `routes`.
import { handle } from '@buffcore/server';
import * as c from './contract.ts';
import { dismissStarters, pendingStarters } from './starters.ts';

export const starterRoutes = [
  handle(c.getStarters, async (_input, ctx) => ({
    starters: (await pendingStarters(ctx)).map(({ piece, at, made }) => ({ piece, at, made })),
  })),
  handle(c.dismissStarters, async ({ body }, ctx) => {
    await dismissStarters(ctx, body.piece);
    return { ok: true as const };
  }),
];
