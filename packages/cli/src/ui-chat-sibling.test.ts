import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import {
  promises as fs,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, parse, resolve, sep } from 'node:path';
import { PassThrough } from 'node:stream';
import type { Chat } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { claudeAdapter } from './commands/ui/chat/parse-claude.ts';
import { siblingFolder } from './commands/ui/chat/read-target.ts';
import type { ChatStore } from './commands/ui/chat/store.ts';
import { watchTurn } from './commands/ui/chat/stream.ts';

vi.mock('node:os', async (original) => ({
  ...(await original<typeof import('node:os')>()),
  homedir: vi.fn(),
}));

mkdirSync('.ape', { recursive: true });
const sandbox = mkdtempSync(resolve('.ape/af2-'));
const root = join(sandbox, 'product');
const notes = join(sandbox, 'idea notes');
const nested = join(notes, 'nested');
const home = join(sandbox, 'home');
const unicode = join(sandbox, 'référence 学习');
for (const folder of [root, nested, home, unicode]) mkdirSync(folder, { recursive: true });
writeFileSync(join(notes, 'brief.md'), 'Synthetic notes');
writeFileSync(join(nested, 'journeys.md'), 'Synthetic journeys');
const alias = join(sandbox, 'alias');
symlinkSync(notes, alias, process.platform === 'win32' ? 'junction' : 'dir');

beforeEach(() => vi.mocked(homedir).mockReturnValue(home));
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function refuse(target: string | string[], product = root, following?: string) {
  const chat: Chat = {
    id: 'sibling',
    title: 'plan',
    page: 'plan',
    work: 'planning',
    agent: 'claude',
    state: 'running',
    messages: [],
  };
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  }) as unknown as ChildProcess;
  const store = { raw: vi.fn(), checkpoint: vi.fn() } as unknown as ChatStore;
  let complete!: () => void;
  const completed = new Promise<void>((resolve) => {
    complete = resolve;
  });
  watchTurn(child, claudeAdapter(), chat, store, () => false, complete, product);
  child.stdout?.emit(
    'data',
    Buffer.from(
      [
        JSON.stringify({
          type: 'assistant',
          message: {
            content: [
              {
                type: 'tool_use',
                id: 'read',
                name: 'Read',
                input: typeof target === 'string' ? { file_path: target } : { paths: target },
              },
            ],
          },
        }),
        ...(following
          ? [
              JSON.stringify({
                type: 'assistant',
                message: { content: [{ type: 'text', text: following }] },
              }),
            ]
          : []),
        JSON.stringify({
          type: 'result',
          is_error: false,
          permission_denials: [{ tool_use_id: 'read' }],
        }),
      ].join('\n'),
    ),
  );
  child.emit('close', 0);
  await completed;
  return chat;
}

afterAll(() => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  rmSync(sandbox, { recursive: true, force: true });
});

it.each([notes, unicode])('offers precisely the real sibling folder for %s', async (target) => {
  const chat = await refuse(target);
  expect(chat.messages[0]?.tool?.refused).toBe(true);
  expect(chat.messages[1]?.permission).toEqual({
    path: realpathSync.native(target),
    setting: 'permissions.additionalDirectories',
    file: '.claude/settings.local.json',
  });
  expect(chat.messages[1]?.detail).toBe(
    JSON.stringify(
      { permissions: { additionalDirectories: [realpathSync.native(target)] } },
      null,
      2,
    ),
  );
});

