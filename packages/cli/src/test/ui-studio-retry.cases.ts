import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import * as facts from '../commands/ui/chat/process-facts.ts';
import { en } from '../commands/ui/chat/prompt.en.ts';
import { es } from '../commands/ui/chat/prompt.es.ts';
import { t } from '../commands/ui/chat/prompt.ts';
import type { StudioLease } from '../commands/ui/chat/studio-lock.ts';
import * as studioLock from '../commands/ui/chat/studio-lock.ts';
import { ChatEngine } from '../commands/ui/chat/turn.ts';

const { takeStudioLock } = await vi.importActual<typeof studioLock>(
  '../commands/ui/chat/studio-lock.ts',
);
const actualFs = await vi.importActual<typeof fs>('node:fs');
const sandbox = resolve('.ape/u2-retry-tests');
mkdirSync(sandbox, { recursive: true });
const leases: StudioLease[] = [];
const engines: ChatEngine[] = [];
function fixture() {
  const root = mkdtempSync(join(sandbox, 'product-'));
  const file = join(root, '.ape', 'studio.json');
  const machine = { hostname: 'studio-machine', boot: 'boot-2', namespace: 'namespace-2' };
  const owner = { pid: process.pid, started: 'current', boot: machine.boot };
  const record = { id: '94be8d85-87be-4e4b-80d8-9054ff1ba3ed', owner, machine };
  mkdirSync(join(root, '.ape'));
  writeFileSync(file, JSON.stringify(record));
  const host = {
    platform: 'linux' as NodeJS.Platform,
    owner: vi.fn(async (): Promise<facts.ProcessFacts> => owner),
    state: vi.fn(async (): Promise<facts.Liveness> => 'unknown'),
    machine: () => machine,
  };
  return { root, file, record, host };
}
afterEach(async () => {
  vi.restoreAllMocks();
  vi.mocked(fs.readFileSync).mockImplementation(actualFs.readFileSync);
  for (const lease of leases.splice(0)) lease.release();
  for (const engine of engines.splice(0)) await engine.shutdown();
}, 30000);
afterAll(() => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  rmSync(sandbox, { recursive: true, force: true });
});

it('skips the real lock when process facts are unsupported, without querying an owner', async () => {
  const { root, file, host } = fixture();
  const before = readFileSync(file, 'utf8');
  vi.spyOn(facts, 'factsSupported').mockReturnValue(false);
  const lease = await takeStudioLock(root, host);
  lease.release();
  expect(host.owner).not.toHaveBeenCalled();
  expect(readFileSync(file, 'utf8')).toBe(before);
}, 30000);

it('starts an unmocked engine on an unsupported platform', async () => {
  const { root, file } = fixture();
  const before = readFileSync(file, 'utf8');
  const module = pathToFileURL(resolve('src/commands/ui/chat/turn.ts')).href;
  const code = `const {ChatEngine} = await import(${JSON.stringify(module)});
    Object.defineProperty(process, 'platform', {value:'freebsd'});
    const engine = new ChatEngine(process.argv[1], {start:()=>{}, detect:async()=>[]});
    await engine.ready;
    await engine.create({work:'loop', page:'plan'});
    await engine.shutdown();
    console.log('ready');`;
  const result = await promisify(execFile)(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '-e', code, root],
    { cwd: process.cwd(), timeout: 10000, windowsHide: true },
  );
  expect(result.stdout.trim()).toBe('ready');
  expect(readFileSync(file, 'utf8')).toBe(before);
}, 30000);

it('asks to wait when this studio cannot identify its own process', async () => {
  const { root, file, host } = fixture();
  host.owner.mockResolvedValue(undefined);
  await expect(takeStudioLock(root, host)).rejects.toThrow(t('chat.studioRetry'));
  expect(existsSync(`${file}.claim`)).toBe(false);
  expect(host.state).not.toHaveBeenCalled();
}, 30000);

it('asks to wait after a half-written file becomes readable on its short re-read', async () => {
  const { root, file, host } = fixture();
  let reads = 0;
  vi.mocked(fs.readFileSync).mockImplementation(((
    path: fs.PathOrFileDescriptor,
    ...args: unknown[]
  ) => {
    if (String(path) === file && reads++ === 0) return '{';
    return Reflect.apply(actualFs.readFileSync, actualFs, [path, ...args]);
  }) as typeof fs.readFileSync);
  await expect(takeStudioLock(root, host)).rejects.toThrow(t('chat.studioRetry'));
  expect(reads).toBe(2);
  expect(host.state).not.toHaveBeenCalled();
  expect(existsSync(`${file}.claim`)).toBe(false);
}, 30000);

