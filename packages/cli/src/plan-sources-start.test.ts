// The start page's files: listed from plan/sources/, the host's idea read once, added through the
// chat's code (a secret named with its line, cut on request), and removed before the brief starts.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UiRequest, UiRoute } from './commands/ui/routes.ts';
import { START_IDEA_FILE, startSourcesRoutes } from './commands/ui/start-sources-route.ts';

/** Samples are put together from parts, so this file does not trip the secret check it uses. */
const s = (...parts: string[]) => parts.join('');
const dirs: string[] = [];
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'ape-sources-start-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});
const request = (body?: unknown) => ({ body: async () => body }) as unknown as UiRequest;
const file = (path: string, data: string) => ({ path, data: Buffer.from(data).toString('base64') });
const route = (root: string, method: string, path: string) =>
  startSourcesRoutes(root).find((r) => r.method === method && r.path === path) as UiRoute;

describe('the start page’s files', () => {
  it('lists what plan/sources/ holds, reads the host’s idea, and forgets it once the brief starts', async () => {
    const root = temp();
    mkdirSync(join(root, 'plan/sources/chat'), { recursive: true });
    writeFileSync(join(root, 'plan/sources/chat/day-1.md'), 'hello');
    writeFileSync(join(root, 'plan/sources/shop.fig'), 'xx');
    writeFileSync(join(root, 'plan/sources/.hidden'), 'x');
    mkdirSync(join(root, '.ape/start'), { recursive: true });
    writeFileSync(join(root, START_IDEA_FILE), '  Preorders for a bakery.\n');
    const get = route(root, 'GET', '/api/studio/sources');
    expect(get.right).toBe('read:chats');
    const first = await get.handle(request());
    expect(first).toEqual({
      status: 200,
      body: {
        files: [
          { path: 'chat/day-1.md', bytes: 5, read: true },
          { path: 'shop.fig', bytes: 2, read: false },
        ],
        idea: 'Preorders for a bakery.',
      },
    });
    const again = await get.handle(request());
    expect((again.body as { idea?: string }).idea).toBe('Preorders for a bakery.');
    const started = route(root, 'POST', '/api/studio/sources/started');
    expect(started.origin).toBe(true);
    // Before the brief has started (a send that failed), the idea stays.
    expect(await started.handle(request())).toEqual({ status: 200, body: { ok: false } });
    expect(existsSync(join(root, START_IDEA_FILE))).toBe(true);
    writeFileSync(join(root, 'plan/brief.md'), '# Brief\n\nPreorders.');
    expect(await started.handle(request())).toEqual({ status: 200, body: { ok: true } });
    expect(existsSync(join(root, START_IDEA_FILE))).toBe(false);
    expect(((await get.handle(request())).body as { idea?: string }).idea).toBeUndefined();
  });

  it('reads at most 8,000 characters of the idea, never inside a character, and never through a link', async () => {
    const root = temp();
    mkdirSync(join(root, '.ape/start'), { recursive: true });
    const get = route(root, 'GET', '/api/studio/sources');
    const idea = async () => ((await get.handle(request())).body as { idea?: string }).idea;
    writeFileSync(join(root, START_IDEA_FILE), `${'a'.repeat(7999)}😀😀${'b'.repeat(2_000_000)}`);
    const long = (await idea()) as string;
    expect(Array.from(long)).toHaveLength(8000);
    expect(long.endsWith('😀')).toBe(true);
    // `.ape/start` as a link to a folder outside: neither read nor removed there.
    const outside = temp();
    writeFileSync(join(outside, 'idea.md'), 'from outside');
    rmSync(join(root, '.ape/start'), { recursive: true });
    try {
      symlinkSync(outside, join(root, '.ape/start'), 'junction');
    } catch {
      return;
    }
    expect(await idea()).toBeUndefined();
    mkdirSync(join(root, 'plan'), { recursive: true });
    writeFileSync(join(root, 'plan/brief.md'), '# Brief\n\nStarted.');
    await route(root, 'POST', '/api/studio/sources/started').handle(request());
    expect(readFileSync(join(outside, 'idea.md'), 'utf8')).toBe('from outside');
  });

  it('lists nothing through a link at plan/sources, and a GET removes nothing', async () => {
    const root = temp();
    const outside = temp();
    writeFileSync(join(outside, 'outside-name.txt'), 'x');
    mkdirSync(join(root, 'plan'), { recursive: true });
    mkdirSync(join(root, '.ape/start'), { recursive: true });
    writeFileSync(join(root, START_IDEA_FILE), 'An idea.');
    writeFileSync(join(root, 'plan/brief.md'), '# Brief\n\nStarted.');
    const get = route(root, 'GET', '/api/studio/sources');
    // After the start the idea is not shown, and only /started removes it.
    expect(((await get.handle(request())).body as { idea?: string }).idea).toBeUndefined();
    expect(existsSync(join(root, START_IDEA_FILE))).toBe(true);
    try {
      symlinkSync(outside, join(root, 'plan/sources'), 'junction');
    } catch {
      return;
    }
    expect(await get.handle(request())).toEqual({ status: 200, body: { files: [] } });
  });

  it('refuses adding and removing once the brief has started', async () => {
    const root = temp();
    mkdirSync(join(root, 'plan'), { recursive: true });
    writeFileSync(join(root, 'plan/brief.md'), '# Brief\n\nStarted.');
    const add = await route(root, 'POST', '/api/studio/sources').handle(
      request({ files: [file('a.md', 'a')] }),
    );
    expect(add.status).toBe(409);
    const remove = await route(root, 'POST', '/api/studio/sources/remove').handle(
      request({ path: 'a.md' }),
    );
    expect(remove.status).toBe(409);
    expect(existsSync(join(root, 'plan/sources/a.md'))).toBe(false);
  });

  it('adds through the chat’s code and caps, and names a secret’s file and line, never its value', async () => {
    const root = temp();
    vi.stubEnv('LC_ALL', 'en');
    const post = route(root, 'POST', '/api/studio/sources');
    expect(post.origin).toBe(true);
    const key = s('AK', 'IA', 'Q'.repeat(16));
    const files = [file('notes/idea.md', '# Idea'), file('notes/setup.txt', `one\naws=${key}\n`)];
    const refused = await post.handle(request({ files }));
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({ secret: { path: 'notes/setup.txt', line: 2, cut: true } });
    expect(JSON.stringify(refused.body)).not.toContain(key);
    const cut = await post.handle(request({ files, cut: ['notes/setup.txt'] }));
    expect(cut.status).toBe(200);
    expect(cut.body).toMatchObject({
      added: ['notes/idea.md', 'notes/setup.txt'],
      files: [
        { path: 'notes/idea.md', bytes: 6, read: true },
        { path: 'notes/setup.txt', bytes: 4, read: true },
      ],
    });
    expect(readFileSync(join(root, 'plan/sources/notes/setup.txt'), 'utf8')).toBe('one\n');
    const over = await post.handle(request({ files: Array(201).fill(file('a.md', 'a')) }));
    expect(over.status).toBe(400);
  });

  it('removes a file or a folder inside plan/sources/ only', async () => {
    const root = temp();
    mkdirSync(join(root, 'plan/sources/chat'), { recursive: true });
    writeFileSync(join(root, 'plan/sources/chat/day-1.md'), 'hello');
    writeFileSync(join(root, 'plan/sources/a.md'), 'a');
    writeFileSync(join(root, 'keep.md'), 'k');
    const remove = route(root, 'POST', '/api/studio/sources/remove');
    expect(remove.origin).toBe(true);
    const done = await remove.handle(request({ path: 'chat' }));
    expect(done).toEqual({
      status: 200,
      body: { files: [{ path: 'a.md', bytes: 1, read: true }] },
    });
    for (const path of ['../keep.md', '.git', '', 'a.md/../../keep.md'])
      expect((await remove.handle(request({ path }))).status).toBe(400);
    expect(readFileSync(join(root, 'keep.md'), 'utf8')).toBe('k');
    try {
      symlinkSync(root, join(root, 'plan/sources/out'), 'junction');
    } catch {
      return;
    }
    expect((await remove.handle(request({ path: 'out/keep.md' }))).status).toBe(400);
    expect(readFileSync(join(root, 'keep.md'), 'utf8')).toBe('k');
  });
});
