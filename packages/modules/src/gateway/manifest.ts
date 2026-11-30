import { defineModule, type ModuleManifest } from '@buffcore/server';
import { type AiGatewayConfig, setAiGatewayConfig } from './config.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import { gatewayRoutes } from './routes.ts';
import { spendRoutes } from './spend.ts';

/**
 * The `ai-gateway` feature (AI_GATEWAY.md): BuffCore's AI gateway for any app, over an
 * OpenAI-compatible endpoint reached with gateway keys. Every call is the purpose `ai.gateway`.
 */
export function gatewayModule(config: AiGatewayConfig): ModuleManifest {
  const manifest = defineModule({
    key: 'gateway',
    description:
      "The AI gateway over HTTP: an OpenAI-compatible endpoint at /v1/gateway (chat completions, streamed or not, with tools; the models list) for any app holding a gateway key. Every call is the purpose ai.gateway, in the product's one class for it, logged in the AI log under its key; Admin › API keys shows each key's spend this month.",
    requires: { modules: ['ai', 'connect'] },
    purposes: [
      {
        key: 'ai.gateway',
        class: config.class,
        kind: 'call',
        description: "Calls from other apps through the AI gateway's OpenAI-compatible endpoint.",
      },
    ],
    routes: spendRoutes,
    plugin: gatewayRoutes,
    catalog: { en, es },
  });
  setAiGatewayConfig(manifest, config);
  return manifest;
}

/** The bare manifest, for migration tooling. */
export default gatewayModule({ class: '' });
