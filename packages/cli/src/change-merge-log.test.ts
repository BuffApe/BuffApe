import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkFailure, failedChecks } from './commands/change-merge-failure.ts';
import { checkSection, mergeLog, mergeLogPath } from './commands/change-merge-log.ts';
import {
  boundedTail,
  LOG_CHARS,
  LOG_LINE,
  LOG_MARGIN,
  redactedLog,
} from './commands/change-merge-redact.ts';
import { turboTasks } from './commands/change-merge-turbo.ts';
import { snapshotRedactor, snapshotTextRedactor } from './commands/ui/snapshot-redaction.ts';

const roots: string[] = [];
const folder = () => {
  const root = mkdtempSync(join(tmpdir(), 'merge-log-'));
  roots.push(root);
  return root;
};
const repository = () => {
  const root = folder();
  execFileSync('git', ['init', '--quiet', '-b', 'main'], { cwd: root });
  return root;
};
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const NL = '\n';
const SECRET = 'hidden-value-123';
const redact = snapshotTextRedactor([SECRET]);
const joined = (...lines: string[]) => lines.join(NL);

/** As turbo 2 prints a run with `--continue`, two tasks failing. */
const TURBO = joined(
  '@scope/a:lint: > @scope/a@0.0.0 lint C:\\p\\packages\\a',
  'b:test: 2 passing',
  '@scope/a#lint:  ERROR  command (C:\\p\\packages\\a) C:\\npm\\pnpm.cmd run lint exited (2)',
  '@scope/a#test:  ERROR  command (C:\\p\\packages\\a) C:\\npm\\pnpm.cmd run test exited (1)',
  '',
  ' Tasks:    1 successful, 3 total',
  'Cached:    0 cached, 3 total',
  '  Time:    1.137s ',
  'Failed:    @scope/a#lint, @scope/a#test',
  '',
  ' ERROR  run failed: command  exited (2)',
);

describe('the failed turbo tasks', () => {
  it('are the ones of the summary, as turbo names them', () => {
    expect(turboTasks(TURBO)).toEqual(['@scope/a#lint', '@scope/a#test']);
    const root = joined(' Tasks:    0 successful, 1 total', 'Failed:    //#lint');
    expect(turboTasks(root)).toEqual(['//#lint']);
  });
  it("are read from turbo's own failure lines when the run was cut short before its summary", () => {
    expect(
      turboTasks(
        joined(
          'web#test:unit:  ERROR  command (/p/web) /usr/bin/pnpm run test:unit exited (1)',
          'api#build: command (/p/api) pnpm run build exited (137)',
        ),
      ),
    ).toEqual(['web#test:unit', 'api#build']);
  });
  it('are never guessed', () => {
    for (const output of [
      'FAIL src/a.test.ts > b#c',
      // A prefix alone: passing tasks print it too.
      '@scope/a:test: 1 failing',
      'Failed:    a#b',
      // A run that passed, whatever a test inside it printed.
      joined('x#y: command (/p) pnpm run y exited (1)', ' Tasks:    2 successful, 2 total'),
      // A nested run's lines carry the outer task's prefix.
      joined('a:test:  Tasks:    0 successful, 1 total', 'a:test: Failed:    x#y'),
      joined(' Tasks:    0 successful, 1 total', 'Failed:    [redacted]#test, not a task'),
      joined(' Tasks:    0 successful, 1 total', `Failed:    sk-${'A'.repeat(20)}#test`),
    ])
      expect(turboTasks(output), output).toEqual([]);
  });
  it("name only the failing check's tasks, in the refusal's words", () => {
    const other = joined(' Tasks:    0 successful, 1 total', 'Failed:    other#build');
    const failure = checkFailure(
      '/p',
      {
        checks: [
          { command: 'pnpm verify', ok: false, exitCode: 1, output: TURBO },
          { command: 'pnpm build', ok: false, exitCode: 1, output: other },
        ],
      },
      '',
      (text) => text,
      redact,
    );
    expect(failure.tasks).toEqual(['@scope/a#lint', '@scope/a#test']);
    expect(failedChecks('after', failure).detail).toContain(
      'The failing check: pnpm verify (exit code 1). Failing tasks: @scope/a#lint, @scope/a#test.',
    );
  });
  it.each([
    ['32 hex characters', '0123456789abcdef0123456789abcdef#build', '0123456789abcdef'],
    ['40 base64-like characters', 'QWxhZGRpbjpvcGVuIHNlc2FtZSBmb3JldmVyMTIzNDU2#build', 'QWxhZGRp'],
    ['a labelled password', 'pkg#password:hunter2xyz', 'hunter2xyz'],
    ['a labelled token', 'app#token:abcdef123456', 'abcdef123456'],
  ])('leave out a name the tail redaction would change: %s', (_case, name, secret) => {
    for (const output of [
      joined(' Tasks:    0 successful, 2 total', `Failed:    ${name}, web#test`),
      joined(
        `${name}:  ERROR  command (/p) pnpm run x exited (1)`,
        'web#test:  ERROR  command (/p) pnpm run test exited (1)',
      ),
    ]) {
      const failure = checkFailure(
        '/p',
        { checks: [{ command: 'pnpm verify', ok: false, exitCode: 1, output }] },
        '',
        (text) => text,
        redact,
      );
      expect(failure.tasks, output).toEqual(['web#test']);
      expect(failedChecks('after', failure).detail).not.toContain(secret);
      expect(JSON.stringify(failure)).not.toContain(secret);
    }
  });
  it("leave today's words when turbo said nothing", () => {
    const failure = checkFailure(
      '/p',
      { checks: [{ command: 'pnpm test', ok: false, exitCode: 3, output: 'boom' }] },
      '',
      (text) => text,
      redact,
    );
    expect(failure).not.toHaveProperty('tasks');
    expect(failedChecks('after', failure).detail).toBe(
      'The change checks failed on the merged commit. Main has not moved. The failing check: pnpm test (exit code 3).',
    );
  });
  it('are listed up to eight, then counted', () => {
    const tasks = Array.from({ length: 11 }, (_, i) => `p${i}#test`);
    const { detail } = failedChecks('before', { kind: 'check', name: 'x', tail: '', tasks });
    expect(detail).toContain('p7#test, 3 more.');
    expect(detail).not.toContain('p8#test');
  });
});

