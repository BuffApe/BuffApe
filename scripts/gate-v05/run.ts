// v0.5's exit gate in the playground (outside `pnpm verify`): `pnpm exec tsx scripts/gate-v05/run.ts`.
// The playground as it ships (every v0.5 feature on, no service on), in fixture mode, on a
// throwaway database with a worker beside it and a one-minute deletion hold:
//   1. a member adds a managed profile and consents for it (the test method, read in Spanish);
//   2. a pairing code pairs a second browser, which picks the profile and opens the gate;
//   3. a note written there reaches the member by email (the outbox), push (fake push) and in-app,
//      in Spanish;
//   4. with Resend on (played by fakeHttp), a signed delivery event marks an email delivered;
//   5. a made-up Resend key shows only as set and its test fails; off again, email goes to the outbox;
//   6. an image upload is processed, its original deleted, and it goes on a note;
//   7. the account is exported and the ZIP downloaded;
//   8. the account is deleted: gone after the hold, events and AI cost rows kept under an anonymous ID.
// The phone check (push on a real Android phone) waits for Firebase in Services (Q1).
// Prints what each step measured; exits 1 if any step failed.
import * as data from './data.ts';
import * as family from './family.ts';
import * as messages from './messages.ts';
import type { Result } from './result.ts';
import { type Stack, startStack } from './stack.ts';

const results: Record<string, Result> = {};

/** Runs one step, keeping its result; a step that throws fails with its message. */
async function step(name: string, run: () => Promise<Result>) {
  const started = Date.now();
  try {
    results[name] = await run();
  } catch (error) {
    results[name] = { measured: {}, failed: [`threw: ${(error as Error).message.slice(0, 500)}`] };
  }
  const { measured, failed } = results[name];
  measured.seconds = Math.round((Date.now() - started) / 100) / 10;
  console.log(`${name}: ${failed.length ? `FAILED (${failed.join('; ')})` : 'passed'}`);
}

/** Steps 3 to 8 need the device from step 2; without it they fail, saying so. */
const needs = (what: string) => ({ measured: {}, failed: [`no ${what} from the steps before`] });

async function steps(s: Stack) {
  let profileId: string | undefined;
  let secret: string | undefined;
  await step('1 a profile and its consent, in Spanish', async () => {
    const r = await family.profileAndConsent(s);
    profileId = r.profileId;
    return { measured: r.measured, failed: r.failed };
  });
  await step('2 a paired device, its picker and the gate', async () => {
    if (!profileId) return needs('profile');
    const r = await family.pairAndGate(s, profileId);
    // The grant's secret stays out of the output.
    secret = r.secret;
    return { measured: r.measured, failed: r.failed };
  });
  const device = profileId && secret ? { profileId, secret } : undefined;
  const withDevice = (run: (d: family.Family) => Promise<Result>) => () =>
    device ? run(device) : Promise.resolve(needs('device'));
  await step(
    '3 email, push and in-app, in Spanish',
    withDevice((d) => messages.threeChannels(s, d)),
  );
  await step(
    '4 a signed delivery event',
    withDevice((d) => messages.deliveryEvent(s, d)),
  );
  await step(
    '5 a made-up Resend key, then the outbox',
    withDevice((d) => messages.madeUpKey(s, d)),
  );
  await step('6 an image upload, processed', () => data.upload(s));
  await step('7 export and download', () => data.exportAccount(s));
  await step(
    '8 delete after the hold',
    withDevice((d) => data.deleteAccount(s, d)),
  );
}

async function main() {
  const s = await startStack();
  try {
    await steps(s);
    if (s.failures.length > 0) {
      results.worker = { measured: {}, failed: s.failures.map((f) => `a job failed: ${f}`) };
    }
  } finally {
    await s.stop();
  }
  console.log(JSON.stringify(results, null, 2));
  const failed = Object.values(results).some((r) => r.failed.length > 0);
  console.log(failed ? 'v0.5 gate: FAILED' : 'v0.5 gate: every step passed');
  process.exitCode = failed ? 1 : 0;
}

await main();
