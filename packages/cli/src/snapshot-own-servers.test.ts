import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import { createServer as createNet, type Server as NetServer } from 'node:net';
import { dirname, join } from 'node:path';
import type { Scene } from '@buffcore/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SnapshotRefused, snapshotEnvironment } from './commands/prototype/snapshot-env.ts';
import {
  descendants,
  type Owners,
  ownsPort,
  parseLsof,
  parseNetstat,
  systemOwners,
} from './commands/prototype/snapshot-owners.ts';
import { SnapshotServerUnavailable } from './commands/prototype/snapshot-recovery.ts';
import { freePorts, type Listen, snapshotServers } from './commands/prototype/snapshot-servers.ts';
import {
  fakeSurfaces,
  installed,
  put,
  type WorktreeFixture,
  worktreeFixture,
} from './test/snapshot-worktree-fixture.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const scene = (surface: 'admin' | 'app', key = 'home') =>
  ({ key, title: key, surface, frame: 'phone', view: 'V', props: {} }) as unknown as Scene;

let fixture: WorktreeFixture;
const stoppers: (() => Promise<void> | void)[] = [];
const listeners: Server[] = [];
const sockets: NetServer[] = [];

/** A listener that counts the requests it gets. */
async function listener(host: string, port = 0) {
  const hits: string[] = [];
  const server = createServer((request, response) => {
    hits.push(request.url ?? '');
    response.end('foreign');
  });
  listeners.push(server);
  server.listen(port, host);
  await once(server, 'listening');
  return { hits, port: (server.address() as { port: number }).port };
}

/** A `Listen` that hands out `ports` as if the system had given them, holding nothing. */
const given =
  (...ports: number[]): Listen =>
  async () => ({ port: ports.shift() as number, close: async () => {} });

function start(deps: Parameters<typeof snapshotServers>[3] = {}) {
  const urls = {} as Record<string, string>;
  const servers = snapshotServers(
    fixture.linked,
    snapshotEnvironment(fixture.linked),
    urls as never,
    deps,
  );
  stoppers.push(() => servers.stop());
  return { servers, urls };
}

