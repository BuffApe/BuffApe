// @vitest-environment node

// The one-press Approve journey, end to end: the real studio page against the real studio server
// over a real Git product. Only outside processes are stood in for: the screen-capture child writes
// its report and images as the real one does; `ape prototype version` runs for real.
import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser } from '../../../../cli/src/commands/prototype/browser.ts';
import { studioEnglish } from '../studio/i18n/english.ts';
import { journeyProduct, journeyStart } from './test/approve-journey-product.ts';

// Keep server-only Node types outside this browser package's DOM type graph.
const cliModule = (file: string) =>
  pathToFileURL(resolve(import.meta.dirname, '../../../../cli/src', file)).href;
const { createUiServer, listenLocal } = await import(cliModule('commands/ui/server.ts'));
const { Stack } = await import(cliModule('commands/ui/stack.ts'));
const { startChild } = await import(cliModule('commands/ui/runner.ts'));
const { studioRoutes } = await import(cliModule('commands/ui/studio-routes.ts'));
const { studioState } = await import(cliModule('commands/ui/studio-state.ts'));
const { SnapshotRunner } = await import(cliModule('test/snapshot-runner.ts'));

const token = 'journey-token';
let browser: Awaited<ReturnType<typeof launchBrowser>>;
let studioScript: string;
const servers: Server[] = [];
const roots: string[] = [];

beforeAll(async () => {
  const build = createRequire(new URL('../../../../cli/package.json', import.meta.url))('esbuild');
  const bundle = await build.build({
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    jsx: 'automatic',
    logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"production"' },
    stdin: {
      resolveDir: import.meta.dirname,
      contents: `import { mountStudio } from './mount.tsx';
        mountStudio(document.getElementById('root'), { token: ${JSON.stringify(token)}, locale: 'en' });`,
    },
  });
  studioScript = bundle.outputFiles[0].text;
  build.stop();
  browser = await launchBrowser();
}, 90_000);

afterAll(async () => {
  await browser?.close();
  for (const server of servers) {
    server.closeAllConnections();
    server.close();
  }
  for (const root of roots) {
    if (!root.startsWith(join(realpathSync.native(tmpdir()), 'buffcore-journey-')))
      throw new Error('Unexpected path');
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  }
});

async function listen(server: Server) {
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No address');
  return `http://127.0.0.1:${address.port}`;
}

const stops = Object.entries(studioEnglish)
  .filter(([key]) => key.startsWith('simple.one.stop.'))
  .map(([, text]) => String(text));

it('one press of Approve saves the agent files, checks the screens, records and approves', {
  timeout: 240_000,
}, async () => {
  const product = journeyProduct();
  roots.push(product.root);
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: product.root, encoding: 'utf8', stdio: 'pipe' }).trim();
  const app = await listen(
    createServer((_req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end('<!doctype html><p>App</p>');
    }),
  );
  const stack = new Stack(product.root, { app, admin: app, api: app }, undefined, async () => true);
  await stack.check();
  const started: string[] = [];
  const runner = new SnapshotRunner(product.root, journeyStart(startChild, started));
  const plan = () => ({
    changes: [{ id: 'C-001', title: 'First', type: 'feature', milestone: 'First' }],
    seeds: [],
    prototypeHome: true,
  });
  const facts = { product: 'Journey', stack, runner, plan };
  const studio = createUiServer({
    token,
    product: 'Journey',
    script: async () => studioScript,
    stack,
    runner,
    plan,
    routes: studioRoutes(
      product.root,
      studioState(product.root, facts, async () => [], undefined, true),
      true,
    ),
  });
  servers.push(studio);
  const origin = `http://127.0.0.1:${await listenLocal(studio, 0)}`;
  const page = await (await browser.newContext()).newPage();
  const seen = new Set<string>();
  await page.goto(`${origin}/?locale=en&mode=light#/prototype`);
  const approve = page.getByRole('button', { name: 'Approve', exact: true });
  await approve.waitFor({ timeout: 60_000 });
  await expect.poll(() => approve.isEnabled(), { timeout: 60_000 }).toBe(true);
  // Only the visible Approve: no Save, no snapshot, no Record by hand.
  await approve.click();
  const file = join(product.root, 'prototype/versions/C-001.json');
  const why = async () =>
    JSON.stringify({
      started,
      log: git('log', '--oneline'),
      status: git('status', '--porcelain'),
      runs: runner.all(),
      bar: (await page.locator('body').innerText()).slice(-1500),
    });
  await expect
    .poll(
      async () => {
        const text = await page.locator('body').innerText();
        for (const stop of stops) if (text.includes(stop)) seen.add(stop);
        // Done means committed: the approval in Git, not bytes on their way there.
        if (!existsSync(file)) return undefined;
        try {
          return JSON.parse(git('show', 'HEAD:prototype/versions/C-001.json')).approved?.version;
        } catch {
          return undefined;
        }
      },
      { timeout: 120_000, interval: 500 },
    )
    .toBe(1)
    .catch(async (error) => {
      throw new Error(`${error}\n${await why()}`);
    });
  expect([...seen]).toEqual([]);
  // The agent's file, the screens and the version are all in Git, and nothing is left unsaved.
  const tracked = git('ls-tree', '-r', '--name-only', 'HEAD');
  expect(tracked).toContain(product.agentFile);
  expect(tracked).toMatch(/prototype\/snapshots\/[0-9a-f]+\/report\.json/);
  expect(tracked).toMatch(/prototype\/snapshots\/[0-9a-f]+\/home\.png/);
  expect(tracked).toContain('prototype/versions/C-001.json');
  await expect.poll(() => git('status', '--porcelain'), { timeout: 20_000 }).toBe('');
  const record = JSON.parse(git('show', 'HEAD:prototype/versions/C-001.json'));
  expect(record.versions).toHaveLength(1);
  expect(record.approved.version).toBe(1);
  expect(started.filter((args) => args.startsWith('prototype version'))).toHaveLength(1);
});
