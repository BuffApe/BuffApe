import { workbenchApi } from '@buffcore/contracts/workbench';
import { z } from 'zod';
import { type Access, readableFields } from './access.ts';
import type { UiIdentity } from './host.ts';
import { prototypeShotRoute } from './prototype-shot-route.ts';
import { prototypeSnapshotRoute } from './prototype-snapshot.ts';
import type { UiRoute } from './routes.ts';
import { runRoute } from './run-route.ts';
import type { UiServerOptions } from './server.ts';
import { visibleRuns } from './snapshot-view.ts';

const StackBody = z.object({ action: z.enum(['start', 'stop']) });

export const stateAccess = {
  viewer: true,
  machine: true,
  product: true,
  changes: true,
  prototypeHome: true,
  stack: 'read:runs',
  runs: 'read:runs',
  seeds: 'read:runs',
} satisfies Record<keyof ReturnType<typeof stateBody>, Access>;

function stateBody(options: UiServerOptions, identity?: UiIdentity) {
  const plan = options.plan();
  return {
    ...(identity ? { viewer: identity.viewer } : {}),
    ...(identity?.machine ? { machine: identity.machine } : {}),
    product: options.product,
    stack: options.stack.info(),
    changes: plan.changes,
    seeds: plan.seeds,
    prototypeHome: plan.prototypeHome,
    runs: visibleRuns(options.runner.all()),
  };
}

/** The API `ape ui` has always had: the state, running a command, the stack. */
export function coreRoutes(options: UiServerOptions, shutdown?: AbortSignal): UiRoute[] {
  const { stack } = options;
  const accepted = { status: 202, body: { ok: true } };
  const snapshot = prototypeSnapshotRoute(options, shutdown);
  return [
    {
      method: 'GET',
      path: workbenchApi.state,
      readable: true,
      handle: ({ identity }) => ({
        status: 200,
        body: readableFields(stateBody(options, identity), identity?.viewer, stateAccess),
      }),
    },
    runRoute(options, snapshot.record),
    snapshot,
    prototypeShotRoute(options, shutdown),
    {
      method: 'POST',
      path: workbenchApi.stack,
      right: 'build',
      handle: async ({ body }) => {
        const { action } = StackBody.parse(await body());
        if (action === 'start') stack.begin();
        else stack.end();
        return accepted;
      },
    },
  ];
}
