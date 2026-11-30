import './test/without-studio-lock.ts';
import { type ChildProcess, execFile, spawn } from 'node:child_process';
import './test/ui-chat-shims.cases.ts';
import './test/ui-studio-lock.cases.ts';
import './test/ui-studio-retry.cases.ts';
import './test/ui-chat-records.cases.ts';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { PassThrough } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { type Chat, stopAnswer } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import * as orphans from './commands/ui/chat/orphans.ts';
import {
  busyError,
  forgetUnprovenTurn,
  recordTurn,
  recoverRecorded,
  treeBusy,
} from './commands/ui/chat/orphans.ts';
import * as processModule from './commands/ui/chat/process-facts.ts';
import {
  type ProcessIdentity,
  processFacts,
  processLives,
} from './commands/ui/chat/process-facts.ts';
import { en } from './commands/ui/chat/prompt.en.ts';
import { es } from './commands/ui/chat/prompt.es.ts';
import { t } from './commands/ui/chat/prompt.ts';
import { chatRoutes } from './commands/ui/chat/routes.ts';
import { ChatStore } from './commands/ui/chat/store.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { type Start, stopTree } from './commands/ui/runner.ts';

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();
  return {
    ...actual,
    readFileSync: vi.fn(actual.readFileSync),
    writeFileSync: vi.fn(actual.writeFileSync),
  };
});

const sandbox = resolve('.ape/u2-process-tests');
mkdirSync(sandbox, { recursive: true });
const children: ChildProcess[] = [];
const execute = promisify(execFile);
const ready = async () => [{ id: 'claude' as const, state: 'ready' as const }];
const root = () => {
  const folder = mkdtempSync(join(sandbox, 'product-'));
  return folder;
};
const engine = (folder: string, options: ConstructorParameters<typeof ChatEngine>[1] = {}) =>
  new ChatEngine(folder, { start: vi.fn(), detect: ready, ...options });

async function until(check: () => boolean | Promise<boolean>): Promise<void> {
  const limit = Date.now() + 8000;
  while (!(await check()) && Date.now() < limit) await new Promise((done) => setTimeout(done, 30));
  expect(await check()).toBe(true);
}

async function facts(pid: number): Promise<ProcessIdentity> {
  const identity = await (pid === process.pid ? processModule.studioFacts() : processFacts(pid));
  expect(identity).toBeTruthy();
  return identity as ProcessIdentity;
}

function child(): ChildProcess {
  const result = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    cwd: sandbox,
    detached: process.platform !== 'win32',
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  children.push(result);
  return result;
}

async function record(store: ChatStore, chat: Chat, identity: ProcessIdentity): Promise<void> {
  chat.state = 'running';
  store.save(chat);
  store.recordProcess(chat.id, {
    ...identity,
    owner: { pid: process.pid, started: `${(await facts(process.pid)).started}0` },
  });
}

afterEach(async () => {
  vi.restoreAllMocks();
  for (const item of children.splice(0)) {
    const identity = item.pid && (await processFacts(item.pid));
    if (identity) {
      stopTree(item, true, true);
      await until(async () => !(await processLives(identity)));
    }
  }
}, 30000);
afterAll(() => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  rmSync(sandbox, { recursive: true, force: true });
}, 30000);

