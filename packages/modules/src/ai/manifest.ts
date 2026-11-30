import { type Ctx, defineModule, type ModuleManifest } from '@buffcore/server';
import { providerStatus } from '../ops/index.ts';
import { type AiConfig, aiConfig, setAiConfig } from './config.ts';
import { AiCall, AiProfile } from './entities.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import migrations from './migrations/index.ts';
import { aiPrivacy } from './privacy.ts';
import { REPLAY_JOB, runReplay } from './replay.ts';
import { routes } from './routes.ts';
import { type RunOptions, type RunResult, runAi } from './run.ts';
import { providerLines } from './status.ts';
import { type StreamOptions, type StreamResult, streamAi } from './stream.ts';

/** The `ai` feature, configured by the product: classes, starting profiles, prices, fixtures. */
export function aiModule(config: AiConfig): ModuleManifest {
  const manifest = defineModule({
    key: 'ai',
    description:
      'Every AI call by purpose, never by provider: versioned profiles choose the runtime and one to three candidate models, chosen by policy with hand-over; purpose classes limit which providers see which data; one log of every call with its cost.',
    entities: [AiProfile, AiCall],
    migrations,
    routes,
    jobs: [{ name: REPLAY_JOB, run: runReplay }],
    catalog: { en, es },
    // Operations › Status's AI lines.
    contributes: [...aiPrivacy, providerStatus.add(providerLines)],
  });
  setAiConfig(manifest, config);
  return manifest;
}

/** Run an AI purpose: `await ai.run(ctx, { purpose: 'reports.weekly', input })`. */
export async function run<T = unknown>(ctx: Ctx, options: RunOptions): Promise<RunResult<T>> {
  return runAi<T>(ctx, aiConfig(ctx.app), options);
}

/** Stream an AI purpose, with tools: `await ai.stream(ctx, { purpose, input, tools, onText, signal })`. */
export async function stream(ctx: Ctx, options: StreamOptions): Promise<StreamResult> {
  return streamAi(ctx, aiConfig(ctx.app), options);
}

/** The bare manifest, for migration tooling. */
export default aiModule({ classes: {}, profiles: {} });
