import { getEnvironment } from '@buffcore/contracts/environment';
import {
  getMaintenance,
  listSwitches,
  MAINTENANCE_SWITCH,
  switchOff,
  switchOn,
} from '@buffcore/contracts/ops';
import {
  listServices,
  setServiceFields,
  testService,
  turnServiceOff,
  turnServiceOn,
} from '@buffcore/contracts/services';
import { BUFFCORE_VERSION, defineModule, handle } from '@buffcore/server';
import { deadJobRoutes } from './dead-jobs.ts';
import { OpsBackup, OpsService, OpsSwitch } from './entities.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import { maintenance, maintenanceGate } from './maintenance.ts';
import migrations from './migrations/index.ts';
import { declaredServices, emailMode } from './services.ts';
import { runTest, serviceRows, setFields, turnOff, turnOn } from './services-admin.ts';
import { statusRoute } from './status.ts';
import { describeSwitchOff, describeSwitchOn, setSwitch, switchRows } from './switches.ts';

/**
 * Operations. v0.1: Admin › Environment. v0.3: kill switches. v0.5: Admin › Services. Flags and
 * the service status screen (v0.6) arrive here. v0.6: maintenance mode, the switch `apps`. E5: Failed jobs.
 */
export default defineModule({
  key: 'ops',
  description:
    'Operations: the environment and its configuration; kill switches (one per AI purpose, plus the ones modules name) that send work to its fallback; services, the providers modules register (email, push) that the Owner sets up, tests and turns on; failed jobs, run again or dropped; flags, maintenance mode and service status later.',
  entities: [OpsSwitch, OpsService, OpsBackup],
  migrations,
  switches: {
    [MAINTENANCE_SWITCH]: {
      description: 'The apps: off puts them in maintenance mode; the admin console keeps working.',
    },
  },
  routes: [
    handle(getEnvironment, async (_req, ctx) => {
      const { env, product, modules } = ctx.app;
      return {
        environment: env.APE_ENV,
        release: env.APE_RELEASE,
        buffcore: BUFFCORE_VERSION,
        product: {
          name: product.name,
          platforms: [...product.platforms],
          locales: [...product.locales],
          features: [...product.features],
        },
        modules: modules.map((m) => ({
          key: m.key,
          owner: m.scope === 'app' ? ('product' as const) : ('buffcore' as const),
        })),
        aiMode: env.APE_AI_MODE,
        email: await emailMode(ctx),
      };
    }),
    handle(listSwitches, async (_req, ctx) => ({ items: await switchRows(ctx) })),
    handle(
      switchOff,
      async ({ params, query }, ctx) => setSwitch(ctx, params.switch, true, query.backBy),
      { describe: describeSwitchOff },
    ),
    handle(getMaintenance, async (_req, ctx) => maintenance(ctx)),
    handle(switchOn, async ({ params }, ctx) => setSwitch(ctx, params.switch, false), {
      describe: describeSwitchOn,
    }),
    handle(listServices, async (_req, ctx) => serviceRows(ctx)),
    handle(setServiceFields, async ({ params, body }, ctx) =>
      setFields(ctx, params.service, body.fields),
    ),
    handle(turnServiceOn, async ({ params }, ctx) => turnOn(ctx, params.service)),
    handle(turnServiceOff, async ({ params }, ctx) => turnOff(ctx, params.service)),
    handle(testService, async ({ params }, ctx) => runTest(ctx, params.service)),
    statusRoute,
    ...deadJobRoutes,
  ],
  catalog: { en, es },
  // Read the services modules declare at start: a key declared twice stops the API from starting.
  // Maintenance mode's request hook: while `apps` is off, the apps' routes answer 503.
  plugin: async (fastify, app) => {
    declaredServices(app);
    await maintenanceGate(fastify, app);
  },
});
