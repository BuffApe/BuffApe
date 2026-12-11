import cp, { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { autoChoiceFacts } from './commands/ui/autopilot-facts.ts';
import { recordKnown } from './commands/ui/autopilot-records.ts';
import { warmGitSafety } from './test/git-warm.ts';

// The refresh reads the record's place without blocking: no synchronous Git while it is unknown.
const patched = cp as unknown as Record<string, (...args: unknown[]) => unknown>;
const names = ['spawnSync', 'execFileSync', 'execSync'];
const originals = names.map((name) => patched[name]);
const dirs: string[] = [];

// git-safety's one-time probes run before any count: the product makes them once per process.
beforeAll(warmGitSafety);

function countSync() {
  const calls: string[] = [];
  names.forEach((name, i) => {
    patched[name] = (...args: unknown[]) => {
      calls.push(name);
      return (originals[i] as (...a: unknown[]) => unknown)(...args);
    };
  });
  syncBuiltinESMExports();
  return calls;
}

afterEach(() => {
  names.forEach((name, i) => {
    patched[name] = originals[i] as (...args: unknown[]) => unknown;
  });
  syncBuiltinESMExports();
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const folder = (git: boolean) => {
  const dir = mkdtempSync(join(tmpdir(), 'ape-facts-record-'));
  dirs.push(dir);
  if (git) execFileSync('git', ['init', '-q'], { cwd: dir });
  return dir;
};

it('reads the record place asynchronously first: no synchronous Git, then the choices', async () => {
  const dir = folder(true);
  const calls = countSync();
  expect(recordKnown(dir)).toBe(false);
  expect(await autoChoiceFacts(dir)).toEqual([]);
  expect(recordKnown(dir)).toBe(true);
  expect(calls).toEqual([]);
});

it('shows no choices, and starts no synchronous Git, when the place cannot be read', async () => {
  const dir = folder(false);
  const calls = countSync();
  expect(await autoChoiceFacts(dir)).toBeUndefined();
  expect(recordKnown(dir)).toBe(false);
  expect(calls).toEqual([]);
});
