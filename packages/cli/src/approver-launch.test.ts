// The approver's one real command for each agent, offline (S4, S3d): the studio's launcher starts
// the exact fresh turn the approver runs, as a stub `claude` or `codex` outside the product, and the
// building turn's session variables never reach it. Never a live agent.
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
import { afterEach, expect, it, vi } from 'vitest';
import { cliApprover, runApprover } from './commands/prototype/approver.ts';
import { agentStart } from './commands/ui/chat/process.ts';
import { codexReady } from './test/fresh-fixture.ts';

const STUB = `
import { spawn } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
if (process.env.STUB_HANG) {
  // A turn that never answers, with a child of its own: the tree a timeout must stop.
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  writeFileSync(process.env.STUB_HANG, String(child.pid));
  setInterval(() => {}, 1000);
}
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { input += chunk; });
process.stdin.on('end', () => {
  if (process.env.STUB_HANG) return;
  const session = Object.keys(process.env).filter((key) =>
    /^(CLAUDECODE|CLAUDE_CODE_|CODEX_(?!HOME$))/i.test(key));
  const record = { args: process.argv.slice(2), input, session, codexHome: process.env.CODEX_HOME ?? null };
  appendFileSync(process.env.STUB_LOG, JSON.stringify(record) + '\\n');
  const text = JSON.stringify({ decision: 'approve', reason: 'Every check passed.' });
  const lines = process.argv[2] === 'exec'
    ? [
        { type: 'thread.started', thread_id: 'fresh-codex-1' },
        { type: 'item.completed', item: { type: 'agent_message', text } },
        { type: 'turn.completed' },
      ]
    : [
        { type: 'system', subtype: 'init', session_id: 'fresh-1' },
        { type: 'assistant', message: { content: [{ type: 'text', text }] } },
        { type: 'result', subtype: 'success', is_error: false, result: text, session_id: 'fresh-1' },
      ];
  for (const line of lines) process.stdout.write(JSON.stringify(line) + '\\n');
});
`;

let sandbox: string;
afterEach(() => rmSync(sandbox, { recursive: true, force: true }));

/** An agent in its own folder: npm's Windows shim over a node beside it, or a POSIX script
 * naming its folder in full: PATH holds only this folder, so it has no `dirname`. */
function stubAgent(bins: string, name: string) {
  mkdirSync(bins);
  writeFileSync(join(bins, 'stub.mjs'), STUB);
  if (process.platform === 'win32') {
    const node = join(bins, 'node.exe');
    try {
      linkSync(process.execPath, node);
    } catch {
      copyFileSync(process.execPath, node);
    }
    writeFileSync(join(bins, `${name}.cmd`), '@"%_prog%" "%dp0%\\stub.mjs" %*\r\n');
  } else {
    symlinkSync(process.execPath, join(bins, 'node'));
    writeFileSync(
      join(bins, name),
      `#!/bin/sh\nexec "${join(bins, 'node')}" "${join(bins, 'stub.mjs')}" "$@"\n`,
      { mode: 0o755 },
    );
  }
}

/** One approval through the real launcher, with the building turn's session in the environment. */
async function approveWith(agent: 'claude' | 'codex') {
  const codexHome = codexReady();
  sandbox = realpathSync(mkdtempSync(join(tmpdir(), 'approver-launch-')));
  const root = join(sandbox, 'product');
  const bins = join(sandbox, 'bins');
  mkdirSync(join(root, 'plan'), { recursive: true });
  writeFileSync(
    join(root, 'plan', 'agents.md'),
    `---\ndefault: ${agent}\nwork: {}\nmodel: { validation: ${agent === 'codex' ? 'gpt-5.5' : 'sonnet-5.5'} }\nlevel: guide\n---\n`,
  );
  stubAgent(bins, agent);
  const log = join(sandbox, 'log.jsonl');
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) =>
        !['CI', 'VITEST', 'PATH', 'Path', 'APPDATA', 'LOCALAPPDATA', 'CODEX_HOME'].includes(key),
    ),
  );
  const approve = cliApprover(root, {
    ...env,
    PATH: bins,
    STUB_LOG: log,
    HOME: sandbox,
    USERPROFILE: sandbox,
    CLAUDECODE: '1',
    CLAUDE_CODE_ENTRYPOINT: 'cli',
    CODEX_THREAD_ID: 'the-builders-thread',
    CODEX_SANDBOX: 'seatbelt',
    CODEX_INTERNAL_ORIGINATOR: 'builder',
    ...(agent === 'codex' ? { CODEX_HOME: codexHome } : {}),
  });
  const result = await approve({
    change: 'C-001',
    version: 2,
    report: 'prototype/snapshots/abc',
    diff: '',
    critique: '# Critique',
  });
  const runs = readFileSync(log, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  expect(runs).toHaveLength(1);
  expect(runs[0].session).toEqual([]);
  // Codex's sign-in folder is on the allowlist; the Claude case carries none.
  expect(runs[0].codexHome).toBe(agent === 'codex' ? codexHome : null);
  expect(runs[0].input).toContain('C-001');
  return { result, args: runs[0].args as string[], root };
}

