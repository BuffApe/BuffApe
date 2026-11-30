import { defineModule, type ModuleManifest } from '@buffcore/server';
import { CATALOG_KIND, contentKinds } from '../content/index.ts';
import { catalogKind } from './catalog-checks.ts';
import { type GenerationConfig, setGenerationConfig } from './config.ts';
import { GenerationRun } from './entities.ts';
import { runGeneration } from './generate.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import migrations from './migrations/index.ts';
import { generationPrivacy } from './privacy.ts';
import { qaPurpose } from './qa.ts';
import { routes } from './routes.ts';
import { RUN_JOB } from './runs.ts';
import { translatePurpose } from './translate.ts';

/**
 * The `generation` feature (CONTENT_PIPELINE.md): runs on the worker that generate a set of
 * content items, check them in code and with AI QA, and send the set to a person's review.
 */
export function generationModule(config: GenerationConfig): ModuleManifest {
  const manifest = defineModule({
    key: 'generation',
    description:
      "Generation runs: an AI purpose drafts a set of content items on the worker, the kind's code checks and an AI QA agent check each one, failures regenerate at most twice, and the set goes to a person's review with a QA report and provenance.",
    requires: { modules: ['ai'] }, // content is core: always composed
    entities: [GenerationRun],
    purposes: [qaPurpose(config.qa), translatePurpose(config.qa.class)],
    migrations,
    routes,
    jobs: [{ name: RUN_JOB, run: runGeneration }],
    // An app's strings, for `ape i18n translate` and `pull`.
    contributes: [contentKinds.add({ [CATALOG_KIND]: catalogKind }), ...generationPrivacy],
    catalog: { en, es },
  });
  setGenerationConfig(manifest, config);
  return manifest;
}

/** The bare manifest, for migration tooling. */
export default generationModule({ kinds: {}, qa: { class: 'authoring', instructions: {} } });
