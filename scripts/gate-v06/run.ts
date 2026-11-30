// v0.6's exit gate in the playground (outside `pnpm verify`): `pnpm exec tsx scripts/gate-v06/run.ts`.
// The playground as it ships (every v0.6 feature on), in fixture mode, on a throwaway database,
// listening on a free port, with a worker beside it:
//   1. a note with the test phrase raises a high flag in Safety that pages the Owner, who reads it
//      and resolves it with a note; the audit shows the reads and the decision;
//   2. a member's "Report a problem" gets a drafted reply the Owner edits and sends from AI drafts,
//      in the member's language, the approval audited;
//   3. an MCP client signed in with OAuth as the Owner sees only offered tools, reads the inbox,
//      and asks to pause a profile and to remove a note: each waits until approved, then the
//      profile's device is refused and the note gone;
//   4. the AI SDK's OpenAI client, with a gateway key, streams a completion and gets a tool call;
//      a model the class doesn't clear is refused; the calls show under the key;
//   5. a backup and its restore test (pg_dump in Docker) show in Status;
//   6. with `apps` off the app gets the maintenance notice in each language; the console works;
//   7. a seeded week shows in Analytics and in the weekly summary, emailed to the Owner;
//   8. missing Spanish strings are drafted, approved, pulled, and `ape i18n check` passes;
//   9. a stopped worker is Down in Status;
//  10. a member resets their password with an emailed code.
// Before it: a profile and its consent, and a paired device (v0.5's steps), for step 3.
// Prints what each step measured; exits 1 if any step failed. Name step numbers to run only those.
import { fileURLToPath } from 'node:url';
import * as family from '../gate-v05/family.ts';
import type { Result } from '../gate-v05/result.ts';
import { passwordReset } from './account.ts';
import { gateway } from './gateway.ts';
import { translate, week } from './insight.ts';
import { mcp } from './mcp.ts';
import { backups, maintenance, workerDown } from './operations.ts';
import { flagToDecision } from './safety.ts';
import { type Stack, startStack } from './stack.ts';
import { reportToReply } from './support.ts';

// The API's folder, as `ape dev` runs it: the playbooks are read from `playbooks/` here.
process.chdir(fileURLToPath(new URL('../../apps/playground', import.meta.url)));

const results: Record<string, Result> = {};
/** Steps named on the command line (their numbers) run alone: `run.ts 5 6`. Default: all. */
const only = process.argv.slice(2);

/** Runs one step, keeping its result; a step that throws fails with its message. */
async function step(name: string, run: () => Promise<Result>) {
  if (only.length && !only.includes(name.split(' ')[0] as string)) return;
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

async function steps(s: Stack) {
  await step('1 a flag pages the Owner, who resolves it', () => flagToDecision(s));
  await step('2 a report gets a drafted reply, edited and sent', () => reportToReply(s));
  let device: family.Family | undefined;
  await step('0 a profile on a paired device (for 3)', async () => {
    const made = await family.profileAndConsent(s as never);
    const paired = made.profileId ? await family.pairAndGate(s as never, made.profileId) : made;
    const secret = 'secret' in paired ? paired.secret : undefined;
    if (made.profileId && secret) device = { profileId: made.profileId, secret };
    return { measured: {}, failed: [...made.failed, ...paired.failed] };
  });
  await step('3 an MCP client as the Owner', () =>
    device ? mcp(s, device) : Promise.resolve({ measured: {}, failed: ['no device from step 0'] }),
  );
  await step('4 the AI gateway answers a gateway key', () => gateway(s));
  await step('5 a backup and its restore test in Status', () => backups(s));
  await step('6 maintenance mode and back', () => maintenance(s));
  await step('7 Analytics and the weekly summary', () => week(s));
  await step('8 Spanish strings drafted, approved, pulled', () => translate(s));
  await step('9 a stopped worker is Down', () => workerDown(s));
  await step('10 a password reset by emailed code', () => passwordReset(s));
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
  console.log(failed ? 'v0.6 gate: FAILED' : 'v0.6 gate: every step passed');
  process.exitCode = failed ? 1 : 0;
}

await main();
