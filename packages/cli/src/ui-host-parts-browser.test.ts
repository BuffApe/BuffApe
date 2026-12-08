import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { HostPartSources, Viewer } from '@buffcore/contracts/workbench';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { launchBrowser } from './commands/prototype/browser.ts';
import { bundlePage } from './commands/ui/page.ts';
import { Runner } from './commands/ui/runner.ts';
import {
  createUiServer,
  listenLocal,
  type SignIn,
  type UiServerOptions,
} from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';

// The run's one studio build stands in for bundling here (src/test/studio-page-setup.ts).
vi.mock('esbuild', () => import('./test/studio-page-replay.ts'));

const viewer: Viewer = {
  name: 'Rae Reviewer',
  email: 'rae@example.test',
  role: 'reviewer',
  rights: ['comment'],
};
const sources: HostPartSources = {
  'top.end': '/modules/machine.js',
  'agents.end': '/modules/agents.js',
  'top.below': '/modules/usage.js',
};
let script: string;
let browser: Browser;
beforeAll(async () => {
  script = await bundlePage();
  browser = await launchBrowser();
}, 60_000);
afterAll(async () => {
  await browser?.close();
});

function options(): UiServerOptions {
  return {
    product: 'Synthetic host',
    script: async () => script,
    stack: new Stack('.', { app: '', admin: '', api: '' }),
    runner: new Runner('.'),
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  };
}
async function fixture(hostParts: HostPartSources | undefined = sources, signIn?: SignIn) {
  let current: Viewer | null = viewer;
  const imports: string[] = [];
  const run = vi.fn();
  const input = options();
  input.runner.run = run;
  const server = createUiServer({
    ...input,
    hostParts,
    signIn: signIn ?? (async () => (current ? { viewer: current } : null)),
    routes: [
      {
        method: 'GET',
        path: '/api/studio',
        readable: true,
        handle: ({ identity }) => ({
          status: 200,
          body: {
            viewer: identity?.viewer,
            product: { name: 'Synthetic host', branch: 'main' },
            agents: { file: null, found: [] },
            stack: { state: 'stopped', app: '', admin: '', api: '' },
            runs: {},
            seeds: [],
            privateSettings: { never: 'module-argument' },
          },
        }),
      },
    ],
  });
  await listenLocal(server, 0);
  const proxy = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://host.invalid').pathname;
    if (!path.startsWith('/modules/')) return void server.emit('request', req, res);
    imports.push(path);
    res.writeHead(200, { 'content-type': 'text/javascript' });
    if (path.endsWith('/missing.js')) return void res.end('export default function mount() {}');
    if (path.endsWith('/error.js'))
      return void res.end('throw new Error("synthetic load failure")');
    res.end(`export function mount(element, viewer) {
      const calls = globalThis.hostCalls ??= [];
      calls.push({ path: ${JSON.stringify(path)}, viewer, keys: Object.keys(viewer), argc: arguments.length });
      element.textContent = ${JSON.stringify(path)};
      return () => { (globalThis.hostCleanups ??= []).push(${JSON.stringify(path)}); element.replaceChildren(); };
    }`);
  });
  await listenLocal(proxy, 0);
  const origin = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
  const page = await browser.newPage();
  return {
    page,
    origin,
    imports,
    run,
    viewer: (next: Viewer | null) => {
      current = next;
    },
    close: async () => {
      await page.close();
      await Promise.all([close(server), close(proxy)]);
    },
  };
}
const close = (server: Server) =>
  new Promise<void>((done, fail) => {
    server.closeAllConnections();
    server.close((error) => (error ? fail(error) : done()));
  });
const calls = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { hostCalls?: unknown[] }).hostCalls ?? []);

