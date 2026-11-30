import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { themes } from '@buffcore/tokens';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { snapshot } from './commands/prototype/snapshot-command.ts';
import { worktreeLock } from './commands/prototype/snapshot-slots.ts';
import { chromiumInstalled } from './test/prototype-browser.ts';
import {
  fakeSurfaces,
  gitIn,
  installed,
  type WorktreeFixture,
  worktreeFixture,
} from './test/snapshot-worktree-fixture.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const where = vi.hoisted(() => ({ root: '' }));
vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  findRoot: () => where.root,
}));

let fixture: WorktreeFixture;
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  fixture?.remove();
});

async function run(root: string, flags: Parameters<typeof snapshot>[0]) {
  where.root = root;
  const out: string[] = [];
  const log = vi.spyOn(console, 'log').mockImplementation((line) => void out.push(String(line)));
  const error = vi.spyOn(console, 'error').mockImplementation((l) => void out.push(String(l)));
  const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    out.push(String(chunk));
    return true;
  });
  try {
    await snapshot(flags);
    return { code: Number(process.exitCode ?? 0), text: out.join('\n') };
  } finally {
    log.mockRestore();
    error.mockRestore();
    stdout.mockRestore();
  }
}

describe('--remake', () => {
  beforeEach(() => {
    fixture = worktreeFixture({
      '.env.example': 'APE_ENV=development\n',
      'prototype/scenes.ts': 'export default { scenes: [], flows: [] };\n',
    });
  });

  it('refuses --remake in a linked worktree with one sentence, exit 2', async () => {
    const { code, text } = await run(fixture.linked, { remake: true });
    expect(code).toBe(2);
    expect(text).toContain('not made again by hand in a linked worktree');
    expect(text).toContain('full snapshot');
  });

  it('refuses --remake in a linked worktree in --json too, and writes nothing', async () => {
    const { code, text } = await run(fixture.linked, { remake: true, json: true });
    expect(code).toBe(2);
    expect(JSON.parse(text).ok).toBe(false);
    expect(text).toContain('linked worktree');
  });
});