it('finds a real turn orphaned by studio exit and stops its entire tree on restart', async () => {
  const folder = root();
  const grandchild = join(folder, 'descendant.json');
  const agent = join(folder, 'agent.cjs');
  writeFileSync(
    agent,
    `
    const {spawn} = require('node:child_process');
    const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {stdio:'ignore', windowsHide:true});
    require('node:fs').writeFileSync(${JSON.stringify(grandchild)}, JSON.stringify({pid:c.pid}));
    setInterval(() => {}, 1000);
  `,
  );
  const module = pathToFileURL(resolve('src/commands/ui/chat/turn.ts')).href;
  const studio = `
    import {spawn} from 'node:child_process';
    import {writeFileSync} from 'node:fs';
    import {ChatEngine} from ${JSON.stringify(module)};
    const root = process.argv[1];
    const engine = new ChatEngine(root, {
      detect: async () => [{id:'claude', state:'ready'}],
      start: () => spawn(process.execPath, [process.argv[2]], {
        cwd:root, detached:true, windowsHide:true, stdio:['pipe','pipe','pipe']
      })
    });
    const chat = await engine.create({work:'loop', page:'plan'});
    await engine.send(chat.id, 'Work');
    writeFileSync(root + '/chat-id', chat.id);
    process.exit(0);
  `;
  await execute(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '-e', studio, folder, agent],
    {
      cwd: process.cwd(),
      windowsHide: true,
      timeout: 15000,
    },
  );
  const store = new ChatStore(folder);
  const id = readFileSync(join(folder, 'chat-id'), 'utf8');
  const turn = store.process(id);
  expect(turn).toBeTruthy();
  const identity = await facts(typeof turn === 'object' && turn ? turn.pid : 0);
  // The file exists before its writer has finished: wait until it parses.
  let grandchildPid = 0;
  await until(() => {
    try {
      grandchildPid = JSON.parse(readFileSync(grandchild, 'utf8')).pid;
      return true;
    } catch {
      return false;
    }
  });
  const descendant = await facts(grandchildPid);
  try {
    expect(store.get(id)?.state).toBe('running');
    const restarted = engine(folder);
    await until(() => restarted.get(id)?.state === 'failed');
    expect(await processLives(identity)).toBe(false);
    await until(async () => !(await processLives(descendant)));
    expect(restarted.get(id)?.messages.at(-1)?.text).toBe(t('chat.restarted'));
    expect(store.process(id)).toBeNull();
  } finally {
    for (const item of [identity, descendant])
      if (await processLives(item)) stopTree({ pid: item.pid } as ChildProcess, true, true);
  }
}, 30000);

it('uses the existing interruption words when the recorded process is dead', async () => {
  const folder = root();
  const store = new ChatStore(folder);
  const chat = store.create({ work: 'loop', page: 'plan' }, 'claude');
  const item = child();
  const identity = await facts(item.pid as number);
  stopTree(item, true, true);
  await until(async () => !(await processLives(identity)));
  await record(store, chat, identity);
  const restarted = engine(folder);
  await until(() => restarted.get(chat.id)?.state === 'failed');
  const restored = restarted.get(chat.id);
  expect(restored?.state).toBe('failed');
  expect(restored?.messages.at(-1)?.text).toBe(t('chat.interrupted'));
  expect(store.process(chat.id)).toBeNull();
}, 30000);

it('leaves a reused PID alone when the OS start time differs', async () => {
  const folder = root();
  const store = new ChatStore(folder);
  const chat = store.create({ work: 'loop', page: 'plan' }, 'claude');
  const identity = await facts(child().pid as number);
  await record(store, chat, { ...identity, started: `${identity.started}0` });
  const stop = vi.fn();
  const restarted = engine(folder, { stop });
  await until(() => restarted.get(chat.id)?.state === 'failed');
  const restored = restarted.get(chat.id);
  expect(restored?.messages.at(-1)?.text).toBe(t('chat.interrupted'));
  expect(stop).not.toHaveBeenCalled();
  expect(await processLives(identity)).toBe(true);
}, 30000);

it('refuses a new turn in an orphaned process tree, even if its chat state is stale', async () => {
  const folder = root();
  const current = engine(folder);
  const orphan = await current.create({ work: 'loop', page: 'plan' });
  const next = await current.create({ work: 'planning', page: 'plan' });
  await record(current.store, orphan, await facts(child().pid as number));
  expect(await current.send(next.id, 'Work')).toBe(false);
  orphan.state = 'failed';
  current.store.save(orphan);
  expect(await current.send(next.id, 'Work')).toBe(false);
  expect(current.store.get(next.id)?.messages).toHaveLength(0);
}, 30000);

it('keeps another live studio busy without stopping its agent and clears finished records', async () => {
  const folder = root();
  const item = child();
  const start: Start = () => item;
  const first = engine(folder, { start });
  const chat = await first.create({ work: 'loop', page: 'plan' });
  expect(await first.send(chat.id, 'Work')).toBe(true);
  const identity = await facts(item.pid as number);
  expect(first.store.process(chat.id)).toMatchObject(identity);
  const second = engine(folder);
  expect(second.get(chat.id)?.state).toBe('running');
  expect(await second.send(chat.id, 'More')).toBe(false);
  expect(await second.send((await second.create({ work: 'loop', page: 'plan' })).id, 'More')).toBe(
    false,
  );
  expect(await processLives(identity)).toBe(true);
  await first.stop(chat.id);
  await until(() => first.get(chat.id)?.state === 'idle');
  expect(first.store.process(chat.id)).toBeNull();
}, 30000);

