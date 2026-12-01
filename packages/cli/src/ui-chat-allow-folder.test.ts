import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { request, type Server } from 'node:http';
import * as os from 'node:os';
import { join, parse, resolve, sep } from 'node:path';
import {
  ChatEngine,
  chatRoutes,
  createUiServer,
  listenLocal,
  pageScript,
  Runner,
  type SignIn,
  Stack,
  type UiIdentity,
} from '@buffcore/cli/workbench';
import type { Chat, Viewer } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AllowRefusal, allowableFolder } from './commands/ui/chat/allow-folder.ts';

vi.mock('node:os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:os')>();
  return { ...actual, homedir: vi.fn(actual.homedir) };
});

mkdirSync('.ape', { recursive: true });
const sandbox = realpathSync(mkdtempSync(resolve('.ape/allow-folder-')));
const home = join(sandbox, 'home');
const notes = join(home, 'work', 'idea notes');
mkdirSync(notes, { recursive: true });
const servers: Server[] = [];
const products: string[] = [];
const builder: Viewer = { name: 'Bo Builder', role: 'builder', rights: ['build', 'comment'] };
const settingsPerson: Viewer = { name: 'Sam Settings', role: 'builder', rights: ['settings'] };

beforeEach(() => vi.mocked(os.homedir).mockReturnValue(home));
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
});
afterAll(() => {
  if (!sandbox.startsWith(`${resolve('.ape')}${sep}allow-folder-`)) throw new Error('Unexpected');
  rmSync(sandbox, { recursive: true, force: true });
});

function notice(path: string): Chat['messages'][number] {
  return {
    from: 'system',
    text: `Needs your OK to read a folder outside the product: ${path}.`,
    agent: 'claude',
    at: new Date().toISOString(),
    permission: {
      path,
      setting: 'permissions.additionalDirectories',
      file: '.claude/settings.local.json',
    },
  };
}

async function studio({ hosted = false, path = notes } = {}) {
  const root = mkdtempSync(join(home, 'work', 'product-'));
  products.push(root);
  let identity: UiIdentity | null = { viewer: builder };
  const signIn = vi.fn<SignIn>(async () => identity);
  const engine = new ChatEngine(root, { detect: async () => [{ id: 'claude', state: 'ready' }] });
  const chat = engine.store.create({ work: 'planning', page: 'plan' }, 'claude');
  chat.messages.push(
    { from: 'you', text: 'Read my notes', at: new Date().toISOString() },
    notice(path),
  );
  engine.store.save(chat);
  const options = {
    product: 'Fixture',
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    runner: new Runner(root),
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  };
  const server = createUiServer({
    ...options,
    token: 'run-token',
    script: () => pageScript(root),
    ...(hosted ? { signIn } : {}),
    routes: chatRoutes(engine),
  });
  servers.push(server);
  const port = await listenLocal(server, 0);
  const call = (body: unknown, headers: Record<string, string | undefined> = {}) =>
    new Promise<{ status: number; body: Record<string, unknown> }>((done, fail) => {
      const req = request(
        `http://127.0.0.1:${port}/api/chats/${chat.id}/allow-folder`,
        {
          method: 'POST',
          headers: Object.fromEntries(
            Object.entries({
              'x-ape-token': 'run-token',
              origin: `http://127.0.0.1:${port}`,
              ...headers,
            }).filter(([, value]) => value !== undefined),
          ) as Record<string, string>,
        },
        (res) => {
          let text = '';
          res.on('data', (chunk) => {
            text += chunk;
          });
          res.on('end', () => done({ status: res.statusCode ?? 0, body: JSON.parse(text) }));
        },
      );
      req.on('error', fail);
      req.end(JSON.stringify(body));
    });
  const settingsFile = join(root, '.claude', 'settings.local.json');
  return {
    root,
    chat,
    engine,
    call,
    settingsFile,
    settings: () => JSON.parse(readFileSync(settingsFile, 'utf8')),
    setIdentity: (next: UiIdentity | null) => {
      identity = next;
    },
  };
}

