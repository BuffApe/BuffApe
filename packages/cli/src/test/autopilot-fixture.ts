import type { ChildProcess } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { PassThrough } from 'node:stream';
import type { NewChat } from '@buffcore/contracts/workbench';
import { expect } from 'vitest';
import type { MergeTools } from '../commands/change-merge.ts';
import { finishAutopilot as finishEndedAutopilot } from '../commands/ui/autopilot.ts';
import { automaticMerge as mergeEndedTurn } from '../commands/ui/autopilot-merge.ts';
import type { TurnPerson } from '../commands/ui/chat/person.ts';
import { endTurn } from '../commands/ui/chat/recorded-turn.ts';
import { ChatStore } from '../commands/ui/chat/store.ts';
import { ChatEngine, type ChatEngineOptions } from '../commands/ui/chat/turn.ts';
import type { Active } from '../commands/ui/chat/turn-state.ts';
import { localIdentity } from '../commands/ui/host.ts';
import { writeBrand } from './brand-fixture.ts';

export const sandbox = resolve('.ape/u19-autopilot');
const roots: string[] = [];
export function clearProducts() {
  for (const root of roots.splice(0)) {
    if (!root.startsWith(`${sandbox}${sep}`) || !sandbox.startsWith(`${process.cwd()}${sep}`))
      throw new Error('outside worktree');
    rmSync(root, { recursive: true, force: true });
  }
}
export const git = (root: string, ...args: string[]) =>
  execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: 'pipe',
    windowsHide: true,
  }).trim();
export function put(root: string, file: string, text: string) {
  mkdirSync(join(root, file, '..'), { recursive: true });
  writeFileSync(join(root, file), text);
}
export function commit(root: string) {
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'fixture');
  return git(root, 'rev-parse', 'HEAD');
}
export function product(level = 'auto') {
  mkdirSync(sandbox, { recursive: true });
  const root = mkdtempSync(join(sandbox, 'product-'));
  roots.push(root);
  git(root, 'init', '-qb', 'main');
  git(root, 'config', 'user.email', 'person@example.test');
  git(root, 'config', 'user.name', 'Person');
  git(root, 'config', 'core.hooksPath', '.no-hooks');
  git(root, 'config', 'core.autocrlf', 'false');
  // A snapshot folder is a whole commit's name: a long checkout path needs git's long paths (Windows).
  git(root, 'config', 'core.longpaths', 'true');
  put(root, '.gitignore', '.ape/\n');
  put(
    root,
    'buffcore.config.ts',
    "export default { agents: { protected: ['/protected.ts'], hidden: [], owners: [] } };\n",
  );
  put(root, 'plan/agents.md', `---\ndefault: claude\nwork: {}\nlevel: ${level}\n---\n`);
  writeBrand(root);
  commit(root);
  return root;
}

export function automaticMerge(
  root: string,
  change: string,
  person: TurnPerson | undefined,
  allowed: () => boolean,
  tools?: MergeTools,
  agent?: string,
  signal?: AbortSignal,
) {
  if (person?.merge) return mergeEndedTurn(root, change, person, allowed, tools, agent, signal);
  const store = new ChatStore(root);
  const chat = store.create({ page: 'work', work: 'coding', change }, 'codex');
  endTurn(chat, Date.now(), 0, false);
  store.save(chat);
  return mergeEndedTurn(root, change, person, allowed, tools, agent, signal, chat.id);
}

export function finishAutopilot(root: string, run: Active, store: ChatStore) {
  if (!run.person?.merge) endTurn(run.chat, Date.now(), 0, false);
  return finishEndedAutopilot(root, run, store);
}

export function fixtureEngine(
  root: string,
  options: { detect?: ChatEngineOptions['detect']; beforeStart?: () => void } = {},
) {
  let child: ChildProcess;
  const engine = new ChatEngine(root, {
    detect: options.detect ?? (async () => [{ id: 'claude', state: 'ready' }]),
    start: () => {
      options.beforeStart?.();
      child = Object.assign(new EventEmitter(), {
        stdin: new PassThrough(),
        stdout: new PassThrough(),
        stderr: new PassThrough(),
      }) as unknown as ChildProcess;
      return child;
    },
  });
  const completed = new Map<string, () => void>();
  const checkpoint = engine.store.checkpoint.bind(engine.store);
  engine.store.checkpoint = (chat) => {
    checkpoint(chat);
    if (chat.state === 'running' || !chat.messages.some((entry) => entry.end)) return;
    completed.get(chat.id)?.();
    completed.delete(chat.id);
  };
  const turn = async (
    body: NewChat,
    write: () => void | Promise<void>,
    person: Parameters<ChatEngine['send']>[4] = { identity: localIdentity(), hosted: false },
    failed: boolean | string = false,
  ) => {
    const chat = await engine.create(body);
    const finished = Promise.withResolvers<void>();
    completed.set(chat.id, finished.resolve);
    expect(await engine.send(chat.id, 'Continue', [], false, person)).toBe(true);
    const current = child;
    await write();
    const result =
      typeof failed === 'string'
        ? failed
        : failed
          ? '{"type":"result","subtype":"error","is_error":true,"result":"fixture failure"}'
          : readFileSync(new URL('../fixtures/chat/claude.jsonl', import.meta.url), 'utf8');
    current.stdout?.emit('data', result);
    current.emit('close', failed ? 1 : 0);
    await finished.promise;
    return engine.get(chat.id);
  };
  return { engine, turn };
}
