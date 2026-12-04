// The selector's one real command, offline (S3c): the studio's agent launcher starts the exact
// fresh Claude turn the selector runs, as a stub `claude` outside the product that answers in shape.
// Never a live agent.
import {
  copyFileSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cliSelector } from './commands/prototype/selector-run.ts';

const STUB = `
import { appendFileSync } from 'node:fs';
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { input += chunk; });
process.stdin.on('end', () => {
  appendFileSync(process.env.STUB_LOG, JSON.stringify({ args: process.argv.slice(2), input, session: process.env.CLAUDECODE ?? process.env.CLAUDE_CODE_ENTRYPOINT ?? null }) + '\\n');
  const text = JSON.stringify({ picks: [{ scene: 'app.home', look: 'neutral.light.es', reason: 'Spanish is longer.' }] });
  for (const line of [
    { type: 'system', subtype: 'init', session_id: 'stub' },
    { type: 'assistant', message: { content: [{ type: 'text', text }] } },
    { type: 'result', subtype: 'success', is_error: false, result: text },
  ]) process.stdout.write(JSON.stringify(line) + '\\n');
});
`;

let sandbox: string;
// No test reads the real home's secret folders or ~/.codex: the home is the test's own.
const emptyHome = mkdtempSync(join(tmpdir(), 'selector-launch-home-'));
beforeEach(() => {
  vi.stubEnv('HOME', emptyHome);
  vi.stubEnv('USERPROFILE', emptyHome);
  vi.stubEnv('CODEX_HOME', emptyHome);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(sandbox, { recursive: true, force: true });
});

/** A `claude` in its own folder: npm's Windows shim over a node beside it, or a POSIX script. */
function stubClaude(bins: string) {
  mkdirSync(bins);
  writeFileSync(join(bins, 'stub.mjs'), STUB);
  if (process.platform === 'win32') {
    const node = join(bins, 'node.exe');
    try {
      linkSync(process.execPath, node);
    } catch {
      copyFileSync(process.execPath, node);
    }
    writeFileSync(join(bins, 'claude.cmd'), '@"%_prog%" "%dp0%\\stub.mjs" %*\r\n');
  } else {
    symlinkSync(process.execPath, join(bins, 'node'));
    writeFileSync(
      join(bins, 'claude'),
      `#!/bin/sh\nexec "${join(bins, 'node')}" "${join(bins, 'stub.mjs')}" "$@"\n`,
      {
        mode: 0o755,
      },
    );
  }
}

it('runs both fresh read-only turns through the real launcher and records the stub agent picks', async () => {
  sandbox = realpathSync(mkdtempSync(join(tmpdir(), 'selector-launch-')));
  const root = join(sandbox, 'product');
  const bins = join(sandbox, 'bins');
  mkdirSync(join(root, 'plan'), { recursive: true });
  writeFileSync(
    join(root, 'plan', 'agents.md'),
    '---\ndefault: claude\nwork: {}\nmodel: { validation: sonnet-5.5 }\nlevel: guide\n---\n',
  );
  stubClaude(bins);
  const log = join(sandbox, 'log.jsonl');
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !['CI', 'VITEST', 'PATH', 'Path'].includes(key)),
  );
  const select = cliSelector(root, {
    ...env,
    PATH: bins,
    STUB_LOG: log,
    HOME: sandbox,
    USERPROFILE: sandbox,
    APPDATA: sandbox,
    // The builder's own Claude Code session, when an agent runs the snapshot: never passed on.
    CLAUDECODE: '1',
    CLAUDE_CODE_ENTRYPOINT: 'cli',
  });
  const record = await select(root, {
    diff: '',
    scenes: [{ key: 'app.home', surface: 'app', view: 'Home' }],
    floor: ['neutral.light.en'],
    looks: ['neutral.light.en', 'neutral.light.es'],
    misses: [],
  });
  expect(record.skipped).toBeUndefined();
  expect(record.turns.map((turn) => [turn.model, turn.state])).toEqual([
    ['sonnet-5.5', 'done'],
    ['sonnet-5.5', 'done'],
  ]);
  expect(record.picks).toEqual([
    { scene: 'app.home', look: 'neutral.light.es', reason: 'Spanish is longer.', turn: 1 },
  ]);
  expect(record.dropped).toEqual([
    { scene: 'app.home', look: 'neutral.light.es', turn: 2, why: 'repeat' },
  ]);
  const runs = readFileSync(log, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  expect(runs).toHaveLength(2);
  for (const { args } of runs) {
    expect(args).toEqual(
      expect.arrayContaining(['-p', '--permission-mode', 'dontAsk', '--model', 'sonnet-5.5']),
    );
    expect(args).not.toContain('--resume');
  }
  expect(runs.map((run) => run.session)).toEqual([null, null]);
  expect(runs[1].input).toContain('Another reviewer already picked');
}, 60_000);