describe('POST /api/chats/:id/allow-folder', () => {
  it('adds the folder the notice names, keeping every other setting and never twice', async () => {
    const s = await studio();
    mkdirSync(join(s.root, '.claude'));
    writeFileSync(
      s.settingsFile,
      JSON.stringify({
        model: 'opus',
        permissions: { allow: ['Bash(ls)'], additionalDirectories: ['../shared'] },
      }),
    );
    expect(await s.call({ at: 1 })).toEqual({ status: 201, body: { ok: true, path: notes } });
    expect(await s.call({ at: 1 })).toEqual({ status: 200, body: { ok: true, path: notes } });
    expect(s.settings()).toEqual({
      model: 'opus',
      permissions: { allow: ['Bash(ls)'], additionalDirectories: ['../shared', notes] },
    });
    // Written whole: no temporary file is left beside it.
    expect(readdirSync(join(s.root, '.claude'))).toEqual(['settings.local.json']);
    const chat = s.engine.get(s.chat.id) as Chat;
    expect(chat.messages[1]?.permission?.allowed).toBe(true);
    // The audit line: who allowed which folder, once.
    const lines = chat.messages.filter((m) => m.text.includes('allowed the agent to read'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ from: 'system', by: os.userInfo().username });
    expect(lines[0]?.text).toContain(notes);
  });

  it('makes the settings file when the product has none', async () => {
    const s = await studio();
    expect((await s.call({ at: 1 })).status).toBe(201);
    expect(s.settings()).toEqual({ permissions: { additionalDirectories: [notes] } });
  });

  it('refuses a request without the run token, as an agent or another page would send it', async () => {
    const s = await studio();
    for (const token of [undefined, 'guess']) {
      const answer = await s.call({ at: 1 }, { 'x-ape-token': token });
      expect(answer.status).toBe(403);
      expect(answer.body.reason).toBe('local-token');
    }
    expect(() => s.settings()).toThrow();
  });

  it('refuses a request without the studio page Origin', async () => {
    const s = await studio();
    expect((await s.call({ at: 1 }, { origin: undefined })).status).toBe(403);
    expect((await s.call({ at: 1 }, { origin: 'http://evil.test' })).status).toBe(403);
    expect(() => s.settings()).toThrow();
  });

  it('never takes a path from the request: only the chat notice names the folder', async () => {
    const other = mkdtempSync(join(home, 'work', 'other-'));
    const s = await studio();
    expect((await s.call({ at: 1, path: other })).status).toBe(400);
    expect((await s.call({ path: other })).status).toBe(400);
    // The person's own message is no notice.
    expect((await s.call({ at: 0 })).status).toBe(409);
    expect((await s.call({ at: 9 })).status).toBe(409);
    expect(() => s.settings()).toThrow();
  });

  it('refuses a folder the notice names when it is unsafe, writing nothing', async () => {
    const s = await studio({ path: home });
    const answer = await s.call({ at: 1 });
    expect(answer.status).toBe(409);
    expect(answer.body.error).toMatch(/home folder/);
    expect(() => s.settings()).toThrow();
    expect((s.engine.get(s.chat.id) as Chat).messages[1]?.permission?.allowed).toBeUndefined();
  });

  it('leaves settings it cannot read as they are', async () => {
    const s = await studio();
    mkdirSync(join(s.root, '.claude'));
    writeFileSync(s.settingsFile, '{ not json');
    expect((await s.call({ at: 1 })).status).toBe(409);
    writeFileSync(s.settingsFile, JSON.stringify({ permissions: { additionalDirectories: 'x' } }));
    expect((await s.call({ at: 1 })).status).toBe(409);
    expect(readFileSync(s.settingsFile, 'utf8')).toContain('"additionalDirectories":"x"');
  });

  it('in a hosted studio needs the settings right', async () => {
    const s = await studio({ hosted: true });
    const denied = await s.call({ at: 1 });
    expect(denied).toMatchObject({ status: 403, body: { right: 'settings' } });
    expect(() => s.settings()).toThrow();
    s.setIdentity(null);
    expect((await s.call({ at: 1 })).status).toBe(401);
    s.setIdentity({ viewer: settingsPerson });
    expect((await s.call({ at: 1 })).status).toBe(201);
    expect(s.settings().permissions.additionalDirectories).toEqual([notes]);
    const audit = (s.engine.get(s.chat.id) as Chat).messages.at(-1);
    expect(audit).toMatchObject({ by: 'Sam Settings' });
  });
});