describe("the failing check's own output", () => {
  const stderr = joined(
    '',
    '[ape check 0] $ one',
    'first out',
    '[ape check 1] $ two',
    'second out',
    '[ape check 2] a line the second check printed itself',
    '[ape check 3] $ four',
    'fourth out',
  );
  const checks = [{ ok: true }, { ok: false }, { ok: false, afterMerge: true }, { ok: true }];
  it('runs from its mark to the mark of the next check that ran', () => {
    expect(checkSection(stderr, checks, 1)).toBe(
      joined(
        '[ape check 1] $ two',
        'second out',
        '[ape check 2] a line the second check printed itself',
      ),
    );
    expect(checkSection(stderr, checks, 3)).toBe(joined('[ape check 3] $ four', 'fourth out'));
    expect(checkSection('no marks', checks, 1)).toBeUndefined();
  });
  it('is what the log gets: the whole of it, not the JSON tail', () => {
    const kept: (string | undefined)[] = [];
    const json = { checks: [{ command: 'one', ok: false, exitCode: 1, output: 'only the tail' }] };
    const keep = (output?: string) => {
      kept.push(output);
      return { log: '.ape/logs/x.log' as const };
    };
    const whole = joined('', '[ape check 0] $ one', 'line 1', 'only the tail');
    const failure = checkFailure('/p', json, whole, (t) => t, redact, { keep });
    expect(kept).toEqual([joined('[ape check 0] $ one', 'line 1', 'only the tail')]);
    expect(failure.log).toBe('.ape/logs/x.log');
    // Without marks, the check's own recorded output is kept.
    checkFailure('/p', json, 'unmarked', (t) => t, redact, { keep });
    expect(kept[1]).toBe('only the tail');
    // A proof, a stopped run and a run that could not start keep theirs.
    checkFailure(
      '/p',
      { proofs: [{ name: 'p', ok: false, detail: 'why' }] },
      '',
      (t) => t,
      redact,
      { keep },
    );
    checkFailure('/p', null, 'killed out', (t) => t, redact, {
      signal: 'SIGKILL',
      seconds: 1,
      keep,
    });
    checkFailure('/p', { error: 'broken file' }, 'trace', (t) => t, redact, { keep });
    expect(kept.slice(2)).toEqual(['why', 'killed out', joined('broken file', 'trace')]);
  });
});