it('never reports a surviving process stopped when stopping it fails', async () => {
  const folder = root();
  const store = new ChatStore(folder);
  const chat = store.create({ work: 'loop', page: 'plan' }, 'claude');
  await record(store, chat, await facts(child().pid as number));
  const stop = vi.fn();
  const restarted = engine(folder, { stop });
  expect(restarted.get(chat.id)?.state).toBe('running');
  expect(restarted.get(chat.id)?.messages).toHaveLength(0);
  expect(await restarted.send(chat.id, 'Work')).toBe(false);
  await until(() => stop.mock.calls.length > 0);
}, 30000);

it('checks again before launch when another studio starts a process during preparation', async () => {
  const folder = root();
  const setup = engine(folder);
  const chat = await setup.create({ work: 'loop', page: 'plan' });
  const other = await setup.create({ work: 'loop', page: 'plan' });
  let release = (_value: Awaited<ReturnType<typeof ready>>) => {};
  const found = new Promise<Awaited<ReturnType<typeof ready>>>((done) => {
    release = done;
  });
  const start = vi.fn<Start>(() => child());
  const detect = vi.fn(() => found);
  const waiting = engine(folder, { start, detect });
  const sent = waiting.send(chat.id, 'Work');
  await until(() => detect.mock.calls.length > 0);
  const identity = await facts(child().pid as number);
  await record(setup.store, other, identity);
  release(await ready());
  await sent;
  expect(start).not.toHaveBeenCalled();
  expect(
    waiting
      .get(chat.id)
      ?.messages.filter((message) => !message.end)
      .at(-1)?.text,
  ).toBe(t('chat.busy'));
  expect(await processLives(identity)).toBe(true);
}, 30000);

it('reads injected darwin facts using ps arguments and no shell', async () => {
  const exec = vi.fn(() => ' Fri Nov  6 12:00:00 2026\n');
  const host = { platform: 'darwin' as const, read: vi.fn(), exec };
  expect(await processFacts(42, host)).toEqual({ pid: 42, started: 'Fri Nov  6 12:00:00 2026' });
  expect(exec).toHaveBeenCalledWith('/bin/ps', ['-o', 'lstart=', '-p', '42'], {
    LC_ALL: 'C',
    TZ: 'UTC0',
  });
  exec.mockReturnValueOnce('');
  expect(await processFacts(42, host)).toBeNull();
}, 30000);

it('uses CIM creation dates and passes only SystemRoot and the numeric PID', async () => {
  const exec = vi.fn(() => '12345');
  expect(await processFacts(4, { platform: 'win32', read: vi.fn(), exec })).toEqual({
    pid: 4,
    started: '12345',
  });
  const [file, args, env] = exec.mock.calls[0] as unknown as [string, string[], NodeJS.ProcessEnv];
  expect(file).toMatch(/System32[\\/]WindowsPowerShell[\\/]v1.0[\\/]powershell.exe$/);
  expect(args.join(' ')).toContain('Get-CimInstance Win32_Process');
  expect(args.join(' ')).toContain('CreationDate');
  expect(Object.keys(env).sort()).toEqual(['APE_TURN_PID', 'SystemRoot']);
  expect(env.APE_TURN_PID).toBe('4');
}, 30000);

it('includes the Linux boot ID so a PID and start ticks cannot match across reboots', async () => {
  let boot = '11111111-1111-1111-1111-111111111111';
  const stat = `42 (agent (name)) ${['S', ...Array(18).fill('0'), '123'].join(' ')}`;
  const read = (path: string) => (path.endsWith('/stat') ? stat : boot);
  const host = { platform: 'linux' as const, read, exec: vi.fn() };
  const first = (await processFacts(42, host)) as ProcessIdentity;
  expect(first).toEqual({ pid: 42, started: '123', boot });
  boot = '22222222-2222-2222-2222-222222222222';
  expect(processModule.sameProcess(await processFacts(42, host), first)).toBe(false);
}, 30000);

it('reuses the studio identity object instead of querying it on every turn', async () => {
  const first = await processModule.studioFacts();
  expect(first).toBeTruthy();
  expect(await processModule.studioFacts()).toBe(first);
  expect(await processModule.currentFacts(first as ProcessIdentity)).toBe(first);
}, 30000);

