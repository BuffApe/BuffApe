/**
 * ACP turns through the studio's own engine (`ChatEngine`): a product in its own git repository
 * whose main commits its agents file, stand-ins for the agents' commands on PATH outside it, and a
 * start that runs the real bridge launch (`agentStart`) with AC1b's fake agent in the agent's
 * place. Tests only.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join, resolve, sep } from 'node:path';
import type { AgentsFile, Attachment, Chat } from '@buffcore/contracts/workbench';
import { expect, vi } from 'vitest';
import { writeAgentsFile } from '../commands/agents-file.ts';
import type { Repo } from '../commands/agents-verified.ts';
import { ACP_BRIDGE } from '../commands/ui/chat/acp-bridge-path.ts';
import { studioRepo } from '../commands/ui/chat/acp-launch.ts';
import { agentStart } from '../commands/ui/chat/process.ts';
import { ChatEngine } from '../commands/ui/chat/turn.ts';
import type { Active } from '../commands/ui/chat/turn-state.ts';
import type { Start } from '../commands/ui/runner.ts';
import { fake } from './acp-turn-helper.ts';
import { initFixtureGit } from './fixture-git.ts';

/** One sandbox per test file: files run in parallel. */
let sandbox = '';
const engines: ChatEngine[] = [];

export const git = (root: string, ...args: string[]) =>
  execFileSync('git', args, { cwd: root, stdio: 'pipe', windowsHide: true, encoding: 'utf8' });

export function commit(root: string, message: string): void {
  git(root, 'add', '-A');
  const quiet = ['-c', `core.hooksPath=${join(root, '.no-hooks')}`, '-c', 'commit.gpgSign=false'];
  git(root, ...quiet, 'commit', '-qm', message);
}

/** The sandbox, and stand-ins for `copilot` and `cline` on PATH, outside every product. */
export function setUp(): void {
  mkdirSync(resolve('.ape'), { recursive: true });
  sandbox = mkdtempSync(resolve('.ape/acp-engine-'));
  const bin = join(sandbox, 'bin');
  mkdirSync(bin, { recursive: true });
  for (const name of ['copilot', 'cline'])
    if (process.platform === 'win32') writeFileSync(join(bin, `${name}.exe`), '');
    else writeFileSync(join(bin, name), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  vi.stubEnv('PATH', `${bin}${delimiter}${process.env.PATH ?? ''}`);
}

/**
 * Ends every engine (each waits for its turns' checks), then removes the sandbox, even after a
 * failed test: a stuck engine has 8 s, and a file still held gets a few tries.
 */
export async function tearDown(): Promise<void> {
  // Settled, never thrown: nothing here skips the removal below.
  const ended = Promise.allSettled(engines.splice(0).map((engine) => engine.shutdown()));
  await Promise.race([ended, new Promise((done) => setTimeout(done, 8_000).unref())]);
  vi.unstubAllEnvs();
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside the worktree');
  rmSync(sandbox, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

/**
 * A product whose main commits its agents file (`copilot` added for design unless told). Skip
 * permission prompts is off unless told: a file that never names it is on, and these tests drive
 * the card a person answers.
 */
export async function product(settings: Partial<AgentsFile> = {}): Promise<string> {
  const root = realpathSync(mkdtempSync(join(sandbox, 'product-')));
  initFixtureGit(root);
  writeFileSync(join(root, '.gitignore'), '.ape/\nacp-log.jsonl\n');
  await writeAgentsFile(root, {
    default: 'claude',
    work: { design: 'copilot' },
    level: 'guide',
    added: ['copilot'],
    neverAsk: false,
    ...settings,
  } as AgentsFile);
  commit(root, 'agents');
  return root;
}

/** The engine, its bridge running the fake agent's `scenario` in place of the agent's command. */
export function engineFor(root: string, scenario: string, repo?: Repo): ChatEngine {
  const real = agentStart(root);
  const start: Start = (spec, cwd) => {
    if (spec.args[1] === ACP_BRIDGE) {
      const file = spec.args[2] as string;
      const written = JSON.parse(readFileSync(file, 'utf8'));
      const args = [fake, scenario];
      writeFileSync(file, JSON.stringify({ ...written, command: process.execPath, args }));
    }
    return real(spec, cwd);
  };
  const engine = new ChatEngine(root, {
    start,
    detect: async () => [{ id: 'copilot', state: 'ready' }],
    repo,
  });
  engines.push(engine);
  return engine;
}

/** One design turn's handles; `send` again for a second turn. */
export async function acpChat(root: string, scenario: string) {
  const engine = engineFor(root, scenario, await studioRepo(root));
  const chat = await engine.create({ work: 'design', page: 'prototype' });
  const saved = () => engine.store.get(chat.id) as Chat;
  return {
    engine,
    chat,
    saved,
    send: (text = 'Go.', attachments: Attachment[] = []) => engine.send(chat.id, text, attachments),
    run: () => [...engine.active.values()].find((run) => run.chat.id === chat.id) as Active,
    ended: () =>
      vi.waitFor(() => expect(saved().state).not.toBe('running'), {
        timeout: 30_000,
        interval: 50,
      }),
    /** The system lines and errors the person reads. */
    lines: () => saved().messages.map((message) => message.text ?? ''),
  };
}

/** The fake agent's log of what the bridge sent it, in the product folder. */
export const agentLog = (root: string): { method: string; params: Record<string, unknown> }[] =>
  readFileSync(join(root, 'acp-log.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));

export const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