it.each([
  sandbox,
  nested,
  join(notes, 'brief.md'),
  '../idea notes/brief.md',
  `..${sep}${basename(notes)}`,
  `${root}${sep}..${sep}${basename(notes)}`,
  `${sandbox}${sep}.${sep}${basename(notes)}`,
  `${notes}${sep}.`,
  process.platform === 'win32' ? `${sandbox}/${basename(notes)}` : `${sandbox}\\${basename(notes)}`,
  join(nested, 'journeys.md'),
  alias,
  join(alias, 'brief.md'),
  join(sandbox, 'missing'),
])('keeps the old notice for an ancestor, nested, linked or missing target: %s', async (target) => {
  // Positive sibling assertion makes the guard test fail if all guidance is absent.
  expect((await refuse(notes)).messages[1]?.detail).toContain('additionalDirectories');
  const notice = (await refuse(target)).messages[1];
  expect(notice?.permission).toEqual({
    path: dirname(resolve(root, target)),
    setting: 'permissions.additionalDirectories',
    file: '.claude/settings.local.json',
  });
  expect(notice?.text).toContain('Allow it in the studio, or go on without it.');
  expect(notice?.detail).toBeUndefined();
});

it.runIf(process.platform === 'win32')(
  'keeps the old card for a differently cased sibling',
  async () => {
    const target = join(sandbox, 'IDEA NOTES');
    expect(realpathSync.native(target)).toBe(realpathSync.native(notes));
    const notice = (await refuse(target)).messages[1];
    expect(notice?.permission?.path).toBe(dirname(target));
    expect(notice?.detail).toBeUndefined();
  },
);

it('keeps the old card for a drive or filesystem root beside a top-level product', async () => {
  const drive = parse(root).root;
  const product = join(drive, `af2-no-real-product-${basename(sandbox)}`);
  const canonical = realpathSync.native;
  vi.spyOn(realpathSync, 'native').mockImplementation((path) =>
    path === product ? product : canonical(path),
  );
  const notice = (await refuse(drive, product)).messages[1];
  expect(notice?.permission?.path).toBe(drive);
  expect(notice?.detail).toBeUndefined();
});

it.each([home, notes])('keeps the old card for home or its ancestor: %s', async (target) => {
  vi.mocked(homedir).mockReturnValue(target === home ? home : nested);
  const notice = (await refuse(target)).messages[1];
  expect(notice?.permission?.path).toBe(dirname(target));
  expect(notice?.detail).toBeUndefined();
});

it('does not treat a redacted sibling name as a copyable exact path', async () => {
  const privateFolder = join(sandbox, `sk-${'a'.repeat(32)}`);
  mkdirSync(privateFolder);
  expect((await refuse(notes)).messages[1]?.detail).toContain('additionalDirectories');
  expect((await refuse(privateFolder)).messages[1]?.detail).toBeUndefined();
});

const invalidText = [
  '\\\\unreachable.invalid\\share\\notes',
  '//unreachable.invalid/share/notes',
  '\\?\\C:\\notes',
  '\\\\?\\C:\\notes',
  `${notes}${sep}`,
  `${notes}.`,
  `${notes} `,
  `${sandbox}${sep}parent.${sep}notes`,
  `${sandbox}${sep}parent ${sep}notes`,
  process.platform === 'win32' ? `${sandbox}/${basename(notes)}` : `${sandbox}\\${basename(notes)}`,
  notes.split(sep).join(sep === '\\' ? '/' : '\\'),
  `${sandbox}${sep}${sep}${basename(notes)}`,
];

it.each(invalidText)('rejects raw path text before any filesystem lookup: %s', async (target) => {
  const native = vi.spyOn(realpathSync, 'native').mockImplementation(() => {
    throw new Error('unexpected sync lookup');
  });
  const realpath = vi.spyOn(fs, 'realpath').mockRejectedValue(new Error('unexpected async lookup'));
  const lstat = vi.spyOn(fs, 'lstat').mockRejectedValue(new Error('unexpected async lookup'));
  expect(await siblingFolder(root, target)).toBeUndefined();
  expect(native).not.toHaveBeenCalled();
  expect(realpath).not.toHaveBeenCalled();
  expect(lstat).not.toHaveBeenCalled();
});