it('starts the engine and holds the tree for malformed JSON or process fields', async () => {
  for (const value of ['{', JSON.stringify({ pid: 'bad', started: null })]) {
    const folder = root();
    const store = new ChatStore(folder);
    const chat = store.create({ work: 'loop', page: 'plan' }, 'claude');
    chat.state = 'running';
    store.save(chat);
    writeFileSync(join(folder, '.ape', 'chats', chat.id, 'process.json'), value);
    const stop = vi.fn();
    const restarted = engine(folder, { stop });
    expect(restarted.get(chat.id)?.state).toBe('running');
    expect(restarted.get(chat.id)?.messages).toHaveLength(0);
    expect(store.process(chat.id)).toBe('unreadable');
    expect(await treeBusy(store, folder, folder)).toBe(true);
    expect((await restarted.busyError(chat.id)).message).toContain(
      `.ape/chats/${chat.id}/process.json`,
    );
    expect(stop).not.toHaveBeenCalled();
  }
}, 30000);

it('does not record or block a turn on a platform without process facts', async () => {
  expect(processModule.factsSupported('freebsd')).toBe(false);
  const exec = vi.fn();
  expect(await processFacts(42, { platform: 'freebsd', read: vi.fn(), exec })).toBeUndefined();
  expect(exec).not.toHaveBeenCalled();
  const store = new ChatStore(root());
  const chat = store.create({ work: 'loop', page: 'plan' }, 'claude');
  vi.spyOn(processModule, 'factsSupported').mockReturnValue(false);
  const stop = vi.fn();
  expect(await recordTurn(store, chat, { pid: 42, exitCode: null } as ChildProcess, stop)).toBe(
    true,
  );
  expect(store.process(chat.id)).toBeNull();
  expect(stop).not.toHaveBeenCalled();
  store.recordProcess(chat.id, { pid: 42, started: '1', owner: { pid: 43, started: '2' } });
  expect(await treeBusy(store, sandbox, sandbox)).toBe(false);
}, 30000);

it('uses honest identification failure words when supported facts cannot be read', async () => {
  const store = new ChatStore(root());
  const chat = store.create({ work: 'loop', page: 'plan' }, 'claude');
  vi.spyOn(processModule, 'processFacts').mockResolvedValue(undefined);
  const stop = vi.fn();
  expect(await recordTurn(store, chat, { pid: 42, exitCode: null } as ChildProcess, stop)).toBe(
    false,
  );
  expect(stop).toHaveBeenCalledOnce();
  expect(chat.messages.at(-1)?.text).toBe(t('chat.processUnknown'));
  expect(chat.messages.at(-1)?.text).not.toBe(t('chat.busy'));
}, 30000);

it('retries an unknown studio identity and permanently caches only a proven identity', async () => {
  const known = { pid: 42, started: '123' };
  const read = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValue(known);
  const studio = processModule.createStudioFacts(read);
  expect(await studio()).toBeUndefined();
  expect(await studio()).toBe(known);
  expect(await studio()).toBe(known);
  expect(read).toHaveBeenCalledTimes(2);
}, 30000);

it('classifies failed queries as unknown, with gone reserved for absence or another identity', async () => {
  const record = { pid: 42, started: '123' };
  expect(await processModule.processState(record, async () => undefined)).toBe('unknown');
  expect(await processModule.processState(record, async () => null)).toBe('gone');
  expect(
    await processModule.processState(record, async () => ({ ...record, started: '456' })),
  ).toBe('gone');
  expect(await processModule.processState(record, async () => record)).toBe('alive');
}, 30000);

it('keeps a missing boot ID or query timeout unknown and recognizes async ps absence', async () => {
  const stat = `42 (agent) ${['S', ...Array(18).fill('0'), '123'].join(' ')}`;
  const read = async (path: string) => {
    if (path.endsWith('/stat')) return stat;
    throw Object.assign(new Error('missing boot ID'), { code: 'ENOENT' });
  };
  expect(await processFacts(42, { platform: 'linux', read, exec: vi.fn() })).toBeUndefined();
  const exec = vi.fn().mockRejectedValue({ code: 'ETIMEDOUT' });
  expect(await processFacts(42, { platform: 'win32', read, exec })).toBeUndefined();
  exec.mockRejectedValue({ code: 1 });
  expect(await processFacts(42, { platform: 'darwin', read, exec })).toBeNull();
}, 30000);

