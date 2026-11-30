import type { Check } from './change.ts';
import type { Change } from './change-file.ts';
import { checkMark } from './change-merge-log.ts';
import { commandEnvironment } from './ui/command-environment.ts';
import { deferredCheck } from './ui/deferred-checks.ts';
import { Tail } from './ui/runner.ts';
import { shellCheck } from './ui/shell-check.ts';

/** Keep each declared command and its conditional suffix; only snapshots wait for main. */
export async function runChecks(
  change: Change,
  root: string,
  json: boolean,
  scope = commandEnvironment(root),
): Promise<Check[]> {
  const checks: Check[] = [];
  for (const command of change.doneWhen) {
    const split = scope.linked ? deferredCheck(command) : { before: command };
    if (split.before) {
      const header = scope.redact(`$ ${split.before}`);
      if (!json) console.log(`\n${header}`);
      // On stderr, so the JSON stays alone: a refused merge cuts one check's output out by it.
      else process.stderr.write(`\n${checkMark(checks.length)} ${header}\n`);
      const tail = new Tail();
      const started = Date.now();
      const { code: exitCode, signal } = await shellCheck(
        split.before,
        root,
        scope,
        json,
        (chunk) => tail.add(chunk),
      );
      checks.push({
        command: split.before,
        ok: exitCode === 0,
        exitCode,
        // Only a check a signal stopped (a person, out of memory) carries the signal and how long it ran.
        ...(signal ? { signal, seconds: Math.round((Date.now() - started) / 1000) } : {}),
        ...(exitCode !== 0 ? { output: tail.toString() } : {}),
      });
    }
    if (split.after)
      checks.push({ command: split.after, ok: false, exitCode: null, afterMerge: true });
  }
  return checks;
}