describe('allowableFolder', () => {
  const product = join(home, 'work', 'product');
  mkdirSync(join(product, 'docs'), { recursive: true });
  const file = join(home, 'work', 'notes.md');
  writeFileSync(file, 'notes');
  const refusal = async (path: string) => {
    try {
      await allowableFolder(product, path);
      return 'allowed';
    } catch (error) {
      return error instanceof AllowRefusal ? error.why : String(error);
    }
  };

  it('allows an existing folder outside the product and returns its real path', async () => {
    expect(await allowableFolder(product, notes)).toBe(notes);
  });

  it.each([
    ['a relative path', 'idea notes', 'notAbsolute'],
    ['a parent path', '../idea notes', 'notAbsolute'],
    ['a missing folder', join(home, 'work', 'missing'), 'missing'],
    ['a file', file, 'notFolder'],
    ['the filesystem root', parse(sandbox).root, 'root'],
    ['the home folder itself', home, 'home'],
    ['a folder that holds the home folder', sandbox, 'home'],
    ['the product', product, 'inside'],
    ['a folder inside the product', join(product, 'docs'), 'inside'],
  ])('refuses %s', async (_name, path, why) => {
    expect(await refusal(path)).toBe(why);
  });

  it.each(['.ssh', '.aws', 'secrets', join('.config', '..', '.gnupg'), join('secrets', 'deep')])(
    'refuses a folder of sign-ins or keys at any depth (%s)',
    async (name) => {
      const folder = join(home, 'work', 'keys-case', name);
      mkdirSync(folder, { recursive: true });
      expect(await refusal(folder)).toBe('secrets');
    },
  );

  it('refuses a link, whose real folder is not the one the person saw', async () => {
    const link = join(home, 'work', 'notes-link');
    symlinkSync(notes, link, process.platform === 'win32' ? 'junction' : 'dir');
    expect(await refusal(link)).toBe('linked');
    const inward = join(home, 'work', 'inward-link');
    symlinkSync(join(product, 'docs'), inward, process.platform === 'win32' ? 'junction' : 'dir');
    expect(await refusal(inward)).toBe('inside');
  });
});

describe('who can reach the allow route', () => {
  const src = resolve('src');
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? files(join(dir, entry.name))
        : entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')
          ? [join(dir, entry.name)]
          : [],
    );

  it('is reached only through the studio chat routes: no MCP tool or other module calls it', () => {
    const users = files(src).filter((path) => {
      const text = readFileSync(path, 'utf8');
      return /allow-folder|allowFolderRoute|addAdditionalDirectory|additionalDirectories:\s*\[\.\.\./.test(
        text,
      );
    });
    expect(users.map((path) => path.slice(src.length + 1).replaceAll('\\', '/')).sort()).toEqual([
      'commands/ui/chat/allow-folder-route.ts',
      'commands/ui/chat/allow-folder.ts',
      'commands/ui/chat/routes.ts',
    ]);
    for (const path of files(join(src, 'commands')).filter((p) => /[\\/]mcp[^\\/]*\.ts$/.test(p)))
      expect(readFileSync(path, 'utf8')).not.toMatch(/\/api\/chats|settings\.local/);
  });
});