it('coalesces async poll queries for three seconds and retries unknown results immediately', async () => {
  let now = 0;
  const known = { pid: 42, started: '123' };
  let resolve = (_value: processModule.ProcessFacts) => {};
  const waiting = new Promise<processModule.ProcessFacts>((done) => {
    resolve = done;
  });
  const read = vi.fn().mockReturnValueOnce(waiting).mockResolvedValue(known);
  const cache = processModule.createFactsCache(read, () => now);
  const a = cache(42);
  now = 5000;
  const b = cache(42);
  await new Promise((done) => setTimeout(done, 0));
  expect(read).toHaveBeenCalledTimes(1);
  resolve(known);
  expect(await a).toBe(known);
  expect(await b).toBe(known);
  expect(await cache(42)).toBe(known);
  now += 3001;
  await cache(42);
  expect(read).toHaveBeenCalledTimes(2);
  read.mockResolvedValue(undefined);
  expect(await cache(99)).toBeUndefined();
  expect(await cache(99)).toBeUndefined();
  expect(read).toHaveBeenCalledTimes(4);
}, 30000);

function storedTurn() {
  const folder = root();
  const store = new ChatStore(folder);
  const chat = store.create({ work: 'loop', page: 'plan' }, 'claude');
  chat.state = 'running';
  store.save(chat);
  const turn = { pid: 801, started: '1', owner: { pid: 802, started: '2' } };
  store.recordProcess(chat.id, turn);
  return { folder, store, chat, turn };
}

it('does not let a previous stopping marker override a proven live owner', async () => {
  const { store, chat, turn } = storedTurn();
  const stopping = { ...turn, stopping: true };
  store.recordProcess(chat.id, stopping);
  vi.spyOn(processModule, 'processState').mockResolvedValue('alive');
  const stop = vi.fn();
  await recoverRecorded(store, chat.id, stopping, stop);
  expect(stop).not.toHaveBeenCalled();
  expect(store.process(chat.id)).toEqual(stopping);
  expect(store.get(chat.id)?.state).toBe('running');
}, 30000);

it.each(['alive', 'unknown'] as const)(
  'preserves an unknown owner with an %s agent until the next read proves it',
  async (agent) => {
    const { folder, store, chat, turn } = storedTurn();
    const state = vi
      .spyOn(processModule, 'processState')
      .mockImplementation(async (item) => (item.pid === turn.owner.pid ? 'unknown' : agent));
    const facts = vi
      .spyOn(processModule, 'currentFacts')
      .mockResolvedValue(agent === 'alive' ? turn : undefined);
    const stop = vi.fn();
    await recoverRecorded(store, chat.id, turn, stop);
    expect(await treeBusy(store, folder, folder)).toBe(true);
    await forgetUnprovenTurn(store, chat.id, stop);
    expect(store.get(chat.id)?.state).toBe('running');
    expect(store.get(chat.id)?.messages).toHaveLength(0);
    expect(store.process(chat.id)).toEqual(turn);
    expect(stop).not.toHaveBeenCalled();
    state.mockResolvedValue('gone');
    facts.mockResolvedValue(null);
    await recoverRecorded(store, chat.id, turn, stop);
    expect(store.get(chat.id)?.messages.at(-1)?.text).toBe(t('chat.interrupted'));
    expect(await treeBusy(store, folder, folder)).toBe(false);
  },
  30000,
);

it('keeps an unknown agent busy after proving its owner gone until a successful retry', async () => {
  const { folder, store, chat, turn } = storedTurn();
  vi.spyOn(processModule, 'processState').mockImplementation(async (item) =>
    item.pid === turn.owner.pid ? 'gone' : 'unknown',
  );
  const facts = vi.spyOn(processModule, 'currentFacts').mockResolvedValue(undefined);
  const stop = vi.fn();
  await recoverRecorded(store, chat.id, turn, stop);
  await forgetUnprovenTurn(store, chat.id, stop);
  expect(await treeBusy(store, folder, folder)).toBe(true);
  expect(store.process(chat.id)).toEqual(turn);
  expect(store.get(chat.id)?.state).toBe('running');
  facts.mockResolvedValue(null);
  await recoverRecorded(store, chat.id, turn, stop);
  expect(store.get(chat.id)?.state).toBe('failed');
  expect(stop).not.toHaveBeenCalled();
}, 30000);

it('leaves a proven live agent intact on Stop', async () => {
  const { store, chat, turn } = storedTurn();
  vi.spyOn(processModule, 'processState').mockImplementation(async (item) =>
    item.pid === turn.owner.pid ? 'gone' : 'alive',
  );
  const stop = vi.fn();
  await forgetUnprovenTurn(store, chat.id, stop);
  expect(stop).not.toHaveBeenCalled();
  expect(store.process(chat.id)).toEqual(turn);
  expect(store.get(chat.id)?.state).toBe('running');
}, 30000);

