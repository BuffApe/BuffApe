import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import * as storage from './commands/prototype/snapshot-storage.ts';
import * as checkout from './commands/ui/prototype-checkout.ts';
import * as review from './commands/ui/prototype-review.ts';
import { SNAPSHOT_OUTPUT_BYTES } from './commands/ui/prototype-snapshot.ts';
import { clearManualSnapshots, manualSnapshotFixture } from './test/manual-snapshot-fixture.ts';
import { snapshotEnvironment } from './test/snapshot-runner.ts';

const deadline = 60_000;
type Fixture = Awaited<ReturnType<typeof manualSnapshotFixture>>;
let failures: Fixture;
let commit: string;
let output: (cwd: string) => { stdout: string; stderr: string; code: number };
const raw =
  'private-stderr: Error at C:\\machine\\node_modules\\tool.js:42\n    at internal (C:\\machine\\tool.js:7:1)';

beforeAll(async () => {
  failures = await manualSnapshotFixture(undefined, (_spec, cwd) => {
    const { stdout, stderr, code } = output(cwd);
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      exitCode: null,
    }) as unknown as ChildProcess;
    setImmediate(() => {
      child.stderr?.emit('data', Buffer.from(stderr));
      child.stdout?.emit('data', Buffer.from(stdout));
      child.emit('close', code);
    });
    return child;
  });
  commit = failures.git('rev-parse', 'HEAD');
}, deadline);
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(clearManualSnapshots, deadline);

async function start(f: Fixture) {
  expect(await f.start(), 'Snapshot start').toMatchObject({
    status: 200,
    body: { status: 'running' },
  });
}

async function failedRun(problems?: unknown[], stdout?: string, stderr = raw, code = 1) {
  const f = failures;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  // Output capture needs a fixed checkout. The child only emits diagnostics and never writes review files.
  const source = (_root: string, change: string) => ({
    change,
    checkout: f.root,
    commit,
    dirty: false,
  });
  const resolve = (root: string, change: string) => ({
    source: source(root, change),
    place: undefined,
  });
  vi.spyOn(review, 'prototypeSource').mockImplementation(source);
  vi.spyOn(checkout, 'snapshotCheckout').mockImplementation(resolve);
  vi.spyOn(checkout, 'readSnapshotCheckout').mockImplementation(async (root, change) =>
    resolve(root, change),
  );
  output = (cwd) => ({
    stdout:
      stdout ??
      JSON.stringify({
        ok: false,
        problems: problems ?? [{ path: `${cwd}/src/view.tsx`, line: 12, message: 'Fix the label' }],
      }),
    stderr,
    code,
  });
  await start(f);
  return { f, reply: await f.finish() };
}
async function state(f: Fixture) {
  const response = await fetch(`http://127.0.0.1:${f.port}/api/state`, {
    headers: { 'x-ape-token': 'fixture' },
  });
  return response.json();
}

it('publishes only structured snapshot findings through the manual response and state', {
  timeout: deadline,
}, async () => {
  const { f, reply } = await failedRun();
  // Exactly the run's own finding and its count: the kept log is no extra finding.
  const expected = [{ path: 'src/view.tsx', line: 12, message: 'Fix the label' }];
  expect(reply.problems).toEqual(expected);
  expect(reply.problemCount).toBe(1);
  expect(reply.output).toBe('Snapshot failed; fix the listed problems and take it again.');
  const run = (await state(f)).runs.snapshot;
  expect(run.problems).toEqual(expected);
  const json = JSON.stringify(run);
  for (const text of ['private-stderr', 'Error at', 'C:', 'node_modules', 'internal'])
    expect(json).not.toContain(text);
});

it('names the kept scene and file in the Snapshot response and command run', {
  timeout: deadline,
}, async () => {
  const finding = {
    path: 'prototype/data/settings.ts',
    line: 12,
    message: 'Could not load sample data',
  };
  const { f, reply } = await failedRun(
    [],
    JSON.stringify({
      ok: false,
      scene: 'home',
      output: raw,
      diagnostics: {
        sentence: 'ui.snapshot.failed.keptScene',
        subjects: ['settings'],
        findings: [finding],
        total: 1,
      },
    }),
  );
  const expected = {
    output: 'Scene "settings" has a problem in prototype/data/settings.ts.',
    problems: [finding],
    problemCount: 1,
  };
  expect(reply).toMatchObject(expected);
  expect((await state(f)).runs.snapshot).toMatchObject(expected);
});

