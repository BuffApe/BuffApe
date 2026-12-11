import type { ChildProcess } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { studioStateSchema } from '@buffcore/contracts/workbench';
import { afterEach, expect, it, vi } from 'vitest';
import * as mergeActions from './commands/change-merge.ts';
import * as processIdentity from './commands/ui/chat/process-facts.ts';
import { localViewer, startLocalViewer } from './commands/ui/local-viewer.ts';
import * as snapshots from './commands/ui/post-merge.ts';
import * as evidence from './commands/ui/release-fact.ts';
import { Runner, type Start } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { snapshotFiles } from './commands/ui/snapshot-evidence.ts';
import { snapshotFailure } from './commands/ui/snapshot-problems.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';
import { studioState } from './commands/ui/studio-state.ts';
import { assertTransportKeys } from './test/snapshot-boundary-keys.ts';
import { resolvedFindings, resolvedPaths } from './test/snapshot-resolved-paths.ts';

const roots: string[] = [];
const servers: Server[] = [];
const raw =
  'FS1R_RAW_MARKER private stderr path=/home/private/tool.js\n    at fn (C:\\machine\\node_modules\\tool.js:1:2)';
afterEach(async () => {
  for (const server of servers.splice(0))
    await new Promise<void>((done) => server.close(() => done()));
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) {
    if (!root.startsWith(join(tmpdir(), 'fs1-studio-'))) throw new Error('Unexpected fixture');
    rmSync(root, { recursive: true, force: true });
  }
});

