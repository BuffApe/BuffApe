import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { SafeDiagnostics } from '@buffcore/contracts/workbench';
import { expect, expectTypeOf, it } from 'vitest';
import type { DiagnosticRun } from './commands/ui/snapshot-diagnostics.ts';
import { snapshotFailure } from './commands/ui/snapshot-problems.ts';
import { builderKeys } from './test/snapshot-boundary-keys.ts';

const root = resolve('../..');
const boundary = [
  'packages/cli/src/commands/ui/post-merge.ts',
  'packages/cli/src/commands/ui/release-fact.ts',
  'packages/cli/src/commands/ui/prototype-snapshot.ts',
  'packages/cli/src/commands/ui/prototype-snapshot-session.ts',
  'packages/cli/src/commands/ui/server-core.ts',
  'packages/cli/src/commands/ui/studio-state.ts',
  'packages/cli/src/commands/ui/places-change.ts',
  'packages/cli/src/commands/ui/places-change-approval.ts',
  'packages/cli/src/commands/ui/run-route.ts',
  'packages/cli/src/commands/ui/merge-route.ts',
  'packages/cli/src/commands/ui/merge-check.ts',
  'packages/cli/src/commands/ui/autopilot.ts',
  'packages/cli/src/commands/ui/autopilot-loop.ts',
  'packages/cli/src/commands/ui/autopilot-merge.ts',
  'packages/cli/src/commands/ui/snapshot-refusal.ts',
  'packages/cli/src/commands/ui/snapshot-progress.ts',
];
const grep = (pattern: string, files: string[]) =>
  spawnSync('git', ['grep', '--no-index', '-n', '-E', pattern, '--', ...files], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  });

it('state, route and saved-message producers have no raw diagnostic fields or callbacks', () => {
  const result = grep(
    '\\b(stdout|stderr|output|detail|raw|rawOutput|rawText|diagnosticText)[[:space:]]*\\??[[:space:]]*:[[:space:]]*(string|unknown|any)\\b|watchCommand|sanitizeRuns|sanitizeSnapshotRefusal',
    boundary,
  );
  expect(result.status, result.stderr).toBe(1);
  expect(result.stdout).toBe('');
});

it('the raw capture primitive has only its explicit general-command and capture importers', () => {
  const result = grep('from .*command-output', ['packages/cli/src/commands']);
  expect(result.status, result.stderr).toBe(0);
  const files = [
    ...new Set(
      result.stdout
        .trim()
        .split('\n')
        .map((line) => line.split(':')[0]),
    ),
  ].sort();
  expect(files).toEqual([
    'packages/cli/src/commands/ui/runner.ts',
    'packages/cli/src/commands/ui/snapshot-diagnostics.ts',
  ]);
  // Runner must dispatch diagnostic ids before any general-command environment/launch/callback.
  const runner = readFileSync(resolve(root, 'packages/cli/src/commands/ui/runner.ts'), 'utf8');
  expect(runner.indexOf('if (snapshotRun(id, spec))')).toBeLessThan(
    runner.indexOf('scope = checkScope'),
  );
  expect(runner).toMatch(/launchSnapshot[\s\S]*?return true;[\s\S]*?scope = checkScope/);
});

type FreeStringKeys<T> = {
  [K in keyof T]-?: string extends NonNullable<T[K]> ? K : never;
}[keyof T];
it('SafeDiagnostics has no free diagnostic string and captured runs reject raw output', () => {
  expectTypeOf<FreeStringKeys<SafeDiagnostics>>().toEqualTypeOf<never>();
  expectTypeOf<NonNullable<DiagnosticRun['output']>>().toEqualTypeOf<never>();
  expectTypeOf<FreeStringKeys<DiagnosticRun>>().toEqualTypeOf<never>();
  const diagnostics = snapshotFailure('');
  // @ts-expect-error Captured runs cannot grow a process-output field.
  const raw: DiagnosticRun = { state: 'failed', diagnostics, output: 'private' };
  expect(raw.diagnostics).toEqual({ findings: [], total: 0, sentence: 'ui.snapshot.failed.empty' });
});

it('closed recursive key census covers every producer response, state and message object', () => {
  const allowed = JSON.parse(
    readFileSync(new URL('./test/snapshot-boundary-keys.json', import.meta.url), 'utf8'),
  );
  // Includes every key, not just a deny-list: rawOutput (or any new name) is a closed-object failure.
  expect(builderKeys(root)).toEqual(allowed);
  // 0.7 s alone; 5.5 s inside the full suite on a busy four-core machine, past vitest's 5 s default.
}, 60_000);