it('runs one fresh read-only Claude approver turn through the real launcher, in its own session', async () => {
  const { result, args } = await approveWith('claude');
  expect(result).toEqual({
    state: 'done',
    decision: 'approve',
    reason: 'Every check passed.',
    agent: 'claude',
    model: 'sonnet-5.5',
    session: 'fresh-1',
  });
  expect(args).toEqual(
    expect.arrayContaining(['-p', '--permission-mode', 'dontAsk', '--model', 'sonnet-5.5']),
  );
  expect(args).not.toContain('--resume');
  expect(args).toEqual(expect.arrayContaining(['--disallowedTools', 'Edit', 'Write']));
}, 60_000);

it('runs one fresh read-only Codex approver turn through the real launcher, in its own session', async () => {
  const { result, args } = await approveWith('codex');
  expect(result).toEqual({
    state: 'done',
    decision: 'approve',
    reason: 'Every check passed.',
    agent: 'codex',
    model: 'gpt-5.5',
    session: 'fresh-codex-1',
  });
  const settings = args.filter((_, index) => args[index - 1] === '-c');
  expect(args.slice(0, 6)).toEqual([
    'exec',
    '--ephemeral',
    '--ignore-user-config',
    '--ignore-rules',
    '-s',
    'read-only',
  ]);
  expect(args).not.toContain('resume');
  expect(args.join(' ')).toContain('--disable apps --disable plugins --disable hooks');
  if (process.platform === 'win32') expect(args).toContain('windows.sandbox="elevated"');
  // The sandbox mode alone: Codex refuses it beside a permission profile override.
  expect(
    settings.some((value) =>
      /default_permissions|permission_profile|sandbox_mode|projects=/.test(value),
    ),
  ).toBe(false);
  expect(args).not.toContain('--dangerously-bypass-approvals-and-sandbox');
  expect(args.slice(-2)).toEqual(['--json', '-']);
  expect(args).toEqual(expect.arrayContaining(['-m', 'gpt-5.5']));
  expect(settings).toEqual(
    expect.arrayContaining([
      'approval_policy="never"',
      'mcp_servers.ape.enabled=false',
      'web_search="disabled"',
    ]),
  );
}, 60_000);

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

it('stops the fresh turn’s whole process tree when it runs out of time', async () => {
  sandbox = realpathSync(mkdtempSync(join(tmpdir(), 'approver-kill-')));
  const root = join(sandbox, 'product');
  const bins = join(sandbox, 'bins');
  mkdirSync(join(root, 'plan'), { recursive: true });
  stubAgent(bins, 'codex');
  codexReady();
  const pidFile = join(sandbox, 'grandchild.pid');
  const start = agentStart(root, {
    PATH: bins,
    SystemRoot: process.env.SystemRoot,
    STUB_HANG: pidFile,
  });
  const settings = { default: 'codex', work: {} } as never;
  const input = { change: 'C-001', version: 2, report: 'r', diff: '', critique: '' };
  const done = runApprover(input, { root, start, settings, env: {}, seconds: 4 });
  await vi.waitFor(() => expect(readFileSync(pidFile, 'utf8')).toMatch(/^[0-9]+$/), {
    timeout: 4000,
  });
  const grandchild = Number(readFileSync(pidFile, 'utf8'));
  expect(alive(grandchild)).toBe(true);
  expect(await done).toEqual({ state: 'timeout', agent: 'codex' });
  await vi.waitFor(() => expect(alive(grandchild)).toBe(false), { timeout: 10_000 });
}, 60_000);