const confirmationCases = [
  { owner: 'alive', agent: 'unknown', forget: false },
  { owner: 'unknown', agent: 'alive', forget: false },
  { owner: 'unknown', agent: 'unknown', forget: true },
] as const;

it.each(confirmationCases)(
  'guards confirmed Stop with owner=$owner and agent=$agent',
  async ({ owner, agent, forget }) => {
    const { folder, store, chat, turn } = storedTurn();
    vi.spyOn(processModule, 'processState').mockImplementation(async (item) =>
      item.pid === turn.owner.pid ? owner : agent,
    );
    const stop = vi.fn();
    expect(await forgetUnprovenTurn(store, chat.id, stop)).toBe(forget ? 'confirm' : undefined);
    expect(store.process(chat.id)).toEqual(turn);
    expect(store.get(chat.id)?.state).toBe('running');
    expect(await treeBusy(store, folder, folder)).toBe(true);
    await forgetUnprovenTurn(store, chat.id, stop, true);
    expect(store.process(chat.id)).toEqual(forget ? null : turn);
    expect(store.get(chat.id)?.state).toBe(forget ? 'failed' : 'running');
    expect(await treeBusy(store, folder, folder)).toBe(!forget);
    expect(stop).not.toHaveBeenCalled();
  },
  30000,
);

it.each(confirmationCases)(
  'rereads an unreadable record before confirming owner=$owner and agent=$agent',
  async ({ owner, agent, forget }) => {
    const { store, chat, turn } = storedTurn();
    const read = vi
      .spyOn(store, 'process')
      .mockReturnValueOnce('unreadable')
      .mockReturnValueOnce(turn);
    vi.spyOn(processModule, 'processState').mockImplementation(async (item) =>
      item.pid === turn.owner.pid ? owner : agent,
    );
    const stop = vi.fn();
    await forgetUnprovenTurn(store, chat.id, stop, true);
    expect(read).toHaveBeenCalledTimes(forget ? 4 : 3);
    expect(store.process(chat.id)).toEqual(forget ? null : turn);
    expect(store.get(chat.id)?.state).toBe(forget ? 'failed' : 'running');
    expect(stop).not.toHaveBeenCalled();
  },
  30000,
);

it('names the reachable manual way out, with the holding chat, only for a record it cannot read', async () => {
  const { folder, store, chat, turn } = storedTurn();
  const file = `.ape/chats/${chat.id}/process.json`;
  const state = vi.spyOn(processModule, 'processState').mockResolvedValue('unknown');
  const held = await busyError(store, folder, folder);
  expect(held.message).toBe(t('chat.held', { id: chat.id }));
  expect(held.message).toContain(file);
  expect((await engine(folder).busyError(chat.id)).message).toBe(held.message);
  expect(en['chat.held']).toMatch(/Close that agent, then delete/);
  expect(es['chat.held']).toMatch(/Cierra ese agente y después elimina/);
  state.mockImplementation(async (item) => (item.pid === turn.pid ? 'alive' : 'unknown'));
  expect((await busyError(store, folder, folder)).message).toBe(t('chat.busy'));
  // A live studio's running turn whose agent query timed out is still a running turn.
  state.mockImplementation(async (item) => (item.pid === turn.owner.pid ? 'alive' : 'unknown'));
  expect(store.get(chat.id)?.state).toBe('running');
  expect((await busyError(store, folder, folder)).message).toBe(t('chat.busy'));
  expect(t('chat.busy')).not.toContain('process.json');
});

