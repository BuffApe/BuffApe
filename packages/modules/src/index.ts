import type { Feature, ProductConfig } from '@buffcore/config';
import type { ModuleManifest } from '@buffcore/server';
import type { AiConfig } from './ai/config.ts';
import { aiModule } from './ai/manifest.ts';
import { analyticsModule } from './analytics/manifest.ts';
import { type AssistantConfig, checkAssistantClass } from './assistant/config.ts';
import { assistantModule } from './assistant/manifest.ts';
import audit from './audit/manifest.ts';
import type { AutomationConfig } from './automation/config.ts';
import { automationModule } from './automation/manifest.ts';
import { connectModule } from './connect/manifest.ts';
import type { ConsentConfig } from './consent/config.ts';
import { consentModule } from './consent/manifest.ts';
import content from './content/manifest.ts';
import type { DevicesConfig } from './devices/config.ts';
import { devicesModule } from './devices/manifest.ts';
import errors from './errors/manifest.ts';
import events from './events/manifest.ts';
import type { AiGatewayConfig } from './gateway/config.ts';
import { gatewayModule } from './gateway/manifest.ts';
import type { GenerationConfig } from './generation/config.ts';
import { generationModule } from './generation/manifest.ts';
import { hostModule } from './host/manifest.ts';
import { identityModule } from './identity/manifest.ts';
import type { IdentityOptions } from './identity/options.ts';
import { type InboxConfig, landsAsFlag } from './inbox/config.ts';
import { inboxModule } from './inbox/manifest.ts';
import { withLanguages } from './lang/index.ts';
import { mailboxesModule } from './mailboxes/manifest.ts';
import { notificationsModule } from './notifications/manifest.ts';
import ops from './ops/manifest.ts';
import type { PrivacyConfig } from './privacy/config.ts';
import { privacyModule } from './privacy/manifest.ts';
import type { ProfilesConfig } from './profiles/config.ts';
import { profilesModule } from './profiles/manifest.ts';
import { pushModule } from './push/manifest.ts';
import type { RealtimeConfig } from './realtime/config.ts';
import { realtimeModule } from './realtime/manifest.ts';
import rules from './rules/manifest.ts';
import type { SafetyConfig } from './safety/config.ts';
import { safetyModule } from './safety/manifest.ts';
import type { UploadsConfig } from './uploads/config.ts';
import { uploadsModule } from './uploads/manifest.ts';

/**
 * Configuration for the BuffCore features a product turns on. Features move to `settings` in the
 * composition one at a time (F2): `analytics` first.
 */
export interface FeatureConfig {
  identity?: IdentityOptions;
  profiles?: ProfilesConfig;
  realtime?: RealtimeConfig;
  ai?: AiConfig;
  generation?: GenerationConfig;
  devices?: DevicesConfig;
  consent?: ConsentConfig;
  uploads?: UploadsConfig;
  /** Core: the hold and retention days, over BuffCore's defaults. */
  privacy?: PrivacyConfig;
  /** Core: "Report a problem" categories, over BuffCore's default. */
  inbox?: InboxConfig;
  /** The `safety` feature: the severity that pages, over BuffCore's default. */
  safety?: SafetyConfig;
  automation?: AutomationConfig;
  assistant?: AssistantConfig;
  /** The `ai-gateway` feature: the one class its calls get. */
  aiGateway?: AiGatewayConfig;
}

/** What each feature's configuration holds, named when it is on and missing. */
const NEEDS = {
  profiles: 'displayPrefix, settings',
  devices: 'pairing, gate',
  consent: 'kinds, methods',
  realtime: 'path, messages, ticketSeconds; onOpen and onMessage are optional',
  ai: 'classes, profiles',
  generation: 'kinds, qa',
  uploads: 'kinds',
  automation: 'classes; playbooksDir is optional',
  assistant: 'class (personal: true)',
  aiGateway: 'class',
} as const;

/** The core (always on) plus the features the product turned on in buffcore.config.ts. */
export function buffcoreModules(
  product: ProductConfig,
  features: FeatureConfig = {},
): ModuleManifest[] {
  const on = (feature: Feature) => product.features.includes(feature);
  if ('analytics' in features) {
    throw new Error(
      "analytics' settings moved to the composition: defineApp({ …, settings: { analytics } })",
    );
  }
  if (landsAsFlag(features.inbox ?? {}) && !on('safety')) {
    throw new Error('A "Report a problem" category lands as a flag: turn on the safety feature');
  }
  const configOf = <K extends keyof typeof NEEDS>(key: K): NonNullable<FeatureConfig[K]> => {
    const config = features[key];
    const feature = key === 'aiGateway' ? 'ai-gateway' : key;
    if (!config)
      throw new Error(`The ${feature} feature is on: pass its configuration (${NEEDS[key]})`);
    return config as NonNullable<FeatureConfig[K]>;
  };
  const modules: ModuleManifest[] = [
    identityModule(features.identity),
    audit,
    events,
    errors,
    ops,
    inboxModule(features.inbox),
    rules,
    content,
    notificationsModule(),
    privacyModule(features.privacy),
  ];
  if (on('profiles')) modules.push(profilesModule(configOf('profiles')));
  if (on('devices')) modules.push(devicesModule(configOf('devices')));
  if (on('consent')) modules.push(consentModule(configOf('consent')));
  if (on('safety')) modules.push(safetyModule(features.safety));
  if (on('realtime')) modules.push(realtimeModule(configOf('realtime')));
  if (on('ai')) modules.push(aiModule(configOf('ai')));
  if (on('generation')) modules.push(generationModule(configOf('generation')));
  // `in-app-notifications` adds no module: notifications reads the flag.
  if (on('push')) modules.push(pushModule());
  if (on('uploads')) modules.push(uploadsModule(configOf('uploads')));
  if (on('automation')) modules.push(automationModule(configOf('automation')));
  if (on('assistant')) {
    const config = configOf('assistant');
    checkAssistantClass(config, configOf('ai'));
    modules.push(assistantModule(config));
  }
  if (on('analytics')) modules.push(analyticsModule());
  const machineKeys = on('machine-keys');
  if (on('api-keys') || on('mcp-server') || machineKeys)
    modules.push(connectModule({ machineKeys }));
  if (on('ai-gateway')) modules.push(gatewayModule(configOf('aiGateway')));
  if (on('mailboxes')) modules.push(mailboxesModule());
  // The host's path (HS1): only for a product that names a host service.
  if (product.hostSettings) modules.push(hostModule());
  return modules.map(withLanguages);
}
