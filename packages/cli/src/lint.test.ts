import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkSecrets } from './commands/check-secrets.ts';
import { checkSkills } from './commands/check-skills.ts';
import { LINT_CHECKS, type LintCheck, lint } from './commands/lint.ts';
import { size } from './commands/size.ts';

const made: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** What a run prints, error lines marked, and the exit code it leaves. */
async function captured(work: () => Promise<unknown> | unknown) {
  const lines: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((line) => lines.push(String(line)));
  vi.spyOn(console, 'error').mockImplementation((line) => lines.push(`! ${String(line)}`));
  process.exitCode = undefined;
  await work();
  const code = Number(process.exitCode ?? 0);
  vi.restoreAllMocks();
  process.exitCode = undefined;
  return { lines, code };
}

const passing = (name: string, ran: string[]): LintCheck => ({
  name,
  run: () => {
    ran.push(name);
    console.log(`${name} fine`);
  },
});

describe('ape lint', () => {
  it('runs the six checks of the starter’s old lint, in its order', () => {
    expect(LINT_CHECKS.map((check) => check.name)).toEqual([
      'ape size',
      'ape design check',
      'ape check boundaries',
      'ape check secrets',
      'ape check skills',
      'ape agents check',
    ]);
  });

  it('exits 0 when every check passes', async () => {
    const ran: string[] = [];
    const { code } = await captured(() => lint([passing('a', ran), passing('b', ran)]));
    expect(code).toBe(0);
    expect(ran).toEqual(['a', 'b']);
  });

  it('runs every check after one fails, and exits with the first failing code', async () => {
    const ran: string[] = [];
    const failing = (name: string, exit: number): LintCheck => ({
      name,
      run: () => {
        ran.push(name);
        console.error(`${name} broken`);
        process.exitCode = exit;
      },
    });
    const thrown: LintCheck = {
      name: 'thrown',
      run: async () => {
        ran.push('thrown');
        throw new Error('no list in buffcore.config.ts');
      },
    };
    const { lines, code } = await captured(() =>
      lint([passing('a', ran), failing('b', 2), thrown, failing('c', 1), passing('d', ran)]),
    );
    expect(ran).toEqual(['a', 'b', 'thrown', 'c', 'd']);
    expect(code).toBe(2);
    expect(lines).toEqual([
      'a fine',
      '! b broken',
      '! no list in buffcore.config.ts',
      '! c broken',
      'd fine',
    ]);
  });

  it('gives a thrown error the code `ape` gives it alone', async () => {
    const two = Object.assign(new Error('could not run'), { exitCode: 2 });
    const { code } = await captured(() => lint([{ name: 'x', run: () => Promise.reject(two) }]));
    expect(code).toBe(2);
  });

  it('prints what each check prints alone, and fails as they fail', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ape-lint-'));
    made.push(dir);
    execFileSync('git', ['init', '-q'], { cwd: dir });
    writeFileSync(join(dir, 'big.ts'), 'export const x = 1;\n'.repeat(301));
    // Split, so this file holds no key block for the repository's own checks to find.
    writeFileSync(join(dir, 'key.pem'), ['-----BEGIN ', 'PRIVATE KEY-----\nabc\n'].join(''));
    const alone = [() => size(dir), () => checkSkills(dir), () => checkSecrets(dir)];
    const separate = [];
    for (const run of alone) separate.push(await captured(run));
    expect(separate.map((result) => result.code)).toEqual([1, 0, 1]);
    const together = await captured(() =>
      lint(alone.map((run, index) => ({ name: String(index), run }))),
    );
    expect(together.lines).toEqual(separate.flatMap((result) => result.lines));
    expect(together.code).toBe(1);
  });
});
