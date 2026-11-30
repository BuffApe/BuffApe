// v0.4's exit gate in the playground (outside `pnpm verify`): `pnpm exec tsx scripts/gate-v04/run.ts`.
// The playground as it ships, in fixture mode, on a throwaway database with a worker beside it,
// driven through the console's routes as the Owner:
//   1. a tip run on the worker: code checks and AI QA, one tip regenerated, one flagged;
//   2. the QA agent's runs in AI › Calls with their steps and cost;
//   3. the QA report; 4. one tip sent back; 5. approve and publish, provenance;
//   6. the set translated into Spanish, reaching review;
//   7. notes.title chooses the cheapest of three candidates and hands over when one fails;
//   8. a candidate its class doesn't clear can't be published;
//   9. notes.title switched to OpenAI after a replay comparison, published, rolled back;
//  10. AI › Usage and costs by purpose, provider and model;
//  11. live: one OpenAI call and one Claude Agent SDK run, only with APE_ALLOW_LIVE_AI=1 and keys.
// Prints what each step measured; exits 1 if any step failed (a skipped live step doesn't).
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as content from './content.ts';
import { live } from './live.ts';
import * as models from './models.ts';
import type { Result } from './result.ts';
import { type Stack, startStack } from './stack.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const results: Record<string, Result> = {};

/** Runs one step, keeping its result; a step that throws fails with its message. */
async function step(name: string, run: () => Promise<Result> | Result) {
  const started = Date.now();
  try {
    results[name] = await run();
  } catch (error) {
    results[name] = { measured: {}, failed: [`threw: ${(error as Error).message.slice(0, 500)}`] };
  }
  const { measured, failed, skipped } = results[name];
  const ran = Object.keys(measured).length > 0;
  measured.seconds = Math.round((Date.now() - started) / 100) / 10;
  const said = failed.length ? `FAILED (${failed.join('; ')})` : ran ? 'passed' : 'skipped';
  console.log(`${name}: ${said}${skipped ? ` (${skipped})` : ''}`);
}

async function contentSteps(s: Stack) {
  let run: content.Run | undefined;
  await step('1 a tip run on the worker', async () => {
    const r = await content.generate(s);
    run = r.run;
    return r;
  });
  if (!run) return;
  const made = run;
  await step('2 QA in AI › Calls', () => content.qaCalls(s, made));
  await step('3 the QA report', () => content.qaReport(s, made));
  await step('4 one tip sent back', () => content.sendBack(s, made));
  await step('5 approve, publish, provenance', () => content.publishAndProvenance(s, made));
  await step('6 the Spanish set', () => content.translate(s, made));
}

async function main() {
  const s = await startStack();
  try {
    await contentSteps(s);
    await step('7 cheapest and hand-over', () => models.cheapestAndHandOver(s));
    await step('8 an uncleared candidate refused', () => models.unclearedRefused(s));
    await step('9 switch notes.title and roll back', () => models.switchAndRollBack(s));
    await step('10 Usage and costs', () => models.usage(s));
    if (s.failures.length > 0) {
      results.worker = { measured: {}, failed: s.failures.map((f) => `a job failed: ${f}`) };
    }
  } finally {
    await s.stop();
  }
  await step('11 live', () => live(root));
  console.log(JSON.stringify(results, null, 2));
  const failed = Object.values(results).some((r) => r.failed.length > 0);
  const liveSkipped = results['11 live']?.skipped;
  console.log(
    failed
      ? 'v0.4 gate: FAILED'
      : `v0.4 gate: every step passed${liveSkipped ? ` (live: ${liveSkipped})` : ''}`,
  );
  process.exitCode = failed ? 1 : 0;
}

await main();
