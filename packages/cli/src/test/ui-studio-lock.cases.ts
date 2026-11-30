import { type ChildProcess, spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { type Liveness, studioFacts } from '../commands/ui/chat/process-facts.ts';
import { t } from '../commands/ui/chat/prompt.ts';
import { ChatStore } from '../commands/ui/chat/store.ts';
import type { StudioLease } from '../commands/ui/chat/studio-lock.ts';
import * as studioLock from '../commands/ui/chat/studio-lock.ts';
import { ChatEngine } from '../commands/ui/chat/turn.ts';
import { stopTree } from '../commands/ui/runner.ts';

const { takeStudioLock } = await vi.importActual<
  typeof import('../commands/ui/chat/studio-lock.ts')
>('../commands/ui/chat/studio-lock.ts');
const sandbox = resolve('.ape/u2-owner-tests');
mkdirSync(sandbox, { recursive: true });
const engines: ChatEngine[] = [];
const leases: StudioLease[] = [];
const children: ChildProcess[] = [];
const root = () => mkdtempSync(join(sandbox, 'product-'));
const owner = { pid: process.pid, started: 'test-start' };
const machine = { hostname: 'studio-test-machine', boot: 'test-boot', namespace: 'test-namespace' };
const host = () => ({
  platform: process.platform,
  owner: async () => owner,
  machine: () => machine,
  state: vi.fn(async (): Promise<Liveness> => 'gone'),
});
const options = () => ({ start: vi.fn(), detect: async () => [] });
const engine = (folder: string, take: (root: string) => Promise<StudioLease> = takeStudioLock) => {
  vi.spyOn(studioLock, 'takeStudioLock').mockImplementation(take);
  const result = new ChatEngine(folder, options());
  engines.push(result);
  return result;
};
function lockFile(folder: string) {
  return join(folder, '.ape', 'studio.json');
}
function stale(folder: string, fields: Record<string, unknown> = {}) {
  mkdirSync(join(folder, '.ape'), { recursive: true });
  const record = {
    id: '30a1d742-1c0b-4200-9a75-8e9b5aaf50ec',
    owner: { pid: 900001, started: 'old' },
    machine,
    ...fields,
  };
  writeFileSync(lockFile(folder), JSON.stringify(record));
  return record;
}
async function until(read: () => boolean): Promise<void> {
  const end = Date.now() + 10000;
  while (!read() && Date.now() < end) await new Promise((done) => setTimeout(done, 25));
  expect(read()).toBe(true);
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(engines.splice(0).map((item) => item.shutdown()));
  for (const item of leases.splice(0)) item.release();
  for (const child of children.splice(0)) {
    if (child.exitCode === null && child.signalCode === null) {
      stopTree(child, true, true);
      await until(() => child.exitCode !== null || child.signalCode !== null);
    }
  }
}, 30000);
afterAll(() => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  rmSync(sandbox, { recursive: true, force: true });
});

it('refuses a second engine before it can interrupt a running turn without a record', async () => {
  const folder = root();
  const first = engine(folder);
  await first.ready;
  const chat = first.store.create({ work: 'loop', page: 'plan' }, 'claude');
  chat.state = 'running';
  first.store.save(chat);
  const second = engine(folder);
  await expect(second.ready).rejects.toThrow(t('chat.studioBusy'));
  expect(first.store.get(chat.id)?.state).toBe('running');
  expect(first.store.get(chat.id)?.messages).toHaveLength(0);
  expect(first.store.process(chat.id)).toBeNull();
}, 30000);

it('refuses a live owner read from disk, even without the in-process claim', async () => {
  const folder = root();
  const facts = await studioFacts();
  expect(facts).toBeTruthy();
  const record = stale(folder, {
    owner: facts,
    machine: {
      hostname: (await import('node:os')).hostname(),
      boot: facts?.boot,
      namespace:
        process.platform === 'linux'
          ? (await import('node:fs')).readlinkSync('/proc/self/ns/pid')
          : undefined,
    },
  });
  await expect(engine(folder).ready).rejects.toThrow(t('chat.studioBusy'));
  expect(JSON.parse(readFileSync(lockFile(folder), 'utf8'))).toEqual(
    JSON.parse(JSON.stringify(record)),
  );
}, 30000);

it('keeps a Stop received while ownership is pending from launching a turn', async () => {
  const folder = root();
  const store = new ChatStore(folder);
  const chat = store.create({ work: 'loop', page: 'plan' }, 'claude');
  let release = (_owner: StudioLease) => {};
  const pending = new Promise<StudioLease>((done) => {
    release = done;
  });
  const next = engine(folder, () => pending);
  const sending = next.send(chat.id, 'Work');
  await next.stop(chat.id);
  release({ release() {} });
  expect(await sending).toBe(true);
  expect(next.get(chat.id)?.state).toBe('idle');
  expect(next.store.process(chat.id)).toBeNull();
}, 30000);

it.each(['dead', 'reused'])(
  'takes over an atomic %s owner lock',
  async (kind) => {
    const folder = root();
    const h = host();
    const old = stale(
      folder,
      kind === 'reused' ? { owner: { ...owner, started: 'previous-process' } } : {},
    );
    const take = (path: string) => takeStudioLock(path, h);
    const next = engine(folder, take);
    await next.ready;
    const current = JSON.parse(readFileSync(lockFile(folder), 'utf8'));
    expect(current.owner).toEqual(owner);
    expect(current.machine).toEqual(machine);
    expect(current.id).not.toBe(old.id);
    expect(h.state).toHaveBeenCalledWith(old.owner);
    expect(existsSync(`${lockFile(folder)}.claim`)).toBe(false);
    await next.shutdown();
    expect(existsSync(lockFile(folder))).toBe(false);
  },
  30000,
);

