// v0.3's exit gate in the playground (outside `pnpm verify`): `pnpm exec tsx scripts/gate-v03/run.ts`.
// Notes' "Suggest a title" in Chrome, signed in as the seeded member:
//   1. a typed note's title streams back over the live session;
//   2. `notes.title` switched off: the plain title comes back, and the page says so;
//   3. the streamed call with its tool step and cost in AI › Calls, under its session;
//   4. a dropped socket: the missed title resent once, nothing doubled.
// A throwaway database, ports 4384–4389. `--steps=3,4` runs only those (3 needs 1). Prints what it
// measured.
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser } from 'playwright-core';
import { startStack } from './stack.ts';
import { dropped, inAiCalls, type Result, streamed } from './steps.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const results: Record<string, Result> = {};

const only = process.argv
  .find((a) => a.startsWith('--steps='))
  ?.slice(8)
  .split(',');

/** Runs one step, keeping its result; a step that throws fails with its message. */
async function step(name: string, run: () => Promise<Result>) {
  if (only && !only.some((n) => name.split(' ')[0]?.split('+').includes(n))) return;
  const started = Date.now();
  try {
    results[name] = await run();
  } catch (error) {
    results[name] = { measured: {}, failed: [`threw: ${(error as Error).message.slice(0, 500)}`] };
  }
  results[name].measured.seconds = Math.round((Date.now() - started) / 1000);
  const { failed } = results[name];
  console.log(`${name}: ${failed.length ? `FAILED (${failed.join('; ')})` : 'passed'}`);
}

/** Playwright's headless Chromium, from the CLI's playwright-core (never the installed Chrome). */
function launchChrome(): Promise<Browser> {
  const cli = createRequire(join(root, 'packages', 'cli', 'package.json'));
  const { chromium } = cli('playwright-core') as typeof import('playwright-core');
  return chromium.launch({ headless: true });
}

async function main() {
  const stack = await startStack(root);
  try {
    const browser = await launchChrome();
    try {
      let sessionId: string | undefined;
      await step('1+2 the streamed title, then the switch', async () => {
        const r = await streamed(browser, stack);
        sessionId = r.sessionId;
        return r;
      });
      await step('3 AI › Calls', () =>
        sessionId
          ? inAiCalls(browser, stack, sessionId)
          : Promise.resolve({ measured: {}, failed: ['no session from step 1'] }),
      );
      await step('4 a dropped socket', () => dropped(browser, stack));
    } finally {
      await browser.close();
    }
  } finally {
    await stack.stop();
  }
  console.log(JSON.stringify(results, null, 2));
  const failed = Object.values(results).some((r) => r.failed.length > 0);
  console.log(failed ? 'v0.3 gate: FAILED' : 'v0.3 gate: every step passed');
  process.exitCode = failed ? 1 : 0;
}

await main();