async function fixture(nested = false, start?: Start) {
  const repo = mkdtempSync(join(tmpdir(), 'fs1-studio-'));
  roots.push(repo);
  const root = nested ? join(repo, 'product') : repo;
  mkdirSync(root, { recursive: true });
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: repo,
      encoding: 'utf8',
      stdio: 'pipe',
      windowsHide: true,
    }).trim();
  git('init', '-qb', 'main');
  const runner = new Runner(root, start);
  const stack = new Stack(root, { app: '', admin: '', api: '' }, undefined, async () => false);
  const options = {
    runner,
    stack,
    product: 'Fixture',
    plan: () => ({ seeds: [], changes: [], prototypeHome: false }),
  };
  const server = createUiServer({
    ...options,
    token: 'fixture',
    script: async () => '',
    routes: studioRoutes(
      root,
      studioState(root, options, async () => []),
    ),
  });
  servers.push(server);
  const port = await listenLocal(server, 0);
  const call = (path: string, body?: unknown) =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'x-ape-token': 'fixture', origin: `http://127.0.0.1:${port}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const read = async () => {
    const response = await call('/api/studio');
    expect(response.status).toBe(200);
    const json = await response.json();
    return { json, parsed: studioStateSchema.parse(json) };
  };
  return { root, runner, read, call, git };
}

function noDiagnostics(json: unknown) {
  const text = JSON.stringify(json);
  for (const forbidden of [
    'FS1R_RAW_MARKER',
    'private stderr',
    '/home/private/tool.js',
    'C:',
    'node_modules',
    'at fn (',
    ':1:2)',
  ])
    expect(text).not.toContain(forbidden);
  expect(text).not.toMatch(/[A-Za-z]:[/\\]/);
}

it.each(['snapshot', 'compare:C-001:1:2'])(
  'GET studio retains sanitized %s findings through its contract',
  async (id) => {
    const f = await fixture();
    f.runner.record(id, {
      state: 'failed',
      output: raw,
      problems: [{ path: join(f.root, 'src/view.tsx'), line: 12, message: 'Fix the label' }],
      problemCount: 1,
    });
    const { json, parsed } = await f.read();
    for (const state of [json, parsed]) {
      noDiagnostics(state);
      expect(state.runs[id]).toEqual({
        state: 'failed',
        problems: [{ path: 'src/view.tsx', line: 12, message: 'Fix the label' }],
        problemCount: 1,
        output:
          id === 'snapshot'
            ? 'Snapshot failed; fix the listed problems and take it again.'
            : expect.stringContaining('pnpm ape prototype versions --json'),
      });
      expect(JSON.stringify(state)).not.toContain(f.root);
    }
  },
);

it('GET studio sanitizes the final combined runs after post-merge evidence is added', async () => {
  const f = await fixture();
  vi.spyOn(evidence, 'releaseFacts').mockReturnValue({
    run: {
      state: 'failed',
      diagnostics: snapshotFailure(f.root, [
        {
          path: join(f.root, 'src/view.tsx'),
          line: 7,
          message: `Fix path=/home/private/tool.js ${raw}`,
        },
      ]),
    },
  });
  const { json, parsed } = await f.read();
  for (const state of [json, parsed]) {
    noDiagnostics(state);
    expect(state.runs['post-merge']).toEqual({
      state: 'failed',
      problemCount: 1,
      problems: [
        {
          path: 'src/view.tsx',
          line: 7,
          message: 'This finding has details that are not shown here.',
        },
      ],
      output: 'Snapshot failed; fix the listed problems and take it again.',
    });
  }
});

it('final failure boundaries sanitize state, studio, run and merge bodies', async () => {
  vi.stubEnv('FS1_VALUE', 'abcdefghi');
  vi.stubEnv('FS1_ADJACENT', 'jklmnopqr');
  const f = await fixture();
  const evil = `${raw}\n$HOME/private\nabc\ndefghijklmnopqr`;
  f.runner.record('snapshot', {
    state: 'failed',
    output: evil,
    problems: [
      { path: 'src/abcdefghi.tsx', line: 12, message: 'abc\ndefghijklmnopqr' },
      { path: 'src/view.tsx', line: 13, message: evil },
    ],
    problemCount: 2,
  });
  vi.spyOn(snapshots, 'retryAfterMerge').mockResolvedValue({
    diagnostics: snapshotFailure(f.root, [], { sentence: 'ui.snapshot.lock.failed' }),
  });
  vi.spyOn(mergeActions, 'mergeOne').mockResolvedValue({ ok: true, commit: 'a'.repeat(40) });
  vi.spyOn(snapshots, 'checkAfterMerge').mockResolvedValue({
    ok: false,
    reason: 'busy',
    diagnostics: snapshotFailure(f.root, [], { sentence: 'ui.snapshot.lock.failed' }),
  });
  // The studio names its local viewer by Git (SFX): this repository's own, never the machine's,
  // read from the studio's start as `ape ui` does.
  f.git('config', 'user.email', 'fixture@example.test');
  f.git('config', 'user.name', 'Fixture Person');
  startLocalViewer(f.root);
  await localViewer(f.root, { name: 'x', role: 'owner', rights: 'all' }, { waitMs: 60_000 });
  for (const [path, body] of [
    ['/api/state', undefined],
    ['/api/studio', undefined],
    ['/api/run', { id: 'snapshot' }],
    ['/api/merge', { change: 'C-001' }],
  ] as const) {
    const response = await f.call(path, body);
    expect(response.status, path).toBe(body ? 409 : 200);
    const json = await response.json();
    noDiagnostics(json);
    assertTransportKeys(path, json);
    for (const value of ['$HOME', 'abcdefghi', 'jklmnopqr', 'abc', 'defghi'])
      expect(JSON.stringify(json), path).not.toContain(value);
    if (json.runs) {
      expect(json.runs.snapshot.problems).toEqual([
        { path: 'src/[redacted].tsx', line: 12, message: '[redacted]' },
        {
          path: 'src/view.tsx',
          line: 13,
          message: 'This finding has details that are not shown here.',
        },
      ]);
      expect(json.runs.snapshot.problemCount).toBe(2);
    } else
      expect(json.error ?? json.detail).toBe(
        'The action could not finish; check its lock and try again.',
      );
  }
  for (const path of ['/api/run', '/api/merge', '/api/prototype/snapshot']) {
    const response = await f.call(path, {
      id: { output: 'FS1R_RAW_MARKER' },
      change: {},
      action: {},
    });
    expect(response.status).toBe(400);
    const json = await response.json();
    expect(JSON.stringify(json)).not.toContain('FS1R_RAW_MARKER');
    assertTransportKeys('server.error', json);
  }
});

it('a failed child hides configured run words and wraps while generated copy stays readable', async () => {
  vi.stubEnv('FS1_DETAILS', 'details');
  vi.stubEnv('FS1_COMPARISON', 'Comparison');
  vi.stubEnv('FS1_WRAP', 'abcdefghi');
  vi.stubEnv('FS1_PREFIX', 'abcdef');
  const f = await fixture(false, () => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      exitCode: null,
    }) as unknown as ChildProcess;
    setImmediate(() => {
      child.stdout?.emit(
        'data',
        Buffer.from(
          JSON.stringify({
            ok: false,
            problems: [
              { path: 'src/view.tsx', line: 12, message: 'Comparison details' },
              { path: 'src/view.tsx', line: 13, message: '$HOME/private details' },
              { path: 'src/abcdefghi.tsx', line: 14, message: 'abcdef ghi' },
            ],
          }),
        ),
      );
      child.stderr?.emit('data', Buffer.from('Comparison details abc\ndefghi'));
      child.emit('close', 1);
    });
    return child;
  });
  f.runner.run('compare:C-001:1:2', {
    program: 'ape',
    args: ['prototype', 'compare', 'C-001', '1', '2', '--json'],
    json: true,
  });
  await vi.waitFor(() => expect(f.runner.all()['compare:C-001:1:2']?.state).toBe('failed'));
  for (const path of ['/api/state', '/api/studio']) {
    const response = await f.call(path);
    expect(response.status).toBe(200);
    const body = await response.json();
    const run = body.runs['compare:C-001:1:2'];
    expect(run.problems.map((p: { message: string }) => p.message)).toEqual([
      '[redacted] [redacted]',
      'This finding has details that are not shown here.',
      '[redacted]',
    ]);
    expect(run.problems[2].path).toBe('src/[redacted].tsx');
    expect(run.output).toContain('pnpm ape prototype versions --json');
    expect(run.problemCount).toBe(3);
    for (const value of ['abc', 'defghi', '$HOME'])
      expect(JSON.stringify(body)).not.toContain(value);
  }
});

it.each([
  ['en', 'noVersion', undefined, 'no such recorded version'],
  ['es', 'noFromSnapshot', 1, 'captura de v1'],
  ['en', 'noToSnapshot', 2, 'Snapshot for v2'],
  ['es', 'noToSnapshot', undefined, 'segunda versión'],
  ['en', 'noCheckoutSnapshot', undefined, 'checkout'],
  ['es', 'noGit', undefined, 'Git no pudo leer'],
  ['en', 'unexpected', undefined, 'pnpm ape prototype versions --json'],
  ['es', undefined, undefined, 'pnpm ape prototype versions --json'],
  ['en', 'private-unknown', undefined, 'pnpm ape prototype versions --json'],
] as const)(
  'Studio compare shows the safe %s cause %s (%s)',
  async (locale, reason, version, words) => {
    vi.stubEnv('LC_ALL', locale);
    const f = await fixture(false, () => {
      const child = Object.assign(new EventEmitter(), {
        stdout: new PassThrough(),
        stderr: new PassThrough(),
        exitCode: null,
      }) as unknown as ChildProcess;
      setImmediate(() => {
        child.stdout?.emit(
          'data',
          Buffer.from(
            JSON.stringify({
              ok: false,
              error: raw,
              ...(reason
                ? {
                    reason,
                    diagnostics: {
                      sentence: `ui.compare.${reason}`,
                      version,
                      findings: [],
                      total: 0,
                    },
                  }
                : {}),
            }),
          ),
        );
        child.emit('close', 1);
      });
      return child;
    });
    const id = 'compare:C-001:1:2';
    f.runner.run(id, {
      program: 'ape',
      args: ['prototype', 'compare', 'C-001', '1', '2', '--json'],
      json: true,
    });
    await vi.waitFor(() => expect(f.runner.all()[id]?.state).toBe('failed'));
    for (const path of ['/api/state', '/api/studio']) {
      const response = await f.call(path);
      expect(response.status).toBe(200);
      const run = (await response.json()).runs[id];
      expect(run.output).toContain(words);
      expect(run.output).not.toMatch(/try comparing again|vuelve a intentar|[<>]/i);
      noDiagnostics(run);
    }
  },
);

it.each(['en', 'es'])(
  'invalid snapshot locks use safe real-route responses in %s',
  async (locale) => {
    vi.stubEnv('LC_ALL', locale);
    vi.spyOn(processIdentity, 'studioFacts').mockResolvedValue({
      pid: 123,
      started: 'fixture',
      boot: 'fixture',
    });
    for (const nested of [false, true]) {
      const f = await fixture(nested);
      mkdirSync(join(f.root, 'prototype'), { recursive: true });
      writeFileSync(join(f.root, 'buffcore.config.ts'), 'export default {};\n');
      writeFileSync(join(f.root, 'prototype/scenes.ts'), 'export default { scenes: [] };\n');
      f.git('config', 'user.name', 'Fixture');
      f.git('config', 'user.email', 'fixture@example.test');
      f.git('config', 'commit.gpgsign', 'false');
      f.git('config', 'core.hooksPath', '.no-hooks');
      f.git('add', '.');
      f.git('commit', '-qm', 'fixture');
      const commit = f.git('rev-parse', 'HEAD');
      writeFileSync(snapshotFiles(f.root).lock, 'invalid lock');
      vi.spyOn(mergeActions, 'mergeOne').mockResolvedValue({ ok: true, commit });
      for (const [path, body] of [
        ['/api/run', { id: 'snapshot' }],
        ['/api/merge', { change: 'C-001' }],
      ] as const) {
        const response = await f.call(path, body);
        expect(response.status).toBe(409);
        const json = await response.json();
        noDiagnostics(json);
        expect(JSON.stringify(json)).not.toContain(f.root);
        const detail = json.error ?? json.detail;
        expect(detail).toContain(
          locale === 'es'
            ? 'La acci\u00f3n no pudo terminar; revisa su bloqueo y vuelve a intentarlo.'
            : 'The action could not finish; check its lock and try again.',
        );
      }
    }
  },
);

it.each(['snapshot', 'compare:C-001:1:2', 'snapshot-check:commit:0', 'custom-snapshot-name'])(
  'FS1R captures interrupted secrets and canonical paths before %s reaches either state door',
  async (id) => {
    vi.stubEnv('FS1_LONG', 'abcdefghi');
    vi.stubEnv('FS1_PREFIX', 'abcdef');
    vi.stubEnv('FS1_ADJACENT', 'jklmnopqr');
    const interrupted = 'abc\u001b[31mdef\u200bghi';
    const f = await fixture(false, () => {
      const child = Object.assign(new EventEmitter(), {
        stdout: new PassThrough(),
        stderr: new PassThrough(),
      }) as unknown as ChildProcess;
      setImmediate(() => {
        child.stdout?.emit(
          'data',
          Buffer.from(
            JSON.stringify({
              ok: false,
              problems: [
                { path: `src/${interrupted}.tsx`, line: 12, message: `${interrupted}jklmnopqr` },
                { path: '$HOME/private/tool.js', line: 13, message: 'Fix label' },
                {
                  path: '\uff0fhome\uff0fprivate\uff0ftool.js',
                  line: 14,
                  message: 'attribute (required) needs a label',
                },
                {
                  path: 'src/view.tsx',
                  line: 15,
                  message: 'path=%252Fhome%252Fprivate%252Ftool.js',
                },
                { path: 'src/view.tsx', line: 16, message: 'C:' },
                { path: 'src/view.tsx', line: 17, message: 'path=\uff0fhome\uff0fprivate' },
                ...Array.from({ length: 23 }, (_, i) => ({
                  path: 'src/view.tsx',
                  line: i + 20,
                  message: i === 22 ? interrupted : 'Fix the label',
                })),
              ],
            }),
          ),
        );
        child.emit('close', 1);
      });
      return child;
    });
    f.runner.run(id, {
      program: 'ape',
      args: ['prototype', id.startsWith('compare') ? 'compare' : 'snapshot', '--json'],
      json: true,
    });
    await vi.waitFor(() => expect(f.runner.all()[id]?.state).toBe('failed'));
    // A safe run holds no diagnostic text field, even before a response is built.
    expect(f.runner.all()[id]).not.toHaveProperty('output');
    for (const path of ['/api/state', '/api/studio']) {
      const response = await f.call(path);
      const json = await response.json();
      const run = json.runs[id];
      noDiagnostics(json);
      // Only the run's own findings, counted and capped as they were: no extra one for the kept log.
      expect(run.problemCount).toBe(28);
      expect(run.problems).toHaveLength(20);
      expect(run.problems[0]).toEqual({
        path: 'src/[redacted].tsx',
        line: 12,
        message: '[redacted]',
      });
      expect(run.problems[1]).toEqual({
        path: 'tool.js',
        line: 14,
        message: 'attribute (required) needs a label',
      });
      expect(run.problems.slice(2, 5).map((p: { message: string }) => p.message)).toEqual(
        Array(3).fill('This finding has details that are not shown here.'),
      );
      for (const value of [
        'abc',
        'defghi',
        'ghi',
        'jklmnopqr',
        '$HOME',
        '%2F',
        '%25',
        '\uff0f',
        '\u200b',
      ])
        expect(JSON.stringify(json)).not.toContain(value);
    }
  },
);

function snapshotProduct(f: Awaited<ReturnType<typeof fixture>>) {
  mkdirSync(join(f.root, 'prototype'), { recursive: true });
  mkdirSync(join(f.root, 'plan/changes'), { recursive: true });
  writeFileSync(join(f.root, '.gitignore'), '.ape/\n');
  writeFileSync(join(f.root, 'buffcore.config.ts'), 'export default {};\n');
  writeFileSync(join(f.root, 'prototype/scenes.ts'), 'export default { scenes: [] };\n');
  writeFileSync(
    join(f.root, 'plan/changes/C-001-first.md'),
    '---\nid: C-001\ntitle: First\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [ape prototype snapshot --scene home]\n---\nFirst.\n',
  );
  f.git('config', 'user.name', 'Fixture');
  f.git('config', 'user.email', 'fixture@example.test');
  f.git('config', 'commit.gpgsign', 'false');
  f.git('config', 'core.hooksPath', '.no-hooks');
  f.git('add', '.');
  f.git('commit', '-qm', 'fixture');
  return f.git('rev-parse', 'HEAD');
}

it('FS1R failed merge prerequisite responses and saved evidence contain findings, never command tails', async () => {
  const f = await fixture(false, () => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    }) as unknown as ChildProcess;
    setImmediate(() => {
      child.stdout?.emit(
        'data',
        Buffer.from(`src/view.tsx:12  Fix the label\nat internal (tool.js:1:2)\n${raw}`),
      );
      child.emit('close', 1);
    });
    return child;
  });
  const commit = snapshotProduct(f);
  vi.spyOn(processIdentity, 'studioFacts').mockResolvedValue({
    pid: 123,
    started: 'fixture',
    boot: 'fixture',
  });
  vi.spyOn(mergeActions, 'mergeOne').mockResolvedValue({ ok: true, commit });
  const response = await f.call('/api/merge', { change: 'C-001' });
  expect(response.status).toBe(409);
  const json = await response.json();
  noDiagnostics(json);
  expect(json.detail).toContain('src/view.tsx:12  Fix the label');
  for (const path of ['/api/state', '/api/studio']) {
    const state = await (await f.call(path)).json();
    noDiagnostics(state);
    expect(state.runs[`snapshot-check:${commit}:0`].problems).toEqual([
      { path: 'src/view.tsx', line: 12, message: 'Fix the label' },
    ]);
  }
  expect(JSON.stringify(evidence.postMergeFacts(f.root, f.runner.all()))).not.toContain(raw);
});

it('FS1R the manual check captures the same merge-check producer before storing or returning its diagnostics', async () => {
  const f = await fixture(false, () => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    }) as unknown as ChildProcess;
    setImmediate(() => {
      child.stdout?.emit(
        'data',
        Buffer.from(
          JSON.stringify({
            ok: false,
            checks: [
              {
                command: 'node check',
                ok: false,
                exitCode: 1,
                output: `src/view.tsx:12  Fix the label\nat internal (tool.js:1:2)\n${raw}`,
              },
            ],
          }),
        ),
      );
      child.stderr?.emit('data', Buffer.from(raw));
      child.emit('close', 1);
    });
    return child;
  });
  snapshotProduct(f);
  f.runner.run('change:C-001', {
    program: 'ape',
    args: ['change', 'C-001', '--check', '--json'],
    json: true,
  });
  await vi.waitFor(() => expect(f.runner.all()['change:C-001']?.state).toBe('failed'));
  expect(f.runner.all()['change:C-001']).not.toHaveProperty('output');
  for (const path of ['/api/state', '/api/studio']) {
    const json = await (await f.call(path)).json();
    noDiagnostics(json);
    expect(json.runs['change:C-001'].problems).toEqual([
      {
        path: 'src/view.tsx',
        line: 12,
        message: 'This finding has details that are not shown here.',
      },
    ]);
  }
});

it.each(['crash', 'timeout', 'oversize', 'empty'])(
  'FS1R %s diagnostics are captured before either state endpoint or a run record',
  async (ending) => {
    let process!: ChildProcess;
    const f = await fixture(false, () => {
      process = Object.assign(new EventEmitter(), {
        stdout: new PassThrough(),
        stderr: new PassThrough(),
      }) as unknown as ChildProcess;
      setImmediate(() => {
        if (ending === 'crash') {
          process.emit('error', new Error(raw));
          process.emit('close', 1);
        }
        if (ending === 'empty') process.emit('close', 1);
        if (ending === 'oversize') process.stderr?.emit('data', Buffer.from(raw.repeat(10)));
      });
      return process;
    });
    f.runner.run('snapshot', {
      program: 'ape',
      args: ['prototype', 'snapshot', '--json'],
      json: true,
      limits: { timeoutMs: 30, maxOutputBytes: 100 },
    });
    await vi.waitFor(() => expect(f.runner.all().snapshot?.state).toBe('failed'));
    expect(f.runner.all().snapshot).not.toHaveProperty('output');
    for (const path of ['/api/state', '/api/studio']) {
      const json = await (await f.call(path)).json();
      noDiagnostics(json);
      // The one finding names the cause and the kept log, never the child's own words.
      expect(json.runs.snapshot.problems).toEqual([
        {
          path: '.ape/logs/snapshot-failed-snapshot.log',
          line: 1,
          message: expect.stringContaining(
            ending === 'timeout'
              ? 'time limit'
              : ending === 'oversize'
                ? 'output limit'
                : 'exit code',
          ),
        },
      ]);
      expect(json.runs.snapshot.output).toContain(
        ending === 'timeout'
          ? 'time limit'
          : ending === 'oversize'
            ? 'output limit'
            : 'listed problems',
      );
    }
    process.emit('close', 1);
  },
);

it('FS1R passing comparisons retain every field with the existing hidden-value redaction', async () => {
  vi.stubEnv('FS1_COMPARE_PRIVATE', raw);
  const comparison = {
    ok: true,
    change: 'C-001',
    from: { version: 1, commit: 'a'.repeat(40) },
    to: { version: 2, commit: 'b'.repeat(40) },
    scenes: { added: ['home'], removed: [] },
    changes: [{ change: 'added', record: 'notes' }],
    design: { before: 'aaa', after: 'bbb', changed: true },
  };
  const f = await fixture(false, () => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    }) as unknown as ChildProcess;
    setImmediate(() => {
      child.stdout?.emit(
        'data',
        Buffer.from(JSON.stringify({ ...comparison, stderr: raw, stdout: raw, detail: raw })),
      );
      child.emit('close', 0);
    });
    return child;
  });
  const id = 'compare:C-001:1:2';
  f.runner.run(id, {
    program: 'ape',
    args: ['prototype', 'compare', 'C-001', '1', '2', '--json'],
    json: true,
  });
  await vi.waitFor(() => expect(f.runner.all()[id]?.state).toBe('passed'));
  expect(f.runner.all()[id]).not.toHaveProperty('output');
  for (const path of ['/api/state', '/api/studio']) {
    const json = await (await f.call(path)).json();
    noDiagnostics(json);
    expect(JSON.parse(json.runs[id].output)).toEqual({
      ...comparison,
      stderr: '[redacted]',
      stdout: '[redacted]',
      detail: '[redacted]',
    });
  }
});

it('FS1R a timed-out prerequisite discards its incomplete finding before either state door', async () => {
  const f = await fixture(false, () => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    }) as unknown as ChildProcess;
    setImmediate(() => child.stderr?.emit('data', Buffer.from('src/view.tsx:12  abc')));
    return child;
  });
  const id = 'snapshot-check:commit:0';
  f.runner.run(id, {
    program: 'shell',
    args: ['node fixture-check'],
    json: false,
    limits: { timeoutMs: 30, maxOutputBytes: 100 },
  });
  await vi.waitFor(() => expect(f.runner.all()[id]?.state).toBe('failed'));
  for (const path of ['/api/state', '/api/studio']) {
    const json = await (await f.call(path)).json();
    expect(json.runs[id].problems).toEqual([]);
    expect(json.runs[id].problemCount).toBe(0);
    expect(json.runs[id].output).toContain('time limit');
    expect(JSON.stringify(json.runs[id])).not.toContain('abc');
  }
});

it('FS1R converting a Windows path to product slashes cannot expose a hidden value', async () => {
  vi.stubEnv('FS1_SEPARATORS', 'abc/defghi');
  const f = await fixture(false, () => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    }) as unknown as ChildProcess;
    setTimeout(() => {
      child.stdout?.emit(
        'data',
        Buffer.from(
          JSON.stringify({
            ok: false,
            problems: [{ path: 'src/abc\\defghi.tsx', line: 12, message: 'Fix the label' }],
          }),
        ),
      );
      child.emit('close', 1);
    }, 100);
    setImmediate(() =>
      child.stderr?.emit('data', Buffer.from('FS1R_RAW_MARKER path=C:\\private\\tool.js')),
    );
    return child;
  });
  f.runner.run('snapshot', {
    program: 'ape',
    args: ['prototype', 'snapshot', '--json'],
    json: true,
  });
  await new Promise((done) => setTimeout(done, 20));
  expect.soft(Object.keys(f.runner.all().snapshot ?? {}).sort()).toEqual(['diagnostics', 'state']);
  expect.soft(JSON.stringify(f.runner.all().snapshot)).not.toContain('FS1R_RAW_MARKER');
  await vi.waitFor(() => expect(f.runner.all().snapshot?.state).toBe('failed'));
  expect.soft(f.runner.all().snapshot).toEqual({
    state: 'failed',
    durationMs: expect.any(Number),
    summary: { key: 'workbench.summary.problems', values: { count: 1 } },
    diagnostics: {
      findings: [{ path: 'src/[redacted].tsx', line: 12, message: 'Fix the label' }],
      total: 1,
      sentence: 'ui.snapshot.failed.problems',
    },
  });

  for (const path of ['/api/state', '/api/studio']) {
    const json = await (await f.call(path)).json();
    expect(json.runs.snapshot.problems).toEqual([
      { path: 'src/[redacted].tsx', line: 12, message: 'Fix the label' },
    ]);
    expect(JSON.stringify(json.runs)).not.toContain('abc');
    expect(JSON.stringify(json.runs)).not.toContain('defghi');
  }
});

// Both live state doors must redact all stripped character classes before resolving paths.
it.each([
  '\u034f',
  '\ufe0f',
  '\u115f',
  '\u1160',
  '\u3164',
  '\uffa0',
  '\u200d',
  '\u2065',
  '\u0000',
  '\u0085',
  '\u{e0100}',
])(
  'FS1R state doors strip %j before redacting structured paths, messages and overlaps',
  async (char) => {
    vi.stubEnv('FS1_OVERLAP', 'abcdefghi');
    vi.stubEnv('FS1_PREFIX', 'abcdef');
    vi.stubEnv('FS1_SUFFIX', 'defghijkl');
    vi.stubEnv('FS1_ADJACENT', 'mnopqr');
    const f = await fixture();
    const value = `abc${char}defghijklmnopqr`;
    for (const id of ['snapshot', 'compare:C-001:1:2', 'snapshot-check:commit:0'])
      f.runner.record(id, {
        state: 'failed',
        output: 'FS1R_RAW_MARKER',
        problems: [{ path: `src/${value}.tsx`, line: 12, message: value }],
      });
    for (const path of ['/api/state', '/api/studio']) {
      const json = await (await f.call(path)).json();
      expect(JSON.stringify(json)).not.toMatch(/FS1R_RAW_MARKER|abcdef|ghijkl|mnopqr/);
      for (const id of ['snapshot', 'compare:C-001:1:2', 'snapshot-check:commit:0'])
        expect(json.runs[id].problems).toEqual([
          { path: 'src/[redacted].tsx', line: 12, message: '[redacted]' },
        ]);
    }
  },
);

it('FS1 last path resolution redacts dot segments and separators in both state doors', async () => {
  vi.stubEnv('FS1_RESOLVED_SECRET', 'abc/defghi');
  const f = await fixture();
  f.runner.record('snapshot', {
    state: 'failed',
    problems: resolvedPaths.map((path) => ({
      path,
      line: 12,
      message: 'Fix label',
    })),
  });
  for (const path of ['/api/state', '/api/studio']) {
    const json = await (await f.call(path)).json();
    expect(json.runs.snapshot.problems).toEqual(resolvedFindings);
    expect(JSON.stringify(json.runs)).not.toContain('abc/defghi');
  }
});
