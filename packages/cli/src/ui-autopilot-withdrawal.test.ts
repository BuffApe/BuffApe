import { type ExecFileOptionsWithStringEncoding, execFileSync } from 'node:child_process';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { automaticSave } from './commands/ui/autopilot-loop.ts';
import { ChatStore } from './commands/ui/chat/store.ts';
import { localIdentity } from './commands/ui/host.ts';
import * as saves from './commands/ui/save-route.ts';
import { clearProducts, git, product, put } from './test/autopilot-fixture.ts';

const fault = vi.hoisted(() => ({ afterTree: undefined as (() => void) | undefined }));
vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof import('node:child_process')>();
  const { promisify } = await import('node:util');
  const run = vi.fn(
    (
      file: string,
      args: string[],
      options: ExecFileOptionsWithStringEncoding,
      callback: (error: Error | null, stdout: string, stderr: string) => void,
    ) =>
      actual.execFile(file, args, options, (error, stdout, stderr) => {
        if (file === 'git' && args[0] === 'write-tree') fault.afterTree?.();
        callback(error, stdout, stderr);
      }),
  );
  const descriptor = Object.getOwnPropertyDescriptor(actual.execFile, promisify.custom);
  if (descriptor) Object.defineProperty(run, promisify.custom, descriptor);
  return { ...actual, execFile: run };
});
afterEach(() => {
  fault.afterTree = undefined;
  vi.restoreAllMocks();
});
afterAll(clearProducts);

it('does not confirm an automatic preview after Stop', async () => {
  const root = product();
  const head = git(root, 'rev-parse', 'HEAD');
  put(root, 'design/theme.ts', 'export default themes.soft;\n');
  const chat = new ChatStore(root).create({ work: 'design', page: 'brand' }, 'claude');
  let allowed = true;
  const original = saves.studioSave;
  const save = vi.spyOn(saves, 'studioSave').mockImplementation(async (...args) => {
    const result = await original(...args);
    allowed = false;
    return result;
  });
  await expect(
    automaticSave(root, 'brand', chat, { identity: localIdentity(), hosted: false }, () => allowed),
  ).rejects.toThrow();
  expect(save).toHaveBeenCalledOnce();
  expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
});

it('rechecks the automatic capability after snapshot awaits, immediately before committing', async () => {
  const root = product();
  const head = git(root, 'rev-parse', 'HEAD');
  put(root, 'plan/brief.md', '## The idea\nWrite notes.\n');
  let allowed = true;
  fault.afterTree = () => {
    allowed = false;
  };
  const result = await saves.studioSave(root, { step: 'brief' }, undefined, {
    chat: 'ending',
    allowed: () => allowed,
  });
  expect(result.ok).toBe(false);
  expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
  expect(
    execFileSync('git', ['ls-tree', '--name-only', 'HEAD', 'plan/brief.md'], {
      cwd: root,
      encoding: 'utf8',
    }),
  ).toBe('');
});