describe.skipIf(!chromiumInstalled)('a snapshot in a linked worktree, in Chromium', () => {
  const main: { server?: Server; hits: string[]; port: number } = { hits: [], port: 0 };

  const scenes = (keys: string[]) =>
    `export default { theme: ${JSON.stringify({ ...themes.neutral, key: 'fixture' })}, scenes: ${JSON.stringify(
      keys.map((key) => ({
        key,
        title: key,
        surface: 'admin',
        frame: 'desktop',
        view: 'V',
        props: {},
      })),
    )}, flows: [] };\n`;

  async function worktree(keys: string[], files: Record<string, string> = {}) {
    // Main's own development server, answering at the address the tracked example names.
    main.hits = [];
    main.server = createServer((request, response) => {
      main.hits.push(request.url ?? '');
      response.setHeader('content-type', 'text/html');
      response.end('<!doctype html><html><body><p>MAIN SERVER</p></body></html>');
    }).listen(0, '127.0.0.1');
    await once(main.server, 'listening');
    main.port = (main.server.address() as { port: number }).port;
    const at = `http://127.0.0.1:${main.port}`;
    fixture = worktreeFixture({
      ...fakeSurfaces(),
      'pnpm-lock.yaml': 'lockfileVersion: 9\n',
      '.env.example': `APE_ENV=development\nAPE_ADMIN_URL=${at}\nAPE_APP_URL=${at}\nAPE_API_URL=${at}\n`,
      'prototype/scenes.ts': scenes(keys),
      ...files,
    });
    installed(fixture.linked);
    writeFileSync(join(fixture.linked, 'admin', 'marker.txt'), 'worktree-marker');
    gitIn(fixture.linked, 'status', '--porcelain');
  }
  beforeEach(() => vi.stubEnv('LC_ALL', 'en'));
  afterEach(async () => {
    main.server?.closeAllConnections();
    main.server?.close();
  });

  const report = () => {
    const folder = join(fixture.linked, 'prototype', 'snapshots');
    const commit = gitIn(fixture.linked, 'rev-parse', '--short', 'HEAD');
    const file = join(folder, commit, 'report.json');
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
  };

  it("draws from the worktree's own servers, never from the main servers the example names", async () => {
    await worktree(['one']);
    const { code, text } = await run(fixture.linked, { json: true });
    if (code !== 0) throw new Error(text.slice(0, 1800));
    expect(main.hits).toEqual([]);
    const served = readFileSync(join(fixture.linked, 'admin', 'served.log'), 'utf8');
    expect(served).toContain('key=one');
    expect(report().scenes[0].screenshots).not.toEqual({});
  });

  it('keeps the shots of a full passing run for the main checkout, named by its report', async () => {
    await worktree(['one']);
    const { code } = await run(fixture.linked, { json: true });
    expect(code).toBe(0);
    const common = gitIn(fixture.linked, 'rev-parse', '--path-format=absolute', '--git-common-dir');
    const bytes = readFileSync(
      join(fixture.linked, 'prototype', 'snapshots', report().commit, 'report.json'),
    );
    const name = createHash('sha256').update(bytes).digest('hex');
    const shared = readdirSync(join(common, 'ape-validation', 'shots', name));
    expect(shared.filter((file) => file.endsWith('.png')).length).toBeGreaterThan(0);
  });

  it('says the API was a stand-in and flags the scene that called it, never reusable', async () => {
    await worktree(['one', 'api']);
    await run(fixture.linked, { json: true });
    const written = report();
    expect(written.api).toBe('stand-in');
    const byKey = Object.fromEntries(
      written.scenes.map((scene: { key: string; apiCalls: boolean }) => [scene.key, scene]),
    );
    expect(byKey.api.apiCalls).toBe(true);
    expect(byKey.one.apiCalls).toBe(false);
    expect(byKey.api.fingerprint).toBeUndefined();
  });

  it("takes the design of the branch's own worktree, not main's", async () => {
    const theme = (canvas: string) => {
      const base = { ...themes.neutral, key: 'fixture' };
      const light = { ...base.color.light, 'surface-canvas': canvas };
      return `export const theme = ${JSON.stringify({ ...base, color: { ...base.color, light } })};
`;
    };
    await worktree(['one'], { 'design/theme.ts': theme('#f3f6fa') });
    // The branch changes a token and commits it; main's file is untouched.
    writeFileSync(join(fixture.linked, 'design', 'theme.ts'), theme('#f4f7fb'));
    gitIn(fixture.linked, 'commit', '-qam', 'another canvas');
    const { code, text } = await run(fixture.linked, { json: true });
    if (code !== 0) throw new Error(text.slice(0, 1800));
    const folder = join(fixture.linked, 'prototype', 'snapshots', report().commit);
    const design = JSON.parse(readFileSync(join(folder, 'design.json'), 'utf8'));
    expect(design.tokens.fixture.light['surface-canvas']).toBe('#f4f7fb');
    expect(report().design).toBe(design.hash);
    expect(readFileSync(join(fixture.main, 'design', 'theme.ts'), 'utf8')).toContain('#f3f6fa');
  });

  const shared = () => {
    const common = gitIn(fixture.linked, 'rev-parse', '--path-format=absolute', '--git-common-dir');
    const folder = join(common, 'ape-validation', 'shots');
    return existsSync(folder) ? readdirSync(folder) : [];
  };
  const reports = () => {
    const folder = join(fixture.linked, 'prototype', 'snapshots');
    return existsSync(folder)
      ? readdirSync(folder, { recursive: true }).filter((name) =>
          String(name).endsWith('report.json'),
        )
      : [];
  };
  const until = async (done: () => boolean, ms = 60_000) => {
    for (const end = Date.now() + ms; !done() && Date.now() < end; ) await delay(100);
    if (!done()) throw new Error('timed out waiting for the run');
  };
  const drawing = (key: string) => () => {
    const file = join(fixture.linked, 'admin', 'served.log');
    return existsSync(file) && readFileSync(file, 'utf8').includes(`key=${key}`);
  };

  it('is dirty, and shares nothing, when the worktree has unsaved work at the start', async () => {
    await worktree(['one'], { 'admin/notes.txt': 'saved\n' });
    writeFileSync(join(fixture.linked, 'admin', 'notes.txt'), 'changed, not committed\n');
    const { code, text } = await run(fixture.linked, { json: true });
    if (code !== 0) throw new Error(text.slice(0, 1800));
    expect(report().dirty).toBe(true);
    expect(shared()).toEqual([]);
  });

  it('is dirty, and shares nothing, when the worktree is edited while the scenes are drawn', async () => {
    await worktree(['edit', 'one'], { 'admin/notes.txt': 'saved\n' });
    const { code, text } = await run(fixture.linked, { json: true });
    if (code !== 0) throw new Error(text.slice(0, 1800));
    expect(report().dirty).toBe(true);
    expect(shared()).toEqual([]);
  });

  it('shares when the saved work is clean, as the control of the two above', async () => {
    await worktree(['one'], { 'admin/notes.txt': 'saved\n' });
    await run(fixture.linked, { json: true });
    expect(report().dirty).toBe(false);
    expect(shared()).toHaveLength(1);
  });

  it('fails the run, publishing nothing, when the branch moves while the scenes are drawn', async () => {
    await worktree(['move', 'one']);
    const { code } = await run(fixture.linked, { json: true });
    expect(code).not.toBe(0);
    expect(reports()).toEqual([]);
    expect(shared()).toEqual([]);
  });

  it('is stopped by a signal: servers gone, lock free, exit code of the signal', async () => {
    await worktree(['slow']);
    const before = process.listeners('SIGTERM');
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const running = run(fixture.linked, { json: true });
    await until(drawing('slow'));
    const pids = ['admin', 'app'].map((name) =>
      Number(readFileSync(join(fixture.linked, name, 'pid.txt'), 'utf8')),
    );
    const lock = worktreeLock(fixture.linked);
    expect(existsSync(lock)).toBe(true);
    for (const listener of process.listeners('SIGTERM').filter((one) => !before.includes(one)))
      listener('SIGTERM');
    expect(exit).toHaveBeenCalledWith(143);
    expect(existsSync(lock)).toBe(false);
    const alive = (pid: number) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    // At once, not when the run ends by itself (the slow scene still has seconds to go).
    await until(() => !pids.some(alive), 2000);
    await running;
    exit.mockRestore();
  });

  it('fails the run, publishing nothing, when another program takes a server port before the report', async () => {
    await worktree(['slow', 'one']);
    const running = run(fixture.linked, { json: true });
    await until(drawing('slow'));
    const port = Number(readFileSync(join(fixture.linked, 'admin', 'port.txt'), 'utf8'));
    // Beside the server (other address family), as Expo would not refuse a second listener.
    const stranger = createServer();
    stranger.listen({ port, host: '::', ipv6Only: true });
    await once(stranger, 'listening');
    try {
      const { code, text } = await running;
      expect(code).not.toBe(0);
      expect(text).toContain('Another program is listening where the admin server runs');
      expect(reports()).toEqual([]);
    } finally {
      stranger.close();
    }
  });

  it('is refused without the worktree own packages', async () => {
    await worktree(['one']);
    rmSync(join(fixture.linked, 'node_modules'), { recursive: true, force: true });
    const { code, text } = await run(fixture.linked, { json: true });
    expect(code).toBe(2);
    expect(text).toContain('no installed packages');
    expect(main.hits).toEqual([]);
  });

  it('fails the run when packages are installed while it draws, publishing nothing', async () => {
    await worktree(['install', 'one']);
    const { code } = await run(fixture.linked, { json: true });
    expect(code).not.toBe(0);
    expect(report()).toBeUndefined();
  });

  it('starts no server when there is nothing to draw', async () => {
    await worktree([]);
    const { code, text } = await run(fixture.linked, { json: true });
    if (code !== 0) throw new Error(text.slice(0, 1800));
    expect(existsSync(join(fixture.linked, 'admin', 'served.log'))).toBe(false);
  });
});