it.each(['unknown', 'machine', 'namespace', 'damaged'])(
  'refuses %s ownership with the appropriate retry or cleanup sentence',
  async (kind) => {
    const folder = root();
    const h = host();
    if (kind === 'unknown') h.state.mockResolvedValue('unknown');
    stale(folder, {
      machine: {
        ...machine,
        hostname: kind === 'machine' ? 'another-machine' : machine.hostname,
        namespace: kind === 'namespace' ? 'another-namespace' : machine.namespace,
      },
    });
    if (kind === 'damaged') writeFileSync(lockFile(folder), '{');
    const before = readFileSync(lockFile(folder), 'utf8');
    const next = engine(folder, (path) => takeStudioLock(path, h));
    await expect(next.ready).rejects.toThrow(
      t(kind === 'unknown' ? 'chat.studioRetry' : 'chat.studioUnknown'),
    );
    expect(t('chat.studioUnknown')).toContain('.ape/studio.json');
    expect(readFileSync(lockFile(folder), 'utf8')).toBe(before);
    if (kind !== 'unknown') expect(h.state).not.toHaveBeenCalled();
  },
  30000,
);

it('refuses a competing stale-lock claim without replacing its owner', async () => {
  const folder = root();
  stale(folder);
  const before = readFileSync(lockFile(folder), 'utf8');
  const claim = `${lockFile(folder)}.claim`;
  writeFileSync(claim, 'another-takeover');
  await expect(takeStudioLock(folder, host())).rejects.toThrow(t('chat.studioRetry'));
  expect(readFileSync(lockFile(folder), 'utf8')).toBe(before);
  expect(readFileSync(claim, 'utf8')).toBe('another-takeover');
  // Wait for the other writer to finish rather than deleting a possibly live studio's lock.
  unlinkSync(claim);
  leases.push(await takeStudioLock(folder, host()));
  expect(existsSync(claim)).toBe(false);
}, 30000);

it('releases only its own lock and allows another engine after shutdown', async () => {
  const folder = root();
  const first = engine(folder);
  await first.ready;
  await first.shutdown();
  expect(existsSync(lockFile(folder))).toBe(false);
  const next = engine(folder);
  await next.ready;
  const replacement = {
    ...JSON.parse(readFileSync(lockFile(folder), 'utf8')),
    id: '909626cc-ec15-4559-a01a-a6ce1eac0111',
  };
  writeFileSync(lockFile(folder), JSON.stringify(replacement));
  await next.shutdown();
  expect(JSON.parse(readFileSync(lockFile(folder), 'utf8'))).toEqual(replacement);
}, 30000);

async function studio(folder: string): Promise<ChildProcess> {
  const module = pathToFileURL(resolve('src/commands/ui/chat/turn.ts')).href;
  const code = `import {ChatEngine} from ${JSON.stringify(module)};
    import {writeFileSync} from 'node:fs';
    const engine = new ChatEngine(process.argv[1], {start:()=>{}, detect:async()=>[]});
    await engine.ready;
    writeFileSync(process.argv[1] + '/ready', String(process.pid));
    process.stdin.once('data', () => process.exit(0));
    setInterval(()=>{},1000);`;
  const child = spawn(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '-e', code, folder],
    {
      cwd: process.cwd(),
      windowsHide: true,
      // As the studio starts its agents: its own process group off Windows, so stopTree's group kill reaches it.
      detached: process.platform !== 'win32',
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  );
  children.push(child);
  await until(() => existsSync(join(folder, 'ready')));
  return child;
}

it('leaves a crash lock for takeover and releases a lock in the Node exit handler', async () => {
  const folder = root();
  const crashed = await studio(folder);
  const before = JSON.parse(readFileSync(lockFile(folder), 'utf8'));
  stopTree(crashed, true, true);
  await until(() => crashed.exitCode !== null || crashed.signalCode !== null);
  expect(existsSync(lockFile(folder))).toBe(true);
  const recovered = engine(folder);
  await recovered.ready;
  expect(JSON.parse(readFileSync(lockFile(folder), 'utf8')).id).not.toBe(before.id);
  await recovered.shutdown();
  unlinkSync(join(folder, 'ready'));
  const clean = await studio(folder);
  clean.stdin?.write('exit');
  await until(() => clean.exitCode !== null || clean.signalCode !== null);
  expect(existsSync(lockFile(folder))).toBe(false);
}, 30000);

it.each(['all', 'saveRetry'] as const)(
  'retries a startup %s error on the next read',
  async (method) => {
    const folder = root();
    const store = new ChatStore(folder);
    const chat = store.create({ work: 'loop', page: 'plan' }, 'claude');
    chat.state = 'running';
    store.save(chat);
    const actual = ChatStore.prototype[method];
    const fail = vi.spyOn(ChatStore.prototype, method).mockImplementationOnce(() => {
      throw Object.assign(new Error('temporary storage failure'), { code: 'EPERM' });
    });
    const next = engine(folder);
    await expect(next.ready).resolves.toBeUndefined();
    fail.mockRestore();
    expect(ChatStore.prototype[method]).toBe(actual);
    expect(next.get(chat.id)?.messages.at(-1)?.text).toBe(t('chat.interrupted'));
  },
  30000,
);
