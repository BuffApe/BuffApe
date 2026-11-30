import { defineModule, type ModuleManifest } from '@buffcore/server';
import { aiConfig } from '../ai/index.ts';
import { type AssistantConfig, checkAssistantClass, setAssistantConfig } from './config.ts';
import { completeWaitingStep } from './decided.ts';
import { AssistantAskEntity } from './entity.ts';
import { assistantJob } from './job.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import migrations from './migrations/index.ts';
import { assistantPrivacy } from './privacy.ts';
import { assistantPurpose } from './purpose.ts';
import { assistantRoutes } from './routes.ts';
import { planJob } from './run-plan.ts';

export function assistantModule(config: AssistantConfig): ModuleManifest {
  const manifest = defineModule({
    key: 'assistant',
    description:
      'An operator asks; the assistant reads within their rights and data policy, then drafts a plan. Only the asker approves its exact steps to run; always-human actions still ask.',
    requires: { modules: ['ai', 'automation'] },
    entities: [AssistantAskEntity],
    migrations,
    routes: assistantRoutes,
    jobs: [assistantJob, planJob],
    purposes: [assistantPurpose(config.class)],
    contributes: assistantPrivacy,
    catalog: { en, es },
    hooks: { 'server.audit': completeWaitingStep },
    plugin: async (_server, app) => {
      checkAssistantClass(config, aiConfig(app));
    },
  });
  setAssistantConfig(manifest, config);
  return manifest;
}

/** Migration tooling reads the manifest without starting a product. */
export default assistantModule({ class: '' });