const logFinding = (message: string) => ({
  path: '.ape/logs/snapshot-failed-snapshot.log',
  line: 1,
  message,
});
const exited = logFinding(
  'Snapshot stopped with exit code 1 before any problems could be listed. Its whole output is in this file.',
);

it.each([
  '',
  '{unparsable',
  '{"error":"raw exception C:\\\\machine\\\\tool.js"}',
  '{"ok":false,"problems":[]}',
])(
  'names the exit code and the kept log when no problem can be listed (%s)',
  { timeout: deadline },
  async (stdout) => {
    const { f, reply } = await failedRun([], stdout);
    expect(reply.problems).toEqual([exited]);
    expect(reply.problemCount).toBe(1);
    expect(reply.output).toBe('Snapshot failed; fix the listed problems and take it again.');
    expect((await state(f)).runs.snapshot.problems).toEqual([exited]);
    // The file is there with the output, and holds no absolute path, secret or machine name.
    const log = readFileSync(join(f.root, '.ape/logs/snapshot-failed-snapshot.log'), 'utf8');
    expect(log).toContain('private-stderr');
    for (const text of ['C:', 'machine', f.root, f.root.replaceAll('\\', '/')])
      expect(log).not.toContain(text);
  },
);

it('keeps no hidden value in the log', { timeout: deadline }, async () => {
  // A private setting in the product's `.env` is hidden wherever the run's words are shown.
  writeFileSync(join(failures.root, '.env'), 'FS_LOG_SECRET=abcdefghi\n');
  try {
    const { f } = await failedRun([], '', 'progress token=abcdefghi done');
    const log = readFileSync(join(f.root, '.ape/logs/snapshot-failed-snapshot.log'), 'utf8');
    expect(log).toContain('progress token=');
    expect(log).not.toContain('abcdefghi');
  } finally {
    rmSync(join(failures.root, '.env'), { force: true });
  }
});

it('names the exit code and the log for a child with completely empty output', {
  timeout: deadline,
}, async () => {
  const { f, reply } = await failedRun([], '', '');
  expect(reply).toMatchObject({ problems: [exited], problemCount: 1 });
  expect(readFileSync(join(f.root, '.ape/logs/snapshot-failed-snapshot.log'), 'utf8').trim()).toBe(
    'Snapshot child exited with code 1.',
  );
});

it('says a child that exited 0 without a result wrote no result, and keeps the log', {
  timeout: deadline,
}, async () => {
  const { f, reply } = await failedRun([], '{unparsable', 'progress', 0);
  expect(reply.problems).toEqual([
    logFinding('Snapshot ended without writing its result. Its whole output is in this file.'),
  ]);
  expect(readFileSync(join(f.root, '.ape/logs/snapshot-failed-snapshot.log'), 'utf8')).toContain(
    'progress',
  );
});

it('a passing snapshot leaves no log, and removes an older one', {
  timeout: deadline,
}, async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const f = await manualSnapshotFixture();
  mkdirSync(join(f.root, '.ape/logs'), { recursive: true });
  writeFileSync(join(f.root, '.ape/logs/snapshot-failed-snapshot.log'), 'older');
  await start(f);
  expect((await f.finish()).status).toBe('passed');
  expect(existsSync(join(f.root, '.ape/logs/snapshot-failed-snapshot.log'))).toBe(false);
});

it('a snapshot the person stopped is not a failure and keeps no log', {
  timeout: deadline,
}, async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const f = await manualSnapshotFixture();
  f.hang();
  await start(f);
  await f.call('/api/prototype/snapshot', { action: 'stop', change: 'C-001' });
  expect((await f.finish()).status).toBe('stopped');
  expect(existsSync(join(f.root, '.ape/logs/snapshot-failed-snapshot.log'))).toBe(false);
});

it('retains the start-servers instruction without exposing the diagnostic URL or machine path', {
  timeout: deadline,
}, async () => {
  const { f, reply } = await failedRun(
    [],
    JSON.stringify({ error: `The app isn't answering at http://192.0.2.1:5100. ${raw}` }),
  );
  expect(reply).toMatchObject({
    problems: [],
    problemCount: 0,
    output: 'Start the development servers, then take the snapshot again.',
  });
  const body = await state(f);
  expect(body.runs.snapshot.output).toBe(reply.output);
  for (const text of ['private-stderr', '192.0.2.1', 'C:', 'node_modules'])
    expect(JSON.stringify(body)).not.toContain(text);
});