describe('trusted modules through the built-in studio in headless Chromium', () => {
  it('rejects sources without sign-in and rejects invalid URLs before serving a page', () => {
    expect(() => createUiServer({ ...options(), hostParts: sources })).toThrow('require signIn');
    for (const url of [
      '//foreign.test/a.js',
      'https://foreign.test/a.js',
      '/\\foreign.test/a.js',
      '/a\n.js',
    ])
      expect(() =>
        createUiServer({ ...options(), signIn: async () => null, hostParts: { 'top.end': url } }),
      ).toThrow();
  });
  it.each([undefined, false])(
    'mounts at the three existing places with exact limited Viewer (own: %s)',
    async (own) => {
      const host = await fixture();
      try {
        host.viewer({ ...viewer, ...(own === undefined ? {} : { own }) });
        await host.page.goto(host.origin);
        await host.page
          .locator('[data-studio-place="top.end"]')
          .getByText('/modules/machine.js', { exact: true })
          .waitFor();
        await host.page
          .locator('[data-studio-place="top.below"]')
          .getByText('/modules/usage.js', { exact: true })
          .waitFor();
        // Agents sits behind the header's settings gear.
        await host.page.getByRole('button', { name: 'Settings', exact: true }).click();
        await host.page.getByRole('button', { name: 'Agents', exact: true }).click();
        await host.page
          .locator('[data-studio-place="agents.end"]')
          .getByText('/modules/agents.js', { exact: true })
          .waitFor();
        const expected = { ...viewer, ...(own === undefined ? {} : { own }) };
        for (const entry of (await calls(host.page)) as {
          viewer: unknown;
          keys: string[];
          argc: number;
        }[]) {
          expect(entry.viewer).toStrictEqual(expected);
          expect(entry.keys).toStrictEqual(Object.keys(expected));
          expect(entry.argc).toBe(2);
        }
        expect((await calls(host.page)).length).toBe(3);
        // One full unchanged poll has completed before reading the count again.
        await host.page.waitForResponse((res) => res.url().endsWith('/api/studio'));
        expect((await calls(host.page)).length).toBe(3);
        const html = await (await fetch(host.origin)).text();
        expect(html).not.toContain(viewer.email);
        expect(html).not.toContain(viewer.name);
        const body = { id: 'test' };
        const refused = await fetch(`${host.origin}/api/run`, {
          method: 'POST',
          headers: { origin: host.origin, 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });
        expect(refused.status).toBe(403);
        expect(host.run).not.toHaveBeenCalled();
        host.viewer({ ...expected, rights: 'all', own: true });
        const foreign = await fetch(`${host.origin}/api/run`, {
          method: 'POST',
          headers: { origin: 'https://foreign.test', 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });
        expect(foreign.status).toBe(403);
        expect(host.run).not.toHaveBeenCalled();
      } finally {
        await host.close();
      }
    },
    30_000,
  );
  it.each(['absent', 'failed', 'invalid'] as const)(
    'never imports after %s sign-in',
    async (kind) => {
      const host = await fixture(sources, async () => {
        if (kind === 'failed') throw new Error('synthetic sign-in failure');
        if (kind === 'invalid')
          return { viewer: { ...viewer, rights: ['invented'] } as unknown as Viewer };
        return null;
      });
      try {
        await host.page.goto(host.origin);
        await host.page.waitForResponse((res) => res.url().endsWith('/api/studio'));
        expect(host.imports).toEqual([]);
      } finally {
        await host.close();
      }
    },
    30_000,
  );
  it('cleans up on identity changes and sign-out', async () => {
    const host = await fixture({ 'top.end': '/modules/machine.js' });
    try {
      await host.page.goto(host.origin);
      await host.page.getByText('/modules/machine.js', { exact: true }).waitFor();
      host.viewer({ ...viewer, name: 'Another reviewer', rights: [], own: false });
      await host.page.waitForFunction(
        () => (globalThis as unknown as { hostCalls: unknown[] }).hostCalls.length === 2,
      );
      host.viewer(null);
      await host.page.waitForFunction(
        () => (globalThis as unknown as { hostCleanups: unknown[] }).hostCleanups.length === 2,
      );
      expect(await host.page.locator('[data-host-part]').count()).toBe(0);
    } finally {
      await host.close();
    }
  }, 30_000);
  it.each(['error', 'missing'])(
    'contains a %s module and keeps other parts and core controls',
    async (failure) => {
      const host = await fixture({ ...sources, 'top.end': `/modules/${failure}.js` });
      try {
        await host.page.goto(host.origin);
        await host.page
          .locator('[data-studio-place="top.end"] section')
          .getByText('Machine could not load. You can keep using the studio.', { exact: true })
          .waitFor();
        await host.page.getByText('/modules/usage.js', { exact: true }).waitFor();
        // Agents sits behind the header's settings gear.
        await host.page.getByRole('button', { name: 'Settings', exact: true }).click();
        await host.page.getByRole('button', { name: 'Agents', exact: true }).click();
        await host.page.getByRole('heading', { name: 'Agents', exact: true }).waitFor();
        await host.page.getByText('/modules/agents.js', { exact: true }).waitFor();
      } finally {
        await host.close();
      }
    },
    30_000,
  );
  it('has no imports or host layout without sources', async () => {
    const host = await fixture({});
    try {
      await host.page.goto(host.origin);
      await host.page.getByText('Synthetic host', { exact: true }).waitFor();
      expect(host.imports).toEqual([]);
      expect(await host.page.locator('[data-studio-place]').count()).toBe(0);
    } finally {
      await host.close();
    }
  });
  it('does not execute descriptor HTML delimiters', async () => {
    const host = await fixture({
      'top.end': '/modules/machine.js?q=</script><script>globalThis.injected=true</script>',
    });
    try {
      await host.page.goto(host.origin);
      await host.page.getByText('/modules/machine.js', { exact: true }).waitFor();
      expect(await host.page.evaluate(() => 'injected' in globalThis)).toBe(false);
    } finally {
      await host.close();
    }
  });
});