beforeEach(() => {
  fixture = worktreeFixture(fakeSurfaces());
  installed(fixture.linked);
  put(fixture.linked, 'admin/marker.txt', 'admin-marker');
});
afterEach(async () => {
  for (const stop of stoppers.splice(0)) await stop();
  for (const server of listeners.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
  for (const socket of sockets.splice(0)) socket.close();
  fixture.remove();
});

describe('ports', () => {
  it('asks the system for each port and uses only what it gave', async () => {
    const asked: number[] = [];
    let next = 41000;
    const listen: Listen = async () => {
      asked.push(next);
      return { port: next++, close: async () => {} };
    };
    expect(await freePorts(3, listen)).toEqual([41000, 41001, 41002]);
    expect(asked).toHaveLength(3);
  });

  it('refuses in one sentence when no port can be had', async () => {
    const listen: Listen = async () => {
      throw Object.assign(new Error('EADDRINUSE'), { code: 'EADDRINUSE' });
    };
    await expect(freePorts(2, listen)).rejects.toThrow(SnapshotRefused);
    await expect(freePorts(2, listen)).rejects.toThrow(/No free port is available/);
  });

  it('gives real ports that are free again afterwards', async () => {
    const [one, two] = await freePorts(2);
    expect(one).not.toBe(two);
    expect((await listener('127.0.0.1', one)).port).toBe(one);
  });

  it('never contacts a listener left on an earlier run port, whatever it answers', async () => {
    const stale = await listener('127.0.0.1');
    const [fresh, second] = await freePorts(2);
    const { servers, urls } = start({ listen: given(fresh as number, second as number) });
    await servers.prepare([scene('admin')]);
    expect(urls.admin).not.toContain(`:${stale.port}`);
    expect(stale.hits).toEqual([]);
  });
});

describe('servers', () => {
  it('starts nothing when no scene is left to draw', async () => {
    const { servers, urls } = start();
    await servers.prepare([]);
    expect(urls).toEqual({});
  });

  it('starts both surfaces whatever the scenes need, all on 127.0.0.1, with a 503 stand-in for the API', async () => {
    const { servers, urls } = start();
    await servers.prepare([scene('admin')]);
    for (const address of Object.values(urls))
      expect(address).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect((await fetch(`${urls.admin}/?key=x`)).status).toBe(200);
    expect((await fetch(`${urls.api}/api/things`)).status).toBe(503);
    expect(readFileSync(join(fixture.linked, 'admin/served.log'), 'utf8')).toContain('key=x');
    expect((await fetch(`${urls.app}/?key=x`)).status).toBe(200);
  });

  it('is never reached through a listener on [::1] at the same port', async () => {
    const { servers, urls } = start();
    await servers.prepare([scene('admin')]);
    const port = Number(new URL(urls.admin as string).port);
    const other = await listener('::1', port).catch(() => undefined);
    const body = await (await fetch(`${urls.admin}/?key=x`)).text();
    expect(body).toContain('admin-marker');
    expect(other?.hits ?? []).toEqual([]);
  });

  it('stops every server and the stand-in', async () => {
    const { servers, urls } = start();
    await servers.prepare([scene('admin'), scene('app', 'other')]);
    await servers.stop();
    for (const address of [urls.admin, urls.app, urls.api]) {
      let up = true;
      for (let i = 0; i < 40 && up; i++) {
        up = await fetch(address as string, { signal: AbortSignal.timeout(1000) }).then(
          () => true,
          () => false,
        );
        if (up) await new Promise((resolve) => setTimeout(resolve, 250));
      }
      expect(up).toBe(false);
    }
  });

  it('records the servers as soon as they start, before they answer', async () => {
    put(fixture.linked, 'admin/wait.cjs', 'setInterval(() => {}, 1000);');
    put(
      fixture.linked,
      'admin/package.json',
      JSON.stringify({ name: 'admin', scripts: { dev: 'node wait.cjs' } }),
    );
    const record = join(fixture.linked, 'servers.json');
    const { servers } = start({ record, readyMs: 15_000 });
    // Never ready: a hard kill while it starts must still leave its real server in the record,
    // even where the shell starts it only after the first recording (POSIX's quick `ps`).
    const prepared = servers.prepare([scene('admin')]);
    const failed = expect(prepared).rejects.toThrow();
    const recorded = () =>
      existsSync(record) ? (JSON.parse(readFileSync(record, 'utf8')) as { command: string }[]) : [];
    let pending = true;
    void prepared.catch(() => {}).finally(() => (pending = false));
    await vi.waitFor(
      () => expect(recorded().some((entry) => entry.command.includes('wait.cjs'))).toBe(true),
      { timeout: 12_000, interval: 100 },
    );
    expect(pending).toBe(true);
    await failed;
  }, 60_000);

  it('fails when a server ends before it answers, naming it and its exit code', async () => {
    put(fixture.linked, 'admin/exit.cjs', 'process.exit(7);');
    put(
      fixture.linked,
      'admin/package.json',
      JSON.stringify({ name: 'admin', scripts: { dev: 'node exit.cjs' } }),
    );
    const { servers } = start();
    const failed = await servers.prepare([scene('admin')]).catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(SnapshotServerUnavailable);
    expect((failed as Error).message).toMatch(/"admin".*exit code was 7/);
  });

  it('never lets what a server prints reach the failure', async () => {
    put(
      fixture.linked,
      'admin/exit.cjs',
      "console.log('planted-secret-value'); console.error('planted-secret-value'); process.exit(3);",
    );
    put(
      fixture.linked,
      'admin/package.json',
      JSON.stringify({ name: 'admin', scripts: { dev: 'node exit.cjs' } }),
    );
    const { servers } = start();
    const failed = await servers.prepare([scene('admin')]).catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(SnapshotServerUnavailable);
    expect(JSON.stringify(failed) + String((failed as Error).message)).not.toContain(
      'planted-secret-value',
    );
    expect((failed as Error).message).toContain('exit code was 3');
  });

  it('fails the run at the next check once a ready server has ended, never waiting on its port', async () => {
    const { servers, urls } = start();
    await servers.prepare([scene('admin')]);
    expect(() => servers.check()).not.toThrow();
    await fetch(`${urls.admin}/__exit?code=7`);
    for (let i = 0; i < 100 && !servers.exit('admin'); i++)
      await new Promise((resolve) => setTimeout(resolve, 100));
    // Another program now answers on the dead server's port.
    const port = Number(new URL(urls.admin as string).port);
    await listener('127.0.0.1', port);
    let failure: unknown;
    try {
      servers.check();
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(SnapshotServerUnavailable);
    expect((failure as Error).message).toMatch(/"admin"/);
    expect((failure as Error).message).toMatch(/exit code was 7/);
  });
});

describe('real Vite', () => {
  const vite = () => {
    const admin = join(import.meta.dirname, '..', '..', '..', 'apps', 'playground', 'admin');
    const pkg = createRequire(join(admin, 'package.json')).resolve('vite/package.json');
    return join(dirname(pkg), 'bin', 'vite.js');
  };

  it('exits on a taken port (strictPort), and the run fails naming the server', async () => {
    put(fixture.linked, 'admin/index.html', '<!doctype html><title>x</title>');
    put(
      fixture.linked,
      'admin/package.json',
      JSON.stringify({ name: 'admin', scripts: { dev: `node "${vite()}"` } }),
    );
    // Taken by a program that accepts connections and never answers, so Vite is what ends the wait.
    const taken = createNet(() => {}).listen(0, '127.0.0.1');
    await once(taken, 'listening');
    sockets.push(taken);
    const [other] = await freePorts(1);
    const { servers } = start({
      listen: given((taken.address() as { port: number }).port, other as number),
    });
    const failed = await servers.prepare([scene('admin')]).catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(SnapshotServerUnavailable);
    expect((failed as Error).message).toMatch(/"admin".*exit code was 1/);
  });
});

describe('who owns the port', () => {
  const owners = (listening: number[], tree: number[]): Owners => ({
    listeners: async () => listening,
    tree: async () => new Set(tree),
  });

  it('accepts a port only its own tree listens on', async () => {
    expect(await ownsPort(5000, 10, owners([11], [10, 11]))).toBe(true);
    expect(await ownsPort(5000, 10, owners([10, 11], [10, 11]))).toBe(true);
  });

  it('refuses a foreign owner, even beside its own', async () => {
    expect(await ownsPort(5000, 10, owners([99], [10, 11]))).toBe(false);
    expect(await ownsPort(5000, 10, owners([11, 99], [10, 11]))).toBe(false);
  });

  it('refuses a port nobody listens on and a lookup that fails', async () => {
    expect(await ownsPort(5000, 10, owners([], [10]))).toBe(false);
    const broken: Owners = {
      listeners: async () => {
        throw new Error('no netstat');
      },
      tree: async () => new Set([10]),
    };
    expect(await ownsPort(5000, 10, broken)).toBe(false);
  });

  it('reads netstat, lsof and process tables', () => {
    const netstat = [
      '  TCP    0.0.0.0:5000     0.0.0.0:0   LISTENING   11',
      '  TCP    127.0.0.1:5000   0.0.0.0:0   LISTENING   99',
      '  TCP    127.0.0.1:50001  127.0.0.1:5000  ESTABLISHED  11',
      '  TCP    [::]:50000       [::]:0      LISTENING   12',
    ].join('\r\n');
    expect(parseNetstat(netstat, 5000)).toEqual([11, 99]);
    // The state word is translated; the listener is still told by its foreign address.
    const spanish = netstat
      .replaceAll('LISTENING', 'ESCUCHANDO')
      .replaceAll('ESTABLISHED', 'ESTABLECIDO');
    expect(parseNetstat(spanish, 5000)).toEqual([11, 99]);
    const star = ['  TCP    *:5000   *:0   ESCUCHA   7', '  UDP    *:5000   *:*   8'].join('\n');
    expect(parseNetstat(star, 5000)).toEqual([7]);
    expect(parseLsof('p4242\nf3\np7\n')).toEqual([4242, 7]);
    expect([...descendants('1 0\n2 1\n3 2\n4 9\n', 1)].sort()).toEqual([1, 2, 3]);
  });

  it('tells the real system a process listens on its own port, and not another process', async () => {
    const script =
      "require('node:net').createServer().listen(0,'127.0.0.1',function(){console.log(this.address().port)})";
    const child = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'ignore'] });
    const idle = spawn(process.execPath, ['-e', 'setTimeout(()=>{},60000)'], { stdio: 'ignore' });
    stoppers.push(() => {
      child.kill();
      idle.kill();
    });
    const [chunk] = (await once(child.stdout, 'data')) as [Buffer];
    const port = Number(String(chunk).trim());
    expect(await ownsPort(port, child.pid as number, systemOwners)).toBe(true);
    expect(await ownsPort(port, idle.pid as number, systemOwners)).toBe(false);
  });

  it.skipIf(process.platform !== 'win32')(
    'fails the run when another program already answers on the port, as Expo would not exit',
    async () => {
      const foreign = await listener('127.0.0.1');
      const [other] = await freePorts(1);
      const { servers } = start({ listen: given(other as number, foreign.port) });
      // The app binds every address without strictPort, so it starts beside the foreign listener.
      const failed = await servers.prepare([scene('app')]).catch((error: unknown) => error);
      expect(failed).toBeInstanceOf(SnapshotRefused);
      expect((failed as Error).message).toMatch(
        /Another program is listening where the app server runs/,
      );
    },
  );

  it('fails the run when the lookup fails', async () => {
    const broken: Owners = {
      listeners: async () => {
        throw new Error('no lookup');
      },
      tree: async () => new Set(),
    };
    const { servers } = start({ owners: broken });
    // Its own sentence: the lookup failed, nobody was seen listening.
    await expect(servers.prepare([scene('admin')])).rejects.toThrow(
      /could not look up who listens/,
    );
  });

  it('checks the ports again on demand, and says whether a foreign owner or the lookup failed', async () => {
    let listening: number[] | 'fail' | 'ours' = 'ours';
    const owners: Owners = {
      listeners: async () => {
        if (listening === 'fail') throw new Error('no lookup');
        return listening === 'ours' ? [] : listening;
      },
      tree: async () => new Set(),
    };
    // Ask the real system while the servers start; swap the answer afterwards.
    const real: Owners = systemOwners;
    let live = true;
    const both: Owners = {
      listeners: (port) => (live ? real.listeners(port) : owners.listeners(port)),
      tree: (pid) => real.tree(pid),
    };
    const { servers } = start({ owners: both });
    await servers.prepare([scene('admin')]);
    await servers.verify();
    live = false;
    listening = [999_999];
    await expect(servers.verify()).rejects.toThrow(/Another program is listening/);
    listening = 'fail';
    await expect(servers.verify()).rejects.toThrow(/could not look up who listens/);
  });
});

