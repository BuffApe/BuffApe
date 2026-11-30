// The `research` tool's live check on Vertex AI (outside `pnpm verify`; it costs a fraction of a
// cent):
//   APE_ALLOW_LIVE_AI=1 pnpm exec tsx scripts/live-ai/research.ts
// Vertex AI's settings come from the environment, or from the env file `APE_LIVE_ENV_FILE` names
// (default apps/playground/.env), of which only GOOGLE_APPLICATION_CREDENTIALS, GOOGLE_VERTEX_PROJECT,
// GOOGLE_VERTEX_LOCATION and GOOGLE_VERTEX_API_KEY are read. One `ai.run` of a research purpose
// through the `ai` module, on a throwaway database; prints the row (the model that served, tokens,
// cost, time), the answer and the pages it cites, and exits 1 unless it is ok and cites a page.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { AiCall, aiModule, run } from '../../packages/modules/src/ai/index.ts';
import { defineModule } from '../../packages/server/src/index.ts';
import { createTestApp } from '../../packages/server/src/testing.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

// A pinned model the catalog lists with search (ai/models.ts).
const MODEL = 'gemini-3.6-flash';

const VERTEX_VARS = [
  'GOOGLE_APPLICATION_CREDENTIALS',
  'GOOGLE_VERTEX_PROJECT',
  'GOOGLE_VERTEX_LOCATION',
  'GOOGLE_VERTEX_API_KEY',
] as const;

const live = defineModule({
  key: 'live',
  description: 'The research live check.',
  purposes: [
    {
      key: 'live.research',
      class: 'authoring',
      kind: 'call',
      research: true,
      instructions: {
        v1: 'Search the web, then answer the question in two short sentences, naming your source.',
      },
    },
  ],
});

const ai = aiModule({
  classes: { authoring: { providers: ['google-vertex'] } },
  profiles: {
    'live.research': {
      runtime: 'direct',
      candidates: [{ provider: 'google-vertex', model: MODEL }],
      instructions: 'v1',
      limits: { maxOutputTokens: 1000, timeoutMs: 60_000, reasoning: 'minimal' },
    },
  },
});

/** Vertex AI's settings: the environment's, else the env file's. Nothing else is read from it. */
function vertexEnv(): Record<string, string> {
  const file = process.env.APE_LIVE_ENV_FILE ?? join(root, 'apps', 'playground', '.env');
  const fromFile = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
  const env: Record<string, string> = {};
  for (const name of VERTEX_VARS) {
    const value = process.env[name] ?? fromFile[name];
    if (value) env[name] = value;
  }
  // The AI SDK's Google auth reads the key file's path from the process environment.
  if (env.GOOGLE_APPLICATION_CREDENTIALS) {
    process.env.GOOGLE_APPLICATION_CREDENTIALS = env.GOOGLE_APPLICATION_CREDENTIALS;
  }
  return env;
}

async function main(): Promise<number> {
  // The flag comes from the command line, never from a file.
  if (process.env.APE_ALLOW_LIVE_AI !== '1') {
    console.error('A live check calls Vertex AI and costs money: run it with APE_ALLOW_LIVE_AI=1');
    return 1;
  }
  const t = await createTestApp({
    modules: [ai, live],
    env: { APE_AI_MODE: 'live', APE_ALLOW_LIVE_AI: '1', ...vertexEnv() },
  });
  try {
    const question = { question: 'What is the tallest mountain in Africa, and how tall is it?' };
    const answer = await run<string>(t.app.ctx(), { purpose: 'live.research', input: question });
    const row = await t.app.orm.em.fork().findOneOrFail(AiCall, { id: answer.callId });
    const pages = (row.steps ?? []).flatMap((s) => s.sources ?? []);
    console.log(
      `run: ${row.status}, ${row.provider} ${row.model}, ${row.tokensIn} in / ${row.tokensOut} out, ${Number(row.costMicroUsd)} micro-USD, ${row.latencyMs} ms`,
    );
    console.log(`answer: ${JSON.stringify(answer.output)}`);
    for (const page of pages) console.log(`cites: ${page.title ?? '(no title)'} ${page.url}`);
    return row.status === 'ok' && pages.length > 0 ? 0 : 1;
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