it('keeps the default 2 MiB limit and exposes only its translated sentence', {
  timeout: deadline,
}, async () => {
  expect(SNAPSHOT_OUTPUT_BYTES).toBe(2 * 1024 * 1024);
  const { f, reply } = await failedRun([], '', 'x'.repeat(SNAPSHOT_OUTPUT_BYTES + 1));
  expect(reply).toMatchObject({
    problems: [
      logFinding('Snapshot stopped at its output limit. What it printed is in this file.'),
    ],
    problemCount: 1,
    output: 'Snapshot reached its output limit; take it again.',
  });
  expect(existsSync(join(f.root, '.ape/logs/snapshot-failed-snapshot.log'))).toBe(true);
  expect((await state(f)).runs.snapshot.output).toBe(reply.output);
});

it('a snapshot child that passed stays passed when the studio cannot clean its leftovers', {
  timeout: deadline,
}, async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(storage, 'cleanSnapshotChild').mockRejectedValue(new Error(raw));
  const f = await manualSnapshotFixture();
  await start(f);
  const reply = await f.finish();
  expect(reply.status).toBe('passed');
  const body = await state(f);
  for (const text of ['private-stderr', 'C:', 'node_modules'])
    expect(JSON.stringify(body)).not.toContain(text);
});

it('caps structured lines while preserving the full count', { timeout: deadline }, async () => {
  const { reply } = await failedRun(
    Array.from({ length: 23 }, (_, i) => ({
      path: 'src/view.tsx',
      line: i + 1,
      message: `Fix label ${i}`,
    })),
  );
  expect(reply.problems).toHaveLength(20);
  expect(reply.problems.map((p: { message: string }) => p.message)).toEqual(
    Array.from({ length: 20 }, (_, i) => `Fix label ${i}`),
  );
  expect(reply.problemCount).toBe(23);
});

it('never returns raw recorded snapshot or compare failures from state', {
  timeout: deadline,
}, async () => {
  const f = failures;
  const ids = [
    'snapshot',
    'snapshot:C-001',
    'post-merge',
    'post-merge:commit',
    'compare:C-001:1:2',
  ];
  for (const id of ids) f.runner.record(id, { state: 'failed', output: raw });
  const runs = (await state(f)).runs;
  for (const id of ids) {
    expect(runs[id].problems).toEqual([]);
    expect(runs[id].output).toMatch(/failed/);
  }
  const json = JSON.stringify(runs);
  for (const text of ['private-stderr', 'Error at', 'C:', 'node_modules', 'internal'])
    expect(json).not.toContain(text);
});

it.each([1, 0])(
  'redacts real compare findings and drops all raw output (exit %s)',
  { timeout: deadline },
  async (code) => {
    const f = failures;
    output = (cwd) => ({
      code,
      stderr: raw,
      stdout: JSON.stringify({
        ok: false,
        error: raw,
        problems: [{ path: `${cwd}/src/abcdefghi.tsx`, line: 12, message: 'Fix abcdefghi' }],
      }),
    });
    expect(
      f.runner.run('compare:C-001:1:2', {
        program: 'ape',
        args: ['prototype', 'compare', 'C-001', '1', '2', '--json'],
        json: true,
        environment: snapshotEnvironment({ FIRST: 'abcdef', SECOND: 'defghi' }),
      }),
      'Comparison start',
    ).toBe(true);
    await vi.waitFor(() => expect(f.runner.all()['compare:C-001:1:2']?.state).toBe('failed'), {
      timeout: 10_000,
    });
    const body = await state(f);
    expect(body.runs['compare:C-001:1:2']).toMatchObject({
      problems: [{ path: 'src/[redacted].tsx', line: 12, message: 'Fix [redacted]' }],
      problemCount: 1,
      output: expect.stringContaining('pnpm ape prototype versions --json'),
    });
    for (const text of ['private-stderr', 'C:', 'node_modules', 'abcdef', 'defghi'])
      expect(JSON.stringify(body)).not.toContain(text);
  },
);
