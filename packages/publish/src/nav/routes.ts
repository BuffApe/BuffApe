// Navigation's routes: `update_navigation` (contract 4: editors and up, high risk since a save goes
// live at once, so a machine's or an agent's call meets Draft) bound with the records' routes, and
// the console's read.
import { type Ctx, handle } from '@buffcore/server';
import * as c from '../admin/nav/contract.ts';
import { readNavigation, updateNavigation } from './store.ts';

/** `update_navigation`: bound in `access/routes.ts`, with every contract 4 action. */
export const navigationRoute = handle(
  c.updateNavigation,
  ({ body }, ctx) => updateNavigation(ctx, body),
  {
    describe: async (_input: unknown, ctx: Ctx) => ({
      effects: [ctx.t('publish.effects.update_navigation')],
      undo: ctx.t('publish.undo.update_navigation'),
    }),
  },
);

/** The console's read of the menus (writers and up; offered to machines, a read). */
export const navRoutes = [
  handle(c.getNavigation, ({ query }, ctx) => readNavigation(ctx, query.locale)),
];