it.each(['EBUSY', 'EPERM'])(
  'preserves a process record after %s and retries its read',
  async (code) => {
    const { folder, store, chat, turn } = storedTurn();
    const actual = await vi.importActual<typeof import('node:fs')>('node:fs');
    const file = join(folder, '.ape', 'chats', chat.id, 'process.json');
    const read = vi.mocked(fs.readFileSync).mockImplementation(((
      path: fs.PathOrFileDescriptor,
      ...args: unknown[]
    ) => {
      if (String(path) === file) throw Object.assign(new Error('temporary'), { code });
      return Reflect.apply(actual.readFileSync, actual, [path, ...args]);
    }) as typeof fs.readFileSync);
    const stop = vi.fn();
    const restarted = engine(folder, { stop });
    expect(store.process(chat.id)).toBe('unreadable');
    expect(restarted.get(chat.id)?.state).toBe('running');
    expect(await treeBusy(store, folder, folder)).toBe(true);
    await restarted.stop(chat.id);
    expect(actual.readFileSync(file, 'utf8')).toContain('801');
    expect(stop).not.toHaveBeenCalled();
    read.mockImplementation(actual.readFileSync);
    expect(store.process(chat.id)).toEqual(turn);
    vi.spyOn(processModule, 'processState').mockResolvedValue('gone');
    vi.spyOn(processModule, 'currentFacts').mockResolvedValue(null);
    await recoverRecorded(store, chat.id, turn, stop);
    expect(store.get(chat.id)?.state).toBe('failed');
  },
  30000,
);

function fakeChild(): ChildProcess {
  return Object.assign(new EventEmitter(), {
    pid: 2147483000,
    exitCode: null,
    signalCode: null,
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  }) as unknown as ChildProcess;
}

it('checks the exit code before close deterministically, without signalling the PID', async () => {
  const folder = root();
  const item = fakeChild();
  const stop = vi.fn();
  const current = engine(folder, { start: () => item, stop });
  const chat = await current.create({ work: 'loop', page: 'plan' });
  await current.send(chat.id, 'Work');
  vi.useFakeTimers();
  try {
    Object.assign(item, { exitCode: 0 });
    item.emit('exit', 0);
    await current.stop(chat.id);
    expect(current.get(chat.id)?.state).toBe('running');
    expect(stop).not.toHaveBeenCalled();
    item.emit('close', 0);
    expect(current.get(chat.id)?.state).toBe('idle');
  } finally {
    vi.useRealTimers();
  }
}, 30000);

it('finishes a failed turn even when clearing its record throws', async () => {
  const folder = root();
  const item = fakeChild();
  const stop = vi.fn();
  const current = engine(folder, { start: () => item, stop });
  const chat = await current.create({ work: 'loop', page: 'plan' });
  await current.send(chat.id, 'Work');
  const clear = vi.spyOn(current.store, 'clearProcess').mockImplementation(() => {
    throw new Error('locked');
  });
  Object.assign(item, { exitCode: 1 });
  item.emit('close', 1);
  expect(clear).toHaveBeenCalled();
  expect(current.get(chat.id)?.state).toBe('failed');
  await current.stop(chat.id);
  expect(stop).not.toHaveBeenCalled();
}, 30000);

it.each(['link', 'directory'])(
  'treats a %s record as damaged without following links',
  async (kind) => {
    const { folder, store, chat, turn } = storedTurn();
    const file = join(folder, '.ape', 'chats', chat.id, 'process.json');
    const target = join(folder, 'target');
    fs.mkdirSync(target);
    fs.writeFileSync(join(target, 'keep'), 'untouched');
    fs.unlinkSync(file);
    if (kind === 'link')
      fs.symlinkSync(target, file, process.platform === 'win32' ? 'junction' : 'dir');
    else {
      fs.mkdirSync(file);
      fs.writeFileSync(join(file, 'keep'), 'untouched');
    }
    expect(store.process(chat.id)).toBeUndefined();
    const stop = vi.fn();
    const restarted = engine(folder, { stop });
    expect(restarted.get(chat.id)?.state).toBe('failed');
    expect(store.process(chat.id)).toBeNull();
    expect(fs.readFileSync(join(target, 'keep'), 'utf8')).toBe('untouched');
    store.recordProcess(chat.id, turn);
    expect(store.process(chat.id)).toEqual(turn);
    expect(stop).not.toHaveBeenCalled();
  },
  30000,
);

async function stopRequest(current: ChatEngine, id: string, body: unknown) {
  const route = chatRoutes(current).find((item) => item.path === '/api/chats/:id/stop');
  if (!route) throw new Error('missing Stop route');
  return route.handle({ params: { id }, body: async () => body } as unknown as UiRequest);
}