describe('the redaction of a whole log', () => {
  const filler = (chars: number) =>
    `${'ok line of a passing test'.padEnd(99)}${NL}`.repeat(Math.ceil(chars / 100));

  it('hides a secret near the start of a large output, which the tail never reads', () => {
    const log = redactedLog(`${SECRET} first${NL}${filler(200_000)}the end`, redact);
    expect(log).not.toContain(SECRET);
    expect(log.startsWith('[redacted] first')).toBe(true);
    expect(log.endsWith('the end')).toBe(true);
    expect(log.length).toBeGreaterThan(200_000);
  });
  it('hides what the tail hides: settings, tokens, labelled names, URL credentials', () => {
    const log = redactedLog(
      joined(
        'DB_PASSWORD=hunter33secret',
        'db at postgres://admin:S3cretpw@host/x',
        `key AK${'IA'}${'D'.repeat(16)}`,
        'hidden-val',
        'ue-123',
        filler(20_000),
      ),
      redact,
    );
    for (const secret of ['hunter33', 'S3cretpw', 'DDDDDDDD', 'hidden-val', 'ue-123'])
      expect(log).not.toContain(secret);
  });
  it('hides a secret spelled with a unicode escape, in plain text and in JSON', () => {
    const BS = String.fromCharCode(92);
    for (const spelled of [
      `expected ${BS}u0068idden-value-123 to be gone`,
      `{"k":"${BS}u0068idden-value-123"}`,
    ]) {
      const text = `${spelled}${NL}${filler(20_000)}`;
      expect(redactedLog(text, redact), spelled).not.toMatch(/idden-value-123/);
      expect(boundedTail(spelled, redact), spelled).not.toMatch(/idden-value-123/);
    }
    // A line with escapes and no secret stays as written.
    expect(redactedLog(`a ${BS}u0041 b`, redact)).toBe(`a ${BS}u0041 b`);
  });
  it('hides a secret spelled with an escaped slash outside JSON, in the log and the tail', () => {
    const BS = String.fromCharCode(92);
    const value = 'Ab/Cd+Ef9Gh2Ij3K';
    const hide = snapshotTextRedactor([value]);
    const line = `got value Ab${BS}/Cd+Ef9Gh2Ij3K from config`;
    for (const shown of [redactedLog(line, hide), boundedTail(line, hide)])
      expect(shown).toBe('got value [redacted] from config');
    // A value that holds a backslash is still found as written.
    const kept = `p${BS}u0041ssw0rd-x1`;
    expect(redactedLog(`a ${kept} b`, snapshotTextRedactor([kept]))).not.toContain('ssw0rd');
  });
  it('hides a value that holds another, spelled with escapes, whole', () => {
    const BS = String.fromCharCode(92);
    const url = 'postgres://u:abc123@localhost:5432/app';
    const hide = snapshotTextRedactor(['abc123', url]);
    for (const slash of [`${BS}u002f`, `${BS}/`]) {
      const line = `url ${url.replaceAll('/', slash)}`;
      for (const shown of [redactedLog(line, hide), boundedTail(line, hide)])
        expect(shown, line).toBe('url [redacted]');
    }
    // A value that holds an escape, beside another that only decoding finds.
    const kept = `p${BS}u0041ssw0rd-x1`;
    const both = snapshotTextRedactor([kept, SECRET]);
    const shown = redactedLog(`a ${kept} b ${BS}u0068idden-value-123 c`, both);
    expect(shown).toBe('a [redacted] b [redacted] c');
  });
  it('holds the end only, and says the start is gone', () => {
    const log = redactedLog(`the start${NL}${filler(LOG_CHARS + 200_000)}the end`, redact);
    expect(log.length).toBeLessThanOrEqual(LOG_CHARS + 200);
    expect(log).toContain('Earlier output is not kept');
    expect(log).not.toContain('the start');
    expect(log.endsWith('the end')).toBe(true);
  }, 60_000);
  it.each([
    ['ordinary lines', `${'ok line of a passing test'.padEnd(99)}${NL}`],
    // Redaction shrinks these, so the cut to the log size takes nothing from the start.
    ['lines that redaction shrinks', `password=${'z'.repeat(90)}${NL}`],
  ])(
    'shows no piece of a secret the cut of what is read splits: %s',
    (_name, line) => {
      // The secret starts 5 characters before the first character that is read.
      const after = 'q'.repeat(10);
      const read = LOG_CHARS + LOG_MARGIN;
      const rest = `${NL}${line.repeat(Math.ceil(read / line.length))}`.slice(
        0,
        read - (SECRET.length - 5) - after.length,
      );
      const log = redactedLog(`${'y'.repeat(50)}${SECRET}${after}${rest}`, redact);
      expect(log).toContain('Earlier output is not kept');
      expect(log).not.toContain(SECRET.slice(5));
      expect(log).not.toContain(after);
    },
    60_000,
  );
  it('shows no piece of a wrapped secret the cut to the log size splits', () => {
    const [head, tail] = ['hidden-va', 'lue-123'];
    const end = filler(LOG_CHARS).slice(0, LOG_CHARS - tail.length - 4);
    const log = redactedLog(`${filler(30_000)}${head}${NL}${tail}${NL}${end}`, redact);
    expect(log).toContain('Earlier output is not kept');
    expect(log).not.toContain(tail);
  }, 60_000);
  it('keeps no overlong line, after the known values are replaced', () => {
    const log = redactedLog(
      joined('before', `${'x.'.repeat(LOG_LINE)}`, `hidden-val`, 'ue-123', 'after'),
      redact,
    );
    expect(log).toContain(joined('before', '[A line too long to keep.]'));
    expect(log).not.toContain('x.x.');
    expect(log).not.toContain('ue-123');
    expect(log.endsWith('after')).toBe(true);
  });
  it.each([
    ['dotted', `${'a.'.repeat(1000)}${NL}`],
    ['unicode escapes', `ok ${String.fromCharCode(92)}u0041 line of a passing test${NL}`],
  ])(
    'does not hold the studio on 2 MB of the worst lines: %s',
    (_name, line) => {
      const many = snapshotTextRedactor(
        Array.from({ length: 40 }, (_, i) => `hidden-value-number-${i}`),
      );
      const worst = line.repeat(Math.ceil(2_200_000 / line.length));
      const started = performance.now();
      redactedLog(worst, many);
      // Under a second alone; the margin is for a loaded computer.
      expect(performance.now() - started).toBeLessThan(3000);
    },
    60_000,
  );
  it('throws rather than keep what it cannot redact', () => {
    expect(() =>
      redactedLog('x', () => {
        throw new Error('settings unreadable');
      }),
    ).toThrow();
  });
});

