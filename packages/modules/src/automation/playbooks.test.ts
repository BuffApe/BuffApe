// Playbooks, on disk: which files are playbooks, how a missing or unreadable folder behaves, what
// is read once, and which areas are refused. No database: the app is a stand-in with the module's
// configuration and a log. Made-up files only.
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { App } from '@buffcore/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { automationModule } from './manifest.ts';
import { playbook, playbooks, playbooksPlugin, readPlaybooks } from './playbooks.ts';

/** A byte order mark, as Windows editors leave one. */
const BOM = String.fromCharCode(0xfeff);
const classes = { 'ops.weekly_summary': 'internal', 'support.draft_reply': 'internal' };

/** A stand-in app: the automation module with the folder it is told to read, and a log. */
function standIn(playbooksDir?: string) {
  const warn = vi.fn();
  const manifest = automationModule({ classes, ...(playbooksDir ? { playbooksDir } : {}) });
  const app = { modules: [manifest], log: { warn } } as unknown as App;
  return { app, ctx: { app }, warn };
}

describe('playbooks on disk', () => {
  let root: string;
  let folder: string;
  let outside: string;
  const put = (dir: string, name: string, text: string) => writeFile(join(dir, name), text);

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'buffcore-playbooks-'));
    folder = join(root, 'playbooks');
    outside = join(root, 'outside');
    await mkdir(folder);
    await mkdir(outside);
    await put(outside, 'secret.md', '# Not a playbook');
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  it('reads each Markdown file as a playbook: area from the name, title from the first heading, in area order', async () => {
    const dir = join(root, 'order');
    await mkdir(dir);
    await put(dir, 'support.md', '# Support\n\nReply in two sentences.\n');
    await put(
      dir,
      'content-review.md',
      'Read this first.\n\n# Content review  \n\n## Not the title\n',
    );
    await put(dir, 'ops_2.md', 'No heading at all.\n');
    await put(dir, 'windows.md', `${BOM}# Windows\r\nOne line.\r\nAnother.\r\n`);
    const list = await readPlaybooks(dir);
    expect(list.map(({ area, title }) => [area, title])).toEqual([
      ['content-review', 'Content review'],
      ['ops_2', 'ops_2'],
      ['support', 'Support'],
      ['windows', 'Windows'],
    ]);
    expect(list.find((p) => p.area === 'support')?.body).toBe(
      '# Support\n\nReply in two sentences.\n',
    );
    // The same text on every platform: no byte order mark, line ends as \n.
    expect(list.find((p) => p.area === 'windows')?.body).toBe('# Windows\nOne line.\nAnother.\n');
  });

  it('takes only plain Markdown files named like an area, and says which Markdown file it skipped', async () => {
    const dir = join(root, 'skipping');
    await mkdir(dir);
    await put(dir, 'good.md', '# Good');
    await put(dir, 'notes.txt', 'not markdown');
    await put(dir, '.gitkeep', '');
    await put(dir, 'Support.md', '# Upper case');
    await put(dir, 'two words.md', '# Spaces');
    await put(dir, '.md', '# No name');
    await put(dir, `${'a'.repeat(65)}.md`, '# Too long');
    await mkdir(join(dir, 'folder.md'));
    // A link could lead out of the folder: it is not followed (a junction on Windows, which
    // needs no privilege; a plain link elsewhere).
    await symlink(outside, join(dir, 'link.md'), 'junction');

    const skipped: string[] = [];
    const list = await readPlaybooks(dir, (file) => skipped.push(file));
    expect(list.map((p) => p.area)).toEqual(['good']);
    expect(skipped.sort()).toEqual(['.md', 'Support.md', `${'a'.repeat(65)}.md`, 'two words.md']);
    // Nobody has to listen.
    expect(await readPlaybooks(dir)).toEqual(list);
  });

  it('answers a missing folder with an empty list, and stops on one that cannot be read', async () => {
    expect(await readPlaybooks(join(root, 'nothing-here'))).toEqual([]);
    await put(root, 'a-file', 'not a folder');
    await expect(readPlaybooks(join(root, 'a-file'))).rejects.toMatchObject({ code: 'ENOTDIR' });
    // At the server's start that stops the API, naming the problem.
    const { app } = standIn(join(root, 'a-file'));
    await expect(playbooksPlugin({} as never, app)).rejects.toMatchObject({ code: 'ENOTDIR' });
  });

  it('reads the folder once for an app, the product’s own or `playbooks` in the API’s folder', async () => {
    const own = standIn(folder);
    await put(folder, 'first.md', '# First');
    await put(folder, 'Not An Area.md', '# Skipped');
    const before = await playbooks(own.ctx);
    expect(before.map((p) => p.area)).toEqual(['first']);
    expect(own.warn).toHaveBeenCalledTimes(1);
    expect(own.warn).toHaveBeenCalledWith(
      { file: 'Not An Area.md' },
      expect.stringContaining('playbook skipped'),
    );
    await put(folder, 'second.md', '# Second');
    expect(await playbooks(own.ctx)).toBe(before);
    expect((await playbooks(standIn(folder).ctx)).map((p) => p.area)).toEqual(['first', 'second']);

    // No folder given: `playbooks` under the API's working folder.
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root);
    try {
      expect((await playbooks(standIn().ctx)).map((p) => p.area)).toEqual(['first', 'second']);
    } finally {
      cwd.mockRestore();
    }
    // A folder path in the config is taken from the working folder too.
    const relative = vi.spyOn(process, 'cwd').mockReturnValue(root);
    try {
      expect((await playbooks(standIn('outside').ctx)).map((p) => p.area)).toEqual(['secret']);
    } finally {
      relative.mockRestore();
    }
  });

  it('reads one by area: unknown is not found, and anything that is not an area is refused', async () => {
    const { ctx } = standIn(folder);
    expect(await playbook(ctx, 'first')).toEqual({
      area: 'first',
      title: 'First',
      body: '# First',
    });
    await expect(playbook(ctx, 'third')).rejects.toMatchObject({
      code: 'not_found',
      status: 404,
    });
    for (const area of [
      '../outside/secret',
      '..',
      'first.md',
      'First',
      'a/b',
      'a\\b',
      '/etc/passwd',
      'first%2f..',
      'a'.repeat(65),
      '',
    ]) {
      await expect(playbook(ctx, area)).rejects.toMatchObject({
        code: 'bad_request',
        status: 400,
        details: { area },
      });
    }
  });

  it('is off with the feature: a product without automation has no playbooks to read', async () => {
    const app = { modules: [], log: { warn: vi.fn() } } as unknown as App;
    await expect(playbooks({ app })).rejects.toThrow(/automation feature is not turned on/);
  });
});