it.each(['EACCES', 'damaged'])(
  'offers cleanup only after %s persists on a short re-read',
  async (kind) => {
    const { root, file, host } = fixture();
    let reads = 0;
    vi.mocked(fs.readFileSync).mockImplementation(((
      path: fs.PathOrFileDescriptor,
      ...args: unknown[]
    ) => {
      if (String(path) === file) {
        reads++;
        if (kind === 'damaged') return '{';
        throw Object.assign(new Error('unreadable'), { code: kind });
      }
      return Reflect.apply(actualFs.readFileSync, actualFs, [path, ...args]);
    }) as typeof fs.readFileSync);
    await expect(takeStudioLock(root, host)).rejects.toThrow(t('chat.studioUnknown'));
    expect(reads).toBe(2);
    expect(host.state).not.toHaveBeenCalled();
  },
  30000,
);

it('takes over a lock from a previous Linux boot, even if its namespace also changed', async () => {
  const { root, file, record, host } = fixture();
  writeFileSync(
    file,
    JSON.stringify({
      ...record,
      owner: { ...record.owner, boot: 'boot-1' },
      machine: { ...record.machine, boot: 'boot-1', namespace: 'namespace-1' },
    }),
  );
  const lease = await takeStudioLock(root, host);
  leases.push(lease);
  const current = JSON.parse(readFileSync(file, 'utf8'));
  expect(current.owner).toEqual(await host.owner());
  expect(current.machine).toEqual(host.machine());
  expect(current.id).not.toBe(record.id);
  expect(host.state).not.toHaveBeenCalled();
}, 30000);

it('does not let a host bypass ownership through a legacy lock option', async () => {
  const { root, file } = fixture();
  actualFs.unlinkSync(file);
  vi.spyOn(studioLock, 'takeStudioLock').mockImplementation(takeStudioLock);
  const options = { start: vi.fn(), detect: async () => [] };
  const first = new ChatEngine(root, options);
  engines.push(first);
  await first.ready;
  const bypass = vi.fn(() => ({ release() {} }));
  // @ts-expect-error Hosts cannot pass a lock bypass through the public options.
  const second = new ChatEngine(root, { ...options, lock: bypass });
  engines.push(second);
  await expect(second.ready).rejects.toThrow(t('chat.studioBusy'));
  expect(bypass).not.toHaveBeenCalled();
}, 30000);

it('keeps retry words separate from manual deletion in both catalogs', () => {
  for (const catalog of [en, es]) {
    expect(catalog['chat.studioRetry']).not.toContain('studio.json');
    expect(catalog['chat.studioUnknown']).toContain('.ape/studio.json');
  }
  expect(en['chat.studioRetry']).toMatch(/wait and try again/);
  expect(es['chat.studioRetry']).toMatch(/espera y vuelve a intentarlo/);
});

it('names the way out for a claim a crashed takeover left, and that way out works', async () => {
  const { root, file, host } = fixture();
  host.state.mockResolvedValue('gone');
  const claim = `${file}.claim`;
  writeFileSync(claim, 'crashed-takeover');
  const old = new Date(Date.now() - 60_000);
  utimesSync(claim, old, old);
  await expect(takeStudioLock(root, host)).rejects.toThrow(t('chat.studioUnknown'));
  unlinkSync(file);
  leases.push(await takeStudioLock(root, host));
  expect(existsSync(claim)).toBe(false);
}, 30000);

it.each([
  ['alive', 'chat.studioBusy'],
  ['gone', 'chat.studioUnknown'],
  ['unknown', 'chat.studioUnknown'],
] as const)(
  'on macOS checks a lock from another hostname: %s owner',
  async (state, sentence) => {
    const { root, file, record, host } = fixture();
    host.platform = 'darwin';
    host.state.mockResolvedValue(state);
    writeFileSync(
      file,
      JSON.stringify({ ...record, machine: { ...record.machine, hostname: 'previous-network' } }),
    );
    const before = readFileSync(file, 'utf8');
    await expect(takeStudioLock(root, host)).rejects.toThrow(t(sentence));
    expect(host.state).toHaveBeenCalledOnce();
    expect(readFileSync(file, 'utf8')).toBe(before);
  },
  30000,
);