describe('the log file', () => {
  const file = (root: string) => join(root, mergeLogPath('C-001'));

  it('is named for the change, redacted, with its paths hidden, and removed by a pass', () => {
    const root = repository();
    const keep = mergeLog(root, 'C-001', snapshotRedactor([SECRET]));
    expect(mergeLogPath('C-001')).toBe('.ape/logs/merge-failed-C-001.log');
    expect(keep(joined(`say ${SECRET}`, `at ${join(root, 'src', 'a.ts')}:3`))).toEqual({
      log: '.ape/logs/merge-failed-C-001.log',
    });
    expect(readFileSync(file(root), 'utf8')).toBe(joined('say [redacted]', 'at src/a.ts:3', ''));
    expect(keep()).toEqual({});
    expect(existsSync(file(root))).toBe(false);
  });
  it('is not written, and says so, when the output cannot be redacted; the older one goes', () => {
    const root = repository();
    mergeLog(root, 'C-001', redact)('older');
    const failing = mergeLog(root, 'C-001', () => {
      throw new Error('settings unreadable');
    });
    expect(failing('private words')).toEqual({ noLog: true });
    expect(existsSync(file(root))).toBe(false);
    expect(
      failedChecks('after', { kind: 'check', name: 'x', exitCode: 1, tail: '', noLog: true })
        .detail,
    ).toContain('No log was written');
  });
  it('changes nothing in the refusal when it cannot be written', () => {
    const root = repository();
    writeFileSync(join(root, '.ape'), 'a file where the folder goes');
    expect(mergeLog(root, 'C-001', redact)('words')).toEqual({});
    expect(mergeLog(folder(), 'C-001', redact)('words')).toEqual({});
  });
  it.skipIf(process.platform !== 'win32')(
    'is never written or removed through a junction to a volume path',
    () => {
      // `lstat` calls such a junction an ordinary folder.
      const volumeJunction = (at: string, to: string) => {
        const drive = to.slice(0, 3);
        const volume = execFileSync('mountvol', [drive, '/L'], { encoding: 'utf8' }).trim();
        execFileSync('cmd', ['/c', 'mklink', '/J', at, `${volume}${to.slice(3)}`], {
          stdio: 'pipe',
        });
      };
      for (const at of ['.ape', '.ape/logs']) {
        const root = repository();
        const outside = folder();
        const there = at === '.ape' ? join(outside, 'logs') : outside;
        mkdirSync(there, { recursive: true });
        writeFileSync(join(there, 'merge-failed-C-001.log'), 'theirs');
        if (at !== '.ape') mkdirSync(join(root, '.ape'));
        volumeJunction(join(root, at), outside);
        expect(mergeLog(root, 'C-001', redact)('words'), at).toEqual({});
        expect(mergeLog(root, 'C-001', redact)(), at).toEqual({});
        expect(readdirSync(there), at).toEqual(['merge-failed-C-001.log']);
        expect(readFileSync(join(there, 'merge-failed-C-001.log'), 'utf8')).toBe('theirs');
      }
      // Nothing is made inside the outside folder either.
      const root = repository();
      const outside = folder();
      volumeJunction(join(root, '.ape'), outside);
      expect(mergeLog(root, 'C-001', redact)('words')).toEqual({});
      expect(readdirSync(outside)).toEqual([]);
    },
  );
  it('is never written through a link', () => {
    const root = repository();
    const outside = folder();
    mkdirSync(join(root, '.ape'));
    symlinkSync(outside, join(root, '.ape/logs'), 'junction');
    expect(mergeLog(root, 'C-001', redact)('words')).toEqual({});
    expect(existsSync(join(outside, 'merge-failed-C-001.log'))).toBe(false);
  });
});