it.each(['facts', 'EACCES'])(
  'keeps an unknown %s record until Stop is explicitly confirmed',
  async (kind) => {
    const { folder, store, chat, turn } = storedTurn();
    const file = join(folder, '.ape', 'chats', chat.id, 'process.json');
    const actual = await vi.importActual<typeof import('node:fs')>('node:fs');
    if (kind === 'EACCES')
      vi.mocked(fs.readFileSync).mockImplementation(((
        path: fs.PathOrFileDescriptor,
        ...args: unknown[]
      ) => {
        if (String(path) === file) throw Object.assign(new Error('persistent'), { code: 'EACCES' });
        return Reflect.apply(actual.readFileSync, actual, [path, ...args]);
      }) as typeof fs.readFileSync);
    vi.spyOn(processModule, 'processState').mockResolvedValue('unknown');
    const stop = vi.fn();
    const restarted = engine(folder, { stop });
    expect(await treeBusy(restarted.store, folder, folder)).toBe(true);
    const answer = await stopRequest(restarted, chat.id, {});
    expect(answer.status).toBe(202);
    expect(stopAnswer.parse(answer.body).confirmation).toBe(t('chat.stopUncertain'));
    expect(actual.readFileSync(file, 'utf8')).toBe(JSON.stringify(turn));
    expect(restarted.get(chat.id)?.state).toBe('running');
    expect((await stopRequest(restarted, chat.id, { confirm: 'true' })).status).toBe(400);
    expect(
      stopAnswer.parse((await stopRequest(restarted, chat.id, { confirm: false })).body)
        .confirmation,
    ).toBeTruthy();
    expect(await treeBusy(restarted.store, folder, folder)).toBe(true);
    expect((await stopRequest(restarted, chat.id, { confirm: true })).body).toEqual({ ok: true });
    expect(store.process(chat.id)).toBeNull();
    expect(await treeBusy(restarted.store, folder, folder)).toBe(false);
    expect(store.get(chat.id)?.messages.at(-1)?.text).toBe(t('chat.processForgotten'));
    expect(stop).not.toHaveBeenCalled();
  },
  30000,
);

it.each(['stop', 'shutdown'])(
  'does not start an agent after %s while launch is awaiting a busy check',
  async (action) => {
    const folder = root();
    const start = vi.fn(() => fakeChild());
    const current = engine(folder, { start });
    const chat = await current.create({ work: 'loop', page: 'plan' });
    let release = (_holder: undefined) => {};
    const waiting = new Promise<undefined>((done) => {
      release = done;
    });
    const busy = vi.spyOn(orphans, 'treeBusy').mockResolvedValueOnce(false);
    const holder = vi.spyOn(orphans, 'treeHolder').mockReturnValueOnce(waiting);
    const sent = current.send(chat.id, 'Work');
    await until(() => holder.mock.calls.length === 1);
    expect(busy).toHaveBeenCalledOnce();
    if (action === 'stop') await current.stop(chat.id);
    else await current.shutdown();
    expect(start).not.toHaveBeenCalled();
    release(undefined);
    expect(await sent).toBe(true);
    expect(start).not.toHaveBeenCalled();
    expect(current.get(chat.id)?.state).toBe('idle');
    expect(
      current
        .get(chat.id)
        ?.messages.filter((message) => !message.end)
        .at(-1)?.text,
    ).toBe(t('chat.stopped'));
    expect(current.get(chat.id)?.messages.some((message) => message.end)).toBe(false);
  },
  30000,
);

it('handles a rejected async close callback and still finishes the turn', async () => {
  const folder = root();
  const item = fakeChild();
  const current = engine(folder, { start: () => item });
  const takeover = vi
    .spyOn(current as unknown as { takeover: () => Promise<boolean> }, 'takeover')
    .mockRejectedValue(new Error('failed close'));
  const chat = await current.create({ work: 'loop', page: 'plan' });
  await current.send(chat.id, 'Work');
  item.stdout?.emit(
    'data',
    Buffer.from('{"type":"result","is_error":true,"errors":["not logged in"]}\n'),
  );
  Object.assign(item, { exitCode: 1 });
  item.emit('close', 1);
  await until(() => current.get(chat.id)?.state === 'failed');
  expect(takeover).toHaveBeenCalledOnce();
}, 30000);

it('keeps a contradictory empty CIM answer unknown after signal zero found the PID', async () => {
  const gone = vi.fn(() => false);
  const exec = vi.fn().mockRejectedValue({ code: 3 });
  const host = { platform: 'win32' as const, gone, exec, read: vi.fn() };
  expect(await processFacts(42, host)).toBeUndefined();
  expect(gone).toHaveBeenCalledWith(42);
  expect(exec).toHaveBeenCalledOnce();
  gone.mockReturnValue(true);
  expect(await processFacts(42, host)).toBeNull();
  expect(exec).toHaveBeenCalledOnce();
}, 30000);
