import type { ChildProcess } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { copyFileSync, existsSync, mkdirSync, realpathSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, expect, it, vi } from 'vitest';
import { startAgentTurn } from './commands/ui/chat/launch-input.ts';
import { agentStart } from './commands/ui/chat/process.ts';
import type { Start } from './commands/ui/runner.ts';
import { clearProducts, product } from './test/autopilot-fixture.ts';

const turn = { chatId: 'test', agent: 'claude', purpose: 'send' } as const;
const command = (): Parameters<Start>[0] => ({
  program: 'pnpm',
  args: ['exec', 'claude'],
  json: true,
});
const child = () => new EventEmitter() as ChildProcess;
afterAll(clearProducts);

it('gives simultaneous launches separate output directories and removes each when it closes', () => {
  const folder = product();
  const start = vi.fn<Start>(child);
  const runs = (['coding', 'tests', 'fixes'] as const).map((work) =>
    startAgentTurn(start, command(), folder, turn, work),
  );
  const paths = start.mock.calls.map(([spec]) => spec.env?.CLAUDE_CODE_TMPDIR as string);
  expect(new Set(paths).size).toBe(3);
  const parent = realpathSync.native(tmpdir());
  for (const path of paths) expect(dirname(realpathSync.native(path))).toBe(parent);
  runs.forEach((run, index) => {
    expect(existsSync(paths[index] as string)).toBe(true);
    run.emit('close');
    expect(existsSync(paths[index] as string)).toBe(false);
  });
});

it('keeps other steps and adapters off the override', () => {
  const folder = product();
  const start = vi.fn<Start>(child);
  for (const work of ['loop', 'planning', 'design', 'validation'] as const)
    startAgentTurn(start, command(), folder, turn, work);
  for (const agent of ['codex', 'opencode'] as const)
    startAgentTurn(start, command(), folder, { ...turn, agent }, 'coding');
  expect(start).toHaveBeenCalledTimes(6);
  for (const [invocation] of start.mock.calls) expect(invocation.env).toBeUndefined();
});

it('removes the output directory if the launcher throws', () => {
  const folder = product();
  const start = vi.fn<Start>((spec) => {
    expect(existsSync(spec.env?.CLAUDE_CODE_TMPDIR as string)).toBe(true);
    throw new Error('start failed');
  });
  expect(() => startAgentTurn(start, command(), folder, turn, 'coding')).toThrow('start failed');
  expect(existsSync(start.mock.calls[0]?.[0].env?.CLAUDE_CODE_TMPDIR as string)).toBe(false);
});

it('passes the fresh directory to the native Claude executable in place of the inherited temp directory', async () => {
  const base = product();
  const folder = join(base, 'product');
  const bins = join(base, 'bin');
  mkdirSync(folder);
  mkdirSync(bins);
  const executable = join(bins, process.platform === 'win32' ? 'claude.exe' : 'claude');
  if (process.platform === 'win32') copyFileSync(process.execPath, executable);
  else symlinkSync(process.execPath, executable);
  const start = agentStart(folder, {
    PATH: bins,
    SystemRoot: process.env.SystemRoot,
    claude_code_tmpdir: 'inherited',
  });
  const launch = command();
  launch.args.push('-p', 'process.env.CLAUDE_CODE_TMPDIR');
  const run = startAgentTurn(start, launch, folder, turn, 'coding');
  let stdout = '';
  run.stdout?.on('data', (data: Buffer) => {
    stdout += data.toString();
  });
  expect(await once(run, 'close')).toEqual([0, null]);
  expect(dirname(stdout.trim())).toBe(realpathSync.native(tmpdir()));
});