describe('a product with one surface', () => {
  beforeEach(() => rmSync(join(fixture.linked, 'app', 'package.json')));

  it('starts only the surface it has', async () => {
    const { servers, urls } = start();
    await servers.prepare([scene('admin')]);
    expect((await fetch(`${urls.admin}/?key=x`)).status).toBe(200);
    expect(existsSync(join(fixture.linked, 'app', 'served.log'))).toBe(false);
    await expect(fetch(`${urls.app}/`, { signal: AbortSignal.timeout(1500) })).rejects.toThrow();
  });

  it('refuses a scene of the missing surface with one sentence, starting nothing', async () => {
    const { servers, urls } = start();
    await expect(servers.prepare([scene('admin'), scene('app')])).rejects.toThrow(
      /no app folder with a package\.json/,
    );
    expect(urls).toEqual({});
    expect(existsSync(join(fixture.linked, 'admin', 'served.log'))).toBe(false);
  });
});

describe('packages', () => {
  it('refuses a worktree without its own install, even when a folder above has one', async () => {
    const worktree = worktreeFixture(fakeSurfaces());
    try {
      installed(join(worktree.main, '..'));
      const urls = {} as never;
      const servers = snapshotServers(worktree.linked, snapshotEnvironment(worktree.linked), urls);
      await expect(servers.prepare([scene('admin')])).rejects.toThrow(/no installed packages/);
      await servers.stop();
    } finally {
      worktree.remove();
    }
  });

  it('fails the next check when packages are installed during the run', async () => {
    const { servers } = start();
    await servers.prepare([scene('admin')]);
    expect(() => servers.check()).not.toThrow();
    writeFileSync(join(fixture.linked, 'node_modules/.modules.yaml'), 'layoutVersion: 6\n');
    expect(() => servers.check()).toThrow(/Packages were installed/);
  });

  it('fails the next check when the lockfile changes during the run', async () => {
    const { servers } = start();
    await servers.prepare([scene('admin')]);
    writeFileSync(join(fixture.linked, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n# changed\n');
    expect(() => servers.check()).toThrow(/Packages were installed/);
  });
});
