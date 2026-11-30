import { rmSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runChecks } from './commands/change-checks.ts';
import { readChanges } from './commands/change-file.ts';
import { t } from './commands/change-merge.en.ts';
import { checkFailure, failedChecks } from './commands/change-merge-failure.ts';
import { commandEnvironment } from './commands/ui/command-environment.ts';
import { shellCheck, shellEnd } from './commands/ui/shell-check.ts';
import { captureMergeCheck } from './commands/ui/snapshot-diagnostics.ts';
import { snapshotRedactor, snapshotTextRedactor } from './commands/ui/snapshot-redaction.ts';
import { child, product, put, roots, sentinel } from './test/change-environment-fixture.ts';

const posix = process.platform !== 'win32';
const redact = snapshotRedactor([]);
const tailRedact = snapshotTextRedactor([]);
const env = { ...process.env };

beforeEach(() => {
  delete process.env.LC_ALL;
  delete process.env.LC_MESSAGES;
  process.env.LANG = 'en_US.UTF-8';
});
afterEach(() => {
  vi.useRealTimers();
  process.env = { ...env };
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const failing = (check: Record<string, unknown>) => ({ ok: false, checks: [check] });
const detail = (
  json: Record<string, unknown> | null,
  ended?: { signal: unknown; seconds: number },
) => {
  const failure = checkFailure('/p', json, 'stderr text', redact, tailRedact, ended);
  return { failure, text: failedChecks('before', failure).detail };
};
const KILL = "process.kill(process.pid, 'SIGKILL'); setTimeout(() => {}, 10000);";

describe('a check stopped by a signal', () => {
  it.skipIf(!posix)('shellCheck gives the signal that stopped the command', async () => {
    const { root } = product();
    put(root, 'kill.cjs', KILL);
    const answer = await shellCheck('node kill.cjs', root, commandEnvironment(root), true);
    expect(answer).toEqual({ code: null, signal: 'SIGKILL' });
  });

  it('shellCheck gives the exit code and no signal for an ordinary end', async () => {
    const { root } = product();
    put(root, 'three.cjs', 'process.exit(3);');
    const answer = await shellCheck('node three.cjs', root, commandEnvironment(root), true);
    expect(answer).toEqual({ code: 3, signal: null });
  });

  it('a shell that reports 128+n for a killed child reads as that signal; a plain code stays a code', () => {
    expect(shellEnd(137, null)).toEqual({ code: null, signal: 'SIGKILL' });
    expect(shellEnd(143, null)).toEqual({ code: null, signal: 'SIGTERM' });
    expect(shellEnd(3, null)).toEqual({ code: 3, signal: null });
    expect(shellEnd(0, null)).toEqual({ code: 0, signal: null });
    expect(shellEnd(128, null)).toEqual({ code: 128, signal: null });
    expect(shellEnd(130 + 100, null)).toEqual({ code: 230, signal: null });
    expect(shellEnd(null, 'SIGTERM')).toEqual({ code: null, signal: 'SIGTERM' });
    expect(shellEnd(137, 'SIGTERM')).toEqual({ code: 137, signal: 'SIGTERM' });
  });

  it.skipIf(!posix)(
    'shellCheck reads a command that exits 137 as killed, and exit 3 as a code',
    async () => {
      const { root } = product();
      const scope = commandEnvironment(root);
      expect(await shellCheck('exit 137', root, scope, true)).toEqual({
        code: null,
        signal: 'SIGKILL',
      });
      expect(await shellCheck('exit 3', root, scope, true)).toEqual({ code: 3, signal: null });
    },
  );

  it('runChecks writes the signal and seconds only when one stopped the command', async () => {
    const { root, tree } = product();
    put(root, 'three.cjs', 'process.exit(3);');
    put(root, 'kill.cjs', KILL);
    const change = (await readChanges(tree)).changes[0];
    if (!change) throw new Error('fixture');
    change.doneWhen = posix ? ['node three.cjs', 'node kill.cjs'] : ['node three.cjs'];
    const checks = await runChecks(change, root, true);
    expect(checks[0]).toMatchObject({ ok: false, exitCode: 3 });
    expect(checks[0]).not.toHaveProperty('signal');
    expect(checks[0]).not.toHaveProperty('seconds');
    if (posix)
      expect(checks[1]).toMatchObject({
        exitCode: null,
        signal: 'SIGKILL',
        seconds: expect.any(Number),
      });
    expect(JSON.stringify(checks)).not.toContain(sentinel);
  }, 30_000);
});

describe('the sentence for a check that was stopped', () => {
  const base = { command: 'pnpm test', exitCode: null, output: 'last line' };
  it('names the check, the signal and whole minutes (0, 1, 18)', () => {
    const at = (seconds: number) => detail(failing({ ...base, signal: 'SIGKILL', seconds })).text;
    expect(at(0)).toContain(
      'The failing check: pnpm test was stopped (SIGKILL) after less than a minute.',
    );
    expect(at(59)).toContain('after less than a minute.');
    expect(at(60)).toContain('(SIGKILL) after 1 minute.');
    expect(at(18 * 60 + 40)).toContain('(SIGKILL) after 18 minutes.');
    const { failure } = detail(failing({ ...base, signal: 'SIGKILL', seconds: 1080 }));
    expect(failure).toMatchObject({
      kind: 'check',
      signal: 'SIGKILL',
      seconds: 1080,
      tail: 'last line',
    });
  });

  it('is in Spanish too', () => {
    process.env.LANG = 'es_ES.UTF-8';
    const at = (seconds: number) => detail(failing({ ...base, signal: 'SIGTERM', seconds })).text;
    expect(at(0)).toContain('pnpm test se detuvo (SIGTERM) tras menos de un minuto.');
    expect(at(60)).toContain('tras 1 minuto.');
    expect(at(1080)).toContain('tras 18 minutos.');
  });

  it('reads as a plain stop for a signal outside the closed list, never echoing it', () => {
    const { failure, text } = detail(failing({ ...base, signal: 'SIGSECRET-x', seconds: 120 }));
    expect(failure.signal).toBe('other');
    expect(text).toContain('The failing check: pnpm test was stopped after 2 minutes.');
    expect(text).not.toContain('SIGSECRET');
  });

  it('keeps the tail bounded and redacted', () => {
    const lines = Array.from({ length: 100 }, (_, i) => `line ${i}`).join('\n');
    const failure = checkFailure(
      '/p',
      failing({ ...base, signal: 'SIGKILL', seconds: 5, output: `${lines}\nplanted-secret-9` }),
      '',
      redact,
      snapshotTextRedactor(['planted-secret-9']),
    );
    expect(failure.tail.split('\n').length).toBeLessThanOrEqual(30);
    expect(failure.tail).not.toContain('planted-secret-9');
  });

  it('reads as before for a check that ended with a code and no signal', () => {
    const { text, failure } = detail(failing({ ...base, exitCode: 1, seconds: 900 }));
    expect(failure.signal).toBeUndefined();
    expect(text).toContain(t('change.merge.why.check', { name: 'pnpm test', code: 1 }));
    expect(text).not.toContain('stopped');
  });
});

describe('the check command itself stopped by a signal', () => {
  /** The merge's `ape change --check --json` child, ending as the test says. */
  function ended(end: (fake: ReturnType<typeof child>) => void, minutes = 0) {
    vi.useFakeTimers({ toFake: ['Date'] });
    const fake = child();
    const answers: Array<{ ok: boolean; failure?: ReturnType<typeof checkFailure> }> = [];
    captureMergeCheck(
      fake as never,
      { program: 'ape', args: ['change', 'C-001', '--check', '--json'], json: true },
      '/p',
      (ok, _run, _checks, failure) => answers.push({ ok, ...(failure ? { failure } : {}) }),
      [],
    );
    vi.advanceTimersByTime(minutes * 60_000);
    end(fake);
    return answers[0];
  }

  it('says it was stopped, not that it could not start', () => {
    const answer = ended((fake) => fake.emit('close', null, 'SIGKILL'), 18);
    expect(answer?.ok).toBe(false);
    expect(answer?.failure).toMatchObject({ kind: 'check', signal: 'SIGKILL', seconds: 18 * 60 });
    expect(failedChecks('before', answer?.failure).detail).toContain(
      'The checks were stopped (SIGKILL) after 18 minutes.',
    );
  });

  it('is the same sentence in Spanish', () => {
    process.env.LANG = 'es_ES.UTF-8';
    const answer = ended((fake) => fake.emit('close', null, 'SIGKILL'), 1);
    expect(failedChecks('before', answer?.failure).detail).toContain(
      'Las comprobaciones se detuvieron (SIGKILL) tras 1 minuto.',
    );
  });

  it('keeps "could not start" for a child that could not start or ended with a plain code', () => {
    const errored = ended((fake) => fake.emit('error', new Error('spawn failed')));
    expect(errored?.failure?.kind).toBe('start');
    expect(errored?.failure?.signal).toBeUndefined();
    const plain = ended((fake) => fake.emit('close', 137, null));
    expect(plain?.failure?.kind).toBe('start');
    expect(plain?.failure?.signal).toBeUndefined();
  });

  it('lets a failing check in the output answer first', () => {
    const answer = ended((fake) => {
      fake.stdout?.emit('data', JSON.stringify(failing({ command: 'pnpm test', exitCode: 2 })));
      fake.emit('close', null, 'SIGKILL');
    });
    expect(answer?.failure).toMatchObject({ kind: 'check', name: 'pnpm test', exitCode: 2 });
    expect(answer?.failure?.signal).toBeUndefined();
  });
});
