import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { HostPartSources, Viewer } from '@buffcore/contracts/workbench';
import type { Theme } from '@buffcore/tokens';
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { harborTheme } from '../../../apps/playground/prototype/studio-host-theme.ts';
import { launchBrowser } from './commands/prototype/browser.ts';
import { bundlePage } from './commands/ui/page.ts';
import { Runner } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';

// The run's one studio build stands in for bundling here (src/test/studio-page-setup.ts).
vi.mock('esbuild', () => import('./test/studio-page-replay.ts'));

const viewer: Viewer = { name: 'Rae Reviewer', role: 'reviewer', rights: ['comment'] };
let script: string;
let browser: Browser;
beforeAll(async () => {
  script = await bundlePage();
  browser = await launchBrowser();
}, 60_000);
afterAll(async () => {
  await browser?.close();
});

/** The built-in page behind a host proxy that serves its modules, as a host would. */
async function hosted(hostParts?: HostPartSources, theme?: Theme) {
  const server = createUiServer({
    product: 'Synthetic host',
    script: async () => script,
    stack: new Stack('.', { app: '', admin: '', api: '' }),
    runner: new Runner('.'),
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    hostParts,
    theme,
    signIn: async () => ({ viewer }),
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
          },
        }),
      },
    ],
  });
  await listenLocal(server, 0);
  const proxy = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://host.invalid').pathname;
    if (!path.startsWith('/modules/')) return void server.emit('request', req, res);
    res.writeHead(200, { 'content-type': 'text/javascript' });
    res.end(`export function mount(element, viewer) {
      (globalThis.hostCalls ??= []).push({ path: ${JSON.stringify(path)}, viewer, argc: arguments.length });
      element.textContent = 'Members of this studio';
    }`);
  });
  await listenLocal(proxy, 0);
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${(proxy.address() as AddressInfo).port}`);
  return {
    page,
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
const token = (name: string) =>
  `getComputedStyle(document.documentElement).getPropertyValue('--${name}').trim()`;

describe('host rail entries and a host theme in the built-in studio, headless', () => {
  it('draws the entries as rail rows that open their module, in the host theme', async () => {
    const host = await hosted(
      {
        label: 'Harbor Studio',
        rail: [{ id: 'team', label: 'Team', source: '/modules/team.js', icon: 'users' }],
      },
      harborTheme,
    );
    try {
      const rail = host.page.locator('[data-host-rail]');
      await rail.getByText('Harbor Studio', { exact: true }).waitFor();
      expect(await host.page.evaluate(() => 'hostCalls' in globalThis)).toBe(false);
      await rail.getByRole('button', { name: 'Team', exact: true }).click();
      await host.page.getByText('Members of this studio', { exact: true }).waitFor();
      expect(
        await host.page.evaluate(() => (globalThis as { hostCalls?: unknown }).hostCalls),
      ).toEqual([{ path: '/modules/team.js', viewer, argc: 2 }]);
      expect(await host.page.evaluate(token('brand-solid'))).toBe(
        harborTheme.color.light['brand-solid'],
      );
    } finally {
      await host.close();
    }
  }, 30_000);

  it('keeps the studio its own look and rail when the host passes no theme and no entries', async () => {
    const host = await hosted();
    try {
      await host.page.getByText('Synthetic host', { exact: true }).waitFor();
      expect(await host.page.locator('[data-host-rail]').count()).toBe(0);
      expect(await host.page.locator('#studio-theme').count()).toBe(0);
      expect(await host.page.evaluate(token('brand-solid'))).toBe('#ffc83d');
    } finally {
      await host.close();
    }
  }, 30_000);
});