it.each(['\\\\unreachable.invalid\\share\\notes', '//unreachable.invalid/share/notes'])(
  'keeps a UNC refusal unchanged without any filesystem call: %s',
  async (target) => {
    const native = vi.spyOn(realpathSync, 'native').mockImplementation(() => {
      throw new Error('unexpected sync lookup');
    });
    const realpath = vi
      .spyOn(fs, 'realpath')
      .mockRejectedValue(new Error('unexpected async lookup'));
    const lstat = vi.spyOn(fs, 'lstat').mockRejectedValue(new Error('unexpected async lookup'));
    const notice = (await refuse(target)).messages[1];
    expect(notice?.permission?.path).toBe(dirname(resolve(root, target)));
    expect(notice?.detail).toBeUndefined();
    expect(native).not.toHaveBeenCalled();
    expect(realpath).not.toHaveBeenCalled();
    expect(lstat).not.toHaveBeenCalled();
  },
);

it.runIf(process.platform === 'win32').each(['Program Files', 'ProgramData'])(
  'keeps %s beside a top-level product on the old card',
  async (name) => {
    const drive = parse(root).root;
    const target = join(drive, name);
    vi.spyOn(realpathSync, 'native').mockImplementation((path) => String(path));
    const notice = (await refuse(target, join(drive, 'work'))).messages[1];
    expect(notice?.permission?.path).toBe(drive);
    expect(notice?.detail).toBeUndefined();
  },
);

it.runIf(process.platform !== 'win32')('keeps /usr beside /srv/app on the old card', async () => {
  const realpath = vi.spyOn(fs, 'realpath');
  const lstat = vi.spyOn(fs, 'lstat');
  expect(await siblingFolder('/srv/app', '/usr')).toBeUndefined();
  expect(realpath).not.toHaveBeenCalled();
  expect(lstat).not.toHaveBeenCalled();
});

it('falls back within one second when directory metadata never answers', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.spyOn(fs, 'realpath').mockImplementation(() => new Promise(() => {}));
  let finished = false;
  const pending = refuse(notes).then((chat) => {
    finished = true;
    return chat;
  });
  await vi.advanceTimersByTimeAsync(999);
  expect(finished).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  const notice = (await pending).messages[1];
  expect(notice?.permission?.path).toBe(dirname(notes));
  expect(notice?.detail).toBeUndefined();
});

it('keeps the async notice beside its refused call and completes the turn after it', async () => {
  const entry = await fs.lstat(notes);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.spyOn(fs, 'lstat').mockResolvedValue(entry);
  vi.spyOn(fs, 'realpath').mockImplementation(async (path) => {
    if (path === notes) await new Promise((done) => setTimeout(done, 50));
    return String(path);
  });
  const pending = refuse(notes, root, 'After the read.');
  await vi.advanceTimersByTimeAsync(50);
  const chat = await pending;
  expect(chat.messages[0]?.tool?.refused).toBe(true);
  expect(chat.messages[1]?.detail).toContain('additionalDirectories');
  expect(chat.messages[2]?.text).toBe('After the read.');
});

it('skips a linked target before offering the next outside sibling in the same read', async () => {
  const canonical = fs.realpath;
  vi.spyOn(fs, 'realpath').mockImplementation(async (path) =>
    path === join(root, 'node_modules/@buffcore/cli')
      ? join(sandbox, 'core/packages/cli')
      : canonical(path),
  );
  const chat = await refuse([join(sandbox, 'core/Panel.ts'), notes]);
  expect(chat.messages).toHaveLength(2);
  expect(chat.messages[1]?.permission?.path).toBe(notes);
  expect(chat.messages[1]?.detail).toContain('additionalDirectories');
});

it('keeps the old card when the linked-code lookup times out', async () => {
  const entry = await fs.lstat(notes);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.spyOn(fs, 'lstat').mockResolvedValue(entry);
  vi.spyOn(fs, 'realpath').mockImplementation(async (path) => {
    if (path === join(root, 'node_modules/@buffcore/cli')) return new Promise(() => {});
    return String(path);
  });
  const pending = refuse(notes);
  await vi.advanceTimersByTimeAsync(1000);
  const notice = (await pending).messages[1];
  expect(notice?.permission?.path).toBe(dirname(notes));
  expect(notice?.detail).toBeUndefined();
});
