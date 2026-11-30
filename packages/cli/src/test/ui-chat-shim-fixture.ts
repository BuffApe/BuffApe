import { type ChildProcess, execFile, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { expect } from 'vitest';
import { agentStart } from '../commands/ui/chat/process.ts';
import {
  type ProcessIdentity,
  processFacts,
  sameProcess,
} from '../commands/ui/chat/process-facts.ts';
import { stopTree } from '../commands/ui/runner.ts';

export const sandbox = resolve('.ape/u2-shim-tests');
export const execute = promisify(execFile);

export async function until(check: () => boolean | Promise<boolean>): Promise<void> {
  const limit = Date.now() + 12000;
  while (!(await check()) && Date.now() < limit) await new Promise((done) => setTimeout(done, 40));
  expect(await check()).toBe(true);
}

export function fixture() {
  const folder = mkdtempSync(join(sandbox, 'shim-'));
  const root = join(folder, 'product');
  const bin = join(folder, 'global');
  mkdirSync(root);
  mkdirSync(bin);
  const ready = join(root, 'agent.json');
  const edit = join(root, 'edited.txt');
  const script = join(bin, 'agent.cjs');
  writeFileSync(
    script,
    `const fs = require('node:fs');
    fs.writeFileSync(${JSON.stringify(ready)}, JSON.stringify({pid:process.pid}));
    process.stdin.resume();
    setInterval(() => fs.appendFileSync(${JSON.stringify(edit)}, '.'), 40);`,
  );
  const shim = join(bin, 'claude.cmd');
  writeFileSync(shim, `@echo off\r\n"${process.execPath}" "${script}"\r\n`);
  const SystemRoot = process.env.SystemRoot ?? 'C:\\Windows';
  const env = { SystemRoot, PATH: [bin, join(SystemRoot, 'System32')].join(delimiter) };
  return { folder, root, bin, shim, script, ready, edit, env };
}

export function copyNode(path: string): void {
  copyFileSync(process.execPath, path);
}
export function agentPid(path: string): number {
  return JSON.parse(readFileSync(path, 'utf8')).pid;
}

export function start(f: ReturnType<typeof fixture>, args: string[] = []) {
  return agentStart(f.root, f.env)(
    { program: 'pnpm', args: ['exec', 'claude', ...args], json: true },
    f.root,
  );
}

export async function facts(pid: number): Promise<ProcessIdentity> {
  const value = await processFacts(pid);
  if (!value) throw new Error('process identity unavailable');
  return value;
}

export async function cleanup(identity: ProcessIdentity): Promise<void> {
  if (sameProcess(await processFacts(identity.pid), identity))
    stopTree({ pid: identity.pid } as ChildProcess, true, true);
  await until(async () => (await processFacts(identity.pid)) === null);
}

/** Kill just this process: taskkill /T would hide the orphan the test must observe. */
export function crash(pid: number): void {
  const result = spawnSync('taskkill', ['/PID', String(pid), '/F'], {
    windowsHide: true,
    stdio: 'ignore',
  });
  expect(result.status).toBe(0);
}

export async function launchStudio(
  f: ReturnType<typeof fixture>,
  stopOnExit = false,
): Promise<{ id: string; pid: number }> {
  const module = pathToFileURL(resolve('src/commands/ui/chat/turn.ts')).href;
  const launcher = pathToFileURL(resolve('src/commands/ui/chat/process.ts')).href;
  // A Node stand-in needs a detached wrapper to survive the studio, like native Claude did.
  const studio = `
    import cp from 'node:child_process'; import {syncBuiltinESMExports} from 'node:module';
    import {writeFileSync} from 'node:fs';
    const spawn = cp.spawn;
    cp.spawn = (...args) => { const i = Array.isArray(args[1]) ? 2 : 1;
      args[i] = {...args[i], detached:true}; return spawn(...args); };
    syncBuiltinESMExports();
    const {ChatEngine} = await import(${JSON.stringify(module)});
    const {agentStart} = await import(${JSON.stringify(launcher)});
    const root = process.argv[1], env = JSON.parse(process.argv[2]);
    const launch = agentStart(root, env); let wrapper;
    const engine = new ChatEngine(root, {detect:async()=>[{id:'claude',state:'ready'}],
      start:(spec,cwd,turn,work)=>{ wrapper=launch(spec,cwd,turn,work); return wrapper; }});
    const chat = await engine.create({work:'loop',page:'plan'});
    await engine.send(chat.id, 'Work');
    writeFileSync(root+'/studio.json', JSON.stringify({id:chat.id,pid:wrapper.pid}));
    if (${stopOnExit}) process.on('exit', () => { void engine.stopAll(true); });
    process.exit(0);
  `;
  await execute(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '-e', studio, f.root, JSON.stringify(f.env)],
    { cwd: process.cwd(), windowsHide: true, timeout: 20000 },
  );
  return JSON.parse(readFileSync(join(f.root, 'studio.json'), 'utf8')) as {
    id: string;
    pid: number;
  };
}
