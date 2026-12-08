import { request, type Server } from 'node:http';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { launchBrowser } from './commands/prototype/browser.ts';
import { localCode } from './commands/ui/code.ts';
import { newToken } from './commands/ui/guard.ts';
import { bundlePage } from './commands/ui/page.ts';
import { Runner } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';

// The run's one studio build stands in for bundling here (src/test/studio-page-setup.ts).
vi.mock('esbuild', () => import('./test/studio-page-replay.ts'));

const servers: Server[] = [];
const contexts: BrowserContext[] = [];
const storageKey = 'ape.studio.token';
const refusal = /The studio no longer accepts this tab/;
let browser: Browser;
let script: string;

beforeAll(async () => {
  script = await bundlePage();
  browser = await launchBrowser();
}, 60_000);
afterEach(async () => {
  await Promise.all(contexts.splice(0).map((context) => context.close()));
  await Promise.all(servers.splice(0).map((server) => close(server)));
  vi.restoreAllMocks();
});
afterAll(async () => browser?.close());

function close(server: Server): Promise<void> {
  return new Promise((done) => server.close(() => done()));
}

async function fixture(port = 0, hosted = false) {
  const token = newToken();
  const code = localCode(() => {});
  let printed = '';
  code.print((text) => {
    printed = text;
  });
  const server = createUiServer({
    token,
    code,
    product: 'Tab product',
    script: async () => script,
    runner: new Runner(process.cwd(), () => {
      throw new Error('no children');
    }),
    stack: new Stack(process.cwd(), { app: '', admin: '', api: '' }),
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    ...(hosted
      ? {
          signIn: async () => ({ viewer: { name: 'Host', role: 'owner', rights: 'all' as const } }),
        }
      : {}),
    routes: [
      {
        method: 'GET',
        path: '/api/studio',
        readable: true,
        handle: () => ({
          status: 200,
          body: {
            product: { name: 'Tab product', branch: 'main' },
            agents: { file: null, found: [] },
            stack: { state: 'stopped', app: '', admin: '', api: '' },
            seeds: [],
            runs: {},
          },
        }),
      },
    ],
  });
  servers.push(server);
  const listening = await listenLocal(server, port);
  return { server, token, code: printed, port: listening, origin: `http://127.0.0.1:${listening}` };
}

async function tab(context?: BrowserContext): Promise<Page> {
  if (!context) {
    context = await browser.newContext();
    contexts.push(context);
  }
  return context.newPage();
}

const admitted = (page: Page) => page.getByText('Tab product', { exact: true }).waitFor();

function api(port: number, token: string, headers: Record<string, string | undefined> = {}) {
  return new Promise<{ status: number; text: string; headers: object }>((done, failed) => {
    const req = request(
      {
        hostname: '127.0.0.1',
        port,
        path: '/api/state',
        headers: { 'x-ape-token': token, ...headers },
      },
      (res) => {
        let text = '';
        res.on('data', (part) => {
          text += part;
        });
        res.on('end', () => done({ status: res.statusCode ?? 0, text, headers: res.headers }));
      },
    );
    req.on('error', failed);
    req.end();
  });
}

