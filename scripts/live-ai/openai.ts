// The OpenAI provider's live check (outside `pnpm verify`; it costs a fraction of a cent):
//   APE_ALLOW_LIVE_AI=1 pnpm exec tsx scripts/live-ai/openai.ts
// OPENAI_API_KEY comes from the environment or apps/playground/.env. One `ai.run` and one
// `ai.stream` through the `ai` module, on a throwaway database; prints each call's row (the model
// that served, tokens, cost, time) and exits 1 unless both are ok with a cost.
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AiCall, aiModule, run, stream } from '../../packages/modules/src/ai/index.ts';
import { defineModule } from '../../packages/server/src/index.ts';
import { createTestApp } from '../../packages/server/src/testing.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

// A pinned model; its price comes from BuffCore's model catalog (ai/models.ts).
const MODEL = 'gpt-5-mini-2025-08-07';

const live = defineModule({
  key: 'live',
  description: 'The OpenAI live check.',
  purposes: [
    {
      key: 'live.hello',
      class: 'authoring',
      kind: 'call',
      instructions: { v1: 'Answer in one short, friendly sentence about the topic.' },
    },
  ],
});

const ai = aiModule({
  classes: { authoring: { providers: ['openai'] } },
  profiles: {
    'live.hello': {
      runtime: 'direct',
      candidates: [{ provider: 'openai', model: MODEL }],
      instructions: 'v1',
      limits: { maxOutputTokens: 400, timeoutMs: 30_000, reasoning: 'minimal' },
    },
  },
});

async function main(): Promise<number> {
  // The flag comes from the command line, never from a file.
  if (process.env.APE_ALLOW_LIVE_AI !== '1') {
    console.error('A live check calls OpenAI and costs money: run it with APE_ALLOW_LIVE_AI=1');
    return 1;
  }
  const envFile = join(root, 'apps', 'playground', '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: run by hand, never as a turbo task
  const key = process.env.OPENAI_API_KEY;
  const t = await createTestApp({
    modules: [ai, live],
    env: { APE_AI_MODE: 'live', APE_ALLOW_LIVE_AI: '1', ...(key ? { OPENAI_API_KEY: key } : {}) },
  });
  try {
    const ctx = t.app.ctx();
    const ran = await run<string>(ctx, { purpose: 'live.hello', input: { topic: 'mornings' } });
    const streamed = await stream(ctx, { purpose: 'live.hello', input: { topic: 'evenings' } });
    let failed = false;
    for (const [how, callId, text] of [
      ['run', ran.callId, ran.output],
      ['stream', streamed.callId, streamed.text],
    ] as const) {
      const row = await t.app.orm.em.fork().findOneOrFail(AiCall, { id: callId });
      const cost = Number(row.costMicroUsd);
      console.log(
        `${how}: ${row.status}, ${row.provider} ${row.model}, ${row.tokensIn} in / ${row.tokensOut} out, ${cost} micro-USD, ${row.latencyMs} ms: ${JSON.stringify(text)}`,
      );
      if (row.status !== 'ok' || cost <= 0) failed = true;
    }
    return failed ? 1 : 0;
  } finally {
    await t.close();
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
