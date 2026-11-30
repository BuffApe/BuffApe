import { defineModule, type ModuleManifest } from '@buffcore/server';
import { sendPush as pushPoint } from '../notifications/index.ts';
import { DEFAULT_PUSH_CONFIG, type PushConfig, setPushConfig } from './config.ts';
import { PushToken } from './entities.ts';
import { devPushRoutes } from './fake.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import migrations from './migrations/index.ts';
import { privacyHooks } from './privacy.ts';
import { routes } from './routes.ts';
import { sendPush } from './send.ts';

/** One provider per token kind, each a push service. */
function checkProviders({ providers }: PushConfig): void {
  const kinds = new Set<string>();
  for (const p of providers) {
    if (kinds.has(p.kind)) throw new Error(`Two push providers send "${p.kind}" tokens`);
    if (p.service.channel !== 'push')
      throw new Error(`Push provider "${p.key}" isn't a push service`);
    kinds.add(p.kind);
  }
}

/** The `push` feature: push tokens, and sending through the provider of each token's kind. */
export function pushModule(config: PushConfig = DEFAULT_PUSH_CONFIG): ModuleManifest {
  checkProviders(config);
  const manifest = defineModule({
    key: 'push',
    description:
      "Push: tokens for members, devices and operators, each of a kind (fcm, apns, web) sent by that kind's service in Admin › Services; fake push in development and tests; dead tokens are dropped.",
    requires: { modules: ['notifications'] },
    entities: [PushToken],
    migrations,
    routes,
    services: Object.fromEntries(config.providers.map((p) => [p.key, p.service])),
    contributes: [pushPoint.add(sendPush), ...privacyHooks],
    plugin: devPushRoutes,
    catalog: { en, es },
  });
  setPushConfig(manifest, config);
  return manifest;
}

/** The bare manifest, for migration tooling. */
export default pushModule();