describe('the local studio tab through its real server', () => {
  it('removes a validated URL token and remembers it through navigation and reload', async () => {
    const f = await fixture();
    const page = await tab();
    const references: { path: string | undefined; referrer: string }[] = [];
    f.server.on('request', (req) =>
      references.push({ path: req.url, referrer: req.headers.referer ?? '' }),
    );
    await page.goto(`${f.origin}/?token=${f.token}&keep=1#/brand`);
    await admitted(page);
    expect(page.url()).toBe(`${f.origin}/?keep=1#/brand`);
    expect(await page.evaluate((key) => sessionStorage.getItem(key), storageKey)).toBe(f.token);
    await page.reload();
    await admitted(page);
    await page.goto(`${f.origin}/#/plan`);
    await admitted(page);
    expect(page.url()).toBe(`${f.origin}/#/plan`);
    expect(references.some(({ path }) => path === '/page.js')).toBe(true);
    expect(references.map(({ referrer }) => referrer).join('\n')).not.toContain(f.token);
  });

  it('requires admission in a fresh tab, popup, or browser context', async () => {
    const f = await fixture();
    const first = await tab();
    await first.goto(`${f.origin}/?token=${f.token}`);
    await admitted(first);
    for (const page of [await tab(first.context()), await tab()]) {
      await page.goto(f.origin);
      await page.getByText(refusal).waitFor();
      expect(await page.evaluate((key) => sessionStorage.getItem(key), storageKey)).toBeNull();
    }
    const popupReady = first.waitForEvent('popup');
    await first.evaluate(() => window.open('/#/brand'));
    const popup = await popupReady;
    await popup.getByText(refusal).waitFor();
    // The popup's inherited sessionStorage must not admit it, even on its next reload.
    await popup.reload();
    await popup.getByText(refusal).waitFor();
  });

  it('recovers once with the printed code, then reloads without putting its token in a URL', async () => {
    const f = await fixture();
    const page = await tab();
    const navigations: string[] = [];
    page.on('framenavigated', (frame) => navigations.push(frame.url()));
    await page.goto(`${f.origin}/#/brand`);
    await page.getByLabel('Type the code pnpm ape ui printed in your terminal').fill(f.code);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await admitted(page);
    expect(page.url()).toBe(`${f.origin}/#/brand`);
    expect(navigations.join('\n')).not.toContain(f.token);
    await page.reload();
    await admitted(page);
    const second = await tab(page.context());
    await second.goto(f.origin);
    await second.getByLabel('Type the code pnpm ape ui printed in your terminal').fill(f.code);
    await second.getByRole('button', { name: 'Continue', exact: true }).click();
    await second.getByText(/That code doesn't work/).waitFor();
    // The printed URL token remains reusable for this run, as before.
    await second.goto(`${f.origin}/?token=${f.token}`);
    await admitted(second);
  });

  it('uses the existing refusal for a wrong stored or URL token', async () => {
    const f = await fixture();
    const page = await tab();
    await page.goto(`${f.origin}/?token=wrong`);
    await page.getByText(refusal).waitFor();
    expect(page.url()).toBe(`${f.origin}/`);
    expect(await page.evaluate((key) => sessionStorage.getItem(key), storageKey)).toBeNull();
    await page.evaluate((key) => sessionStorage.setItem(key, 'wrong'), storageKey);
    await page.reload();
    await page.getByText(refusal).waitFor();
  });

  it('refuses the old session when a new server listens on the same origin', async () => {
    const f = await fixture();
    const page = await tab();
    await page.goto(`${f.origin}/?token=${f.token}`);
    await admitted(page);
    expect(await page.evaluate((key) => sessionStorage.getItem(key), storageKey)).toBe(f.token);
    await close(f.server);
    const next = await fixture(f.port);
    expect(next.token).not.toBe(f.token);
    await page.reload();
    await page.getByText(refusal).waitFor();
    expect(await page.evaluate((key) => sessionStorage.getItem(key), storageKey)).toBe(f.token);
    await page.getByLabel('Type the code pnpm ape ui printed in your terminal').fill(next.code);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await admitted(page);
    await page.reload();
    await admitted(page);
  });

  it('refuses a foreign Origin or Host even with the session credential, without logging it', async () => {
    const logs = [vi.spyOn(console, 'log'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')];
    const f = await fixture();
    const page = await tab();
    const messages: string[] = [];
    page.on('console', (message) => messages.push(message.text()));
    await page.goto(`${f.origin}/?token=${f.token}`);
    await admitted(page);
    const replies = [];
    for (const headers of [
      { origin: 'https://foreign.test' },
      { origin: 'null' },
      { origin: `http://localhost:${f.port}` },
      { host: `foreign.test:${f.port}` },
    ]) {
      const answer = await api(f.port, f.token, headers);
      expect(answer.status).toBe(403);
      replies.push(answer);
    }
    expect((await api(f.port, f.token)).status).toBe(200);
    expect((await api(f.port, f.token, { origin: f.origin })).status).toBe(200);
    expect(JSON.stringify([replies, messages, logs.map((log) => log.mock.calls)])).not.toContain(
      f.token,
    );
    const foreign = await fixture();
    await page.goto(foreign.origin);
    expect(await page.evaluate((key) => sessionStorage.getItem(key), storageKey)).toBeNull();
    await page.getByText(refusal).waitFor();
    await page.goto(f.origin);
    await admitted(page);
  });

  it('leaves a host its own token and storage handling', async () => {
    const f = await fixture(0, true);
    const page = await tab();
    await page.goto(`${f.origin}/?token=host-token#/brand`);
    await admitted(page);
    expect(page.url()).toBe(`${f.origin}/?token=host-token#/brand`);
    expect(await page.evaluate((key) => sessionStorage.getItem(key), storageKey)).toBeNull();
    expect(
      (await api(f.port, '', { host: 'studio.host.test', origin: 'https://host.test' })).status,
    ).toBe(200);
  });
});
