import { type ChildProcess, execFileSync, fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { themes } from '@buffcore/tokens';
import type { Browser, Page } from 'playwright-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as driver from './commands/prototype/browser.ts';
import { snapshot } from './commands/prototype/snapshot-command.ts';
import { oneHeavyBrowserSuite } from './test/playground-run-lock.ts';

const product = vi.hoisted(() => ({ root: '', url: '' }));
vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  findRoot: () => product.root,
  loadEnv: () => ({ APE_ENV: 'development', APE_APP_URL: product.url, APE_ADMIN_URL: product.url }),
}));
const installed = await driver.launchBrowser().then(
  async (browser) => {
    await browser.close();
    return true;
  },
  () => false,
);

describe.skipIf(!installed)('SP2 render failures in headless Chromium', () => {
  oneHeavyBrowserSuite();
  let server: ChildProcess;
  let commit: string;
  let browsers: Browser[];
  let pages: Page[];
  let stopping = false;
  let pending: Promise<void> | undefined;
  beforeEach(async () => {
    vi.stubEnv('LC_ALL', 'en');
    vi.stubEnv('SP2_TEST_SECRET', 'planted-secret');
    product.root = await mkdtemp(join(tmpdir(), 'ape-sp2-'));
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: product.root, encoding: 'utf8', windowsHide: true }).trim();
    git('init', '-q');
    await mkdir(join(product.root, 'prototype/data'), { recursive: true });
    await writeFile(
      join(product.root, 'buffcore.config.ts'),
      "export default { name: 'test', locales: ['en'] };\n",
    );
    await writeFile(join(product.root, 'prototype/data/notes.ts'), 'export const notes = [];\n');
    git('add', '.');
    git('-c', 'user.name=T', '-c', 'user.email=t@example.test', 'commit', '-qm', 'fixture');
    commit = git('rev-parse', '--short', 'HEAD');
    server = fork(join(import.meta.dirname, 'test/prototype-render-server.cjs'), [], {
      silent: true,
      windowsHide: true,
      execArgv: [],
    });
    const [port] = await once(server, 'message');
    product.url = `http://127.0.0.1:${port}`;
    browsers = [];
    pages = [];
    stopping = false;
    pending = undefined;
    const session = driver.browserSession;
    vi.spyOn(driver, 'browserSession').mockImplementation(() => {
      const current = session();
      return {
        ...current,
        async get() {
          if (stopping) throw new Error('Fixture stopped');
          const browser = await current.get();
          if (!browsers.includes(browser)) browsers.push(browser);
          return browser;
        },
      };
    });
    const open = driver.openPage;
    vi.spyOn(driver, 'openPage').mockImplementation(async (...args) => {
      if (!browsers.includes(args[0])) browsers.push(args[0]);
      const page = await open(...args);
      pages.push(page);
      return page;
    });
  });
  afterEach(async () => {
    stopping = true;
    await Promise.all(browsers.map((browser) => browser.close()));
    await pending;
    if (server?.exitCode === null) {
      server.kill();
      await once(server, 'exit');
    }
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    process.exitCode = undefined;
    await rm(product.root, { recursive: true, force: true });
  });

  async function scenes(keys: string[]) {
    await writeFile(
      join(product.root, 'prototype/scenes.ts'),
      `export default { theme: ${JSON.stringify({ ...themes.neutral, key: 'fixture' })}, scenes: ${JSON.stringify(
        keys.map((key) => ({
          key,
          title: key,
          surface: 'app',
          frame: 'phone',
          view: 'V',
          props: {},
        })),
      )}, flows: [] };\n`,
    );
  }
  async function run(flags: Parameters<typeof snapshot>[0], json = true) {
    const stdout: string[] = [];
    const logs: string[] = [];
    const write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      stdout.push(String(chunk));
      return true;
    });
    const log = vi.spyOn(console, 'log').mockImplementation((line) => logs.push(String(line)));
    const error = vi.spyOn(console, 'error').mockImplementation((line) => logs.push(String(line)));
    // A main-branch regression must fail on this bound, rather than leave a 120-second wait.
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      pending = snapshot({ ...flags, json });
      await Promise.race([
        pending,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('SP2 render deadline was not enforced')),
            14_000,
          );
        }),
      ]);
      return {
        code: Number(process.exitCode ?? 0),
        out: json ? JSON.parse(stdout.join('')) : undefined,
        text: [...stdout, ...logs].join('\n'),
      };
    } finally {
      clearTimeout(timer);
      write.mockRestore();
      log.mockRestore();
      error.mockRestore();
    }
  }
  async function stopped() {
    expect(browsers.length).toBeGreaterThan(0);
    expect(browsers.every((browser) => !browser.isConnected())).toBe(true);
    expect(pages.every((page) => page.isClosed())).toBe(true);
    const exited = once(server, 'exit');
    server.send('stop');
    await exited;
    expect(server.exitCode).toBe(0);
  }
  const report = async () =>
    JSON.parse(
      await readFile(join(product.root, 'prototype/snapshots', commit, 'report.json'), 'utf8'),
    );

  const failing = [
    ['throws', 'Widget exploded', true],
    ['console', 'Widget could not mount', true],
    ['never', 'Rendering did not finish within 6 seconds', true],
    ['fonts', 'Rendering did not finish within 6 seconds', true],
    ['busy', 'Rendering did not finish within 6 seconds', true],
  ] as const;
  it.each([
    ...failing.map(([key, message, retried]) => [key, message, retried, 2] as const),
    ...[1, 4].flatMap((pages) =>
      failing.slice(0, 3).map(([key, message, retried]) => [key, message, retried, pages] as const),
    ),
  ])(
    'reports %s and finishes the remaining scenes (%#)',
    async (key, message, retried, pages) => {
      await scenes(['healthy', key, 'after']);
      const started = Date.now();
      const result = await run({ sceneTimeout: 3, pages });
      expect(Date.now() - started).toBeLessThan(20_000);
      expect(result.code).toBe(1);
      expect(result.out).toMatchObject({ ok: false, scene: null, commit });
      expect(result.out.diagnostics.subjects).toContain(key);
      expect(JSON.stringify(result.out.diagnostics)).toContain(message);
      expect(result.out.retried).toEqual(retried ? [key] : undefined);
      expect(result.text).not.toContain('planted-secret');
      const saved = await report();
      expect(saved.scenes.map((scene: { key: string }) => scene.key)).toEqual([
        'healthy',
        key,
        'after',
      ]);
      expect(saved.problems).toContainEqual(
        expect.objectContaining({ check: 'render', scene: key }),
      );
      expect(
        saved.scenes.find((scene: { key: string }) => scene.key === 'healthy').screenshots.fixture,
      ).toBeTruthy();
      expect(JSON.stringify(saved)).not.toContain('planted-secret');
      await stopped();
    },
    40_000,
  );

  it('returns the page error and scene key in text mode too', async () => {
    await scenes(['throws']);
    const result = await run({ sceneTimeout: 3 }, false);
    expect(result.code).toBe(1);
    expect(result.text).toContain('Widget exploded');
    expect(result.text).toContain('throws');
    expect(result.text).not.toContain('planted-secret');
    await stopped();
  });

  it('retries in a fresh page with twice the deadline and announces the retry in Spanish', async () => {
    await scenes(['healthy', 'slow']);
    vi.stubEnv('LC_ALL', 'es');
    const open = driver.openScene;
    const attempts: Page[] = [];
    vi.spyOn(driver, 'openScene').mockImplementation(async (page, url, language) => {
      if (new URL(url).searchParams.get('key') !== 'slow' || attempts.includes(page))
        return open(page, url, language);
      attempts.push(page);
      if (attempts.length === 1) return open(page, url.replace('key=slow', 'key=never'), language);
      expect(attempts[0]?.isClosed()).toBe(true);
      // This attempt could not have passed within the original four-second budget.
      await delay(4100);
      return open(page, url, language);
    });
    const result = await run({ sceneTimeout: 4, pages: 1 }, false);
    expect(result.code).toBe(0);
    expect(attempts).toHaveLength(2);
    expect(result.text).toContain(
      'Se reintentaron una vez con el doble de tiempo de renderizado: slow.',
    );
    expect((await report()).scenes[1]).toMatchObject({ key: 'slow', retried: true });
    await stopped();
  }, 30_000);

  it('passes a page that threw once, and keeps the redacted first line', async () => {
    await scenes(['healthy', 'flaky']);
    const open = driver.openScene;
    const attempts: Page[] = [];
    vi.spyOn(driver, 'openScene').mockImplementation(async (page, url, language) => {
      if (new URL(url).searchParams.get('key') !== 'flaky' || attempts.includes(page))
        return open(page, url, language);
      attempts.push(page);
      const first = attempts.length === 1;
      return open(page, first ? url.replace('key=flaky', 'key=throws') : url, language);
    });
    const result = await run({ pages: 1 }, false);
    expect(result.code).toBe(0);
    expect(attempts).toHaveLength(2);
    expect(attempts[0]?.isClosed()).toBe(true);
    expect(result.text).toMatch(/Retried once after a render error: flaky. First error: .*Widget/);
    expect(result.text).not.toContain('planted-secret');
    const saved = await report();
    expect(saved.scenes[1]).toMatchObject({
      key: 'flaky',
      retried: true,
      retryError: expect.stringContaining('Widget exploded'),
    });
    expect(JSON.stringify(saved)).not.toContain('planted-secret');
    await stopped();
  }, 30_000);

  it('fails on a check finding and draws the next scene without retrying the finding', async () => {
    await scenes(['faint', 'after']);
    const result = await run({ pages: 1 });
    expect(result.code).toBe(1);
    expect(result.out.retried).toBeUndefined();
    const saved = await report();
    expect(saved.problems).toContainEqual(
      expect.objectContaining({ scene: 'faint', check: 'contrast' }),
    );
    expect(saved.scenes.map((scene: { key: string }) => scene.key)).toEqual(['faint', 'after']);
    expect(pages).toHaveLength(3);
    await stopped();
  });

  it('fails a scene that threw twice after another scene warmed the surface', async () => {
    await scenes(['healthy', 'throws']);
    const result = await run({ sceneTimeout: 3 });
    expect(result.code).toBe(1);
    expect(JSON.stringify(result.out.diagnostics)).toContain('Widget exploded');
    expect(pages).toHaveLength(4); // warm-up, healthy scene, failed scene and its one retry
    expect((await report()).scenes[0].screenshots.fixture).toBeTruthy();
    await stopped();
  });

  it('a --scene run that matches every scene, on its own, still says it is partial', async () => {
    await scenes(['home', 'settings']);
    expect((await run({ scene: '*' })).code).toBe(0);
    expect((await report()).scene).toBe('*');
    expect((await run({ scene: ['home', 'settings'] })).code).toBe(0);
    expect((await report()).scene).toEqual(['home', 'settings']);
    await stopped();
  }, 20_000);

  it('records all patterns, runs their union once, and keeps the single-pattern shape', async () => {
    await scenes(['home', 'design-a', 'design-b', 'settings']);
    const result = await run({ scene: ['design-b', 'design-*'] });
    expect(result.code).toBe(0);
    expect(result.out.scene).toEqual(['design-b', 'design-*']);
    const saved = await report();
    expect(saved.scene).toEqual(['design-b', 'design-*']);
    expect(saved.scenes.map((scene: { key: string }) => scene.key)).toEqual([
      'design-a',
      'design-b',
    ]);
    // One surface warm-up and exactly one page per chosen scene.
    expect(pages).toHaveLength(3);
    const single = await run({ scene: ['home'] });
    expect(single.out.scene).toBe('home');
    expect((await report()).scene).toBe('home');
    const all = ['home', 'design-*', 'settings'];
    expect((await run({ scene: all })).out.scene).toEqual(all);
    expect((await report()).scene).toEqual(all);
    await stopped();
  }, 20_000);

  it('names an unmatched pattern in safe JSON before starting a browser', async () => {
    await scenes(['home']);
    const result = await run({ scene: ['home', 'missing-a', 'missing-b'] });
    expect(result.code).toBe(2);
    expect(JSON.stringify(result.out.diagnostics)).toContain('missing-a');
    expect(JSON.stringify(result.out.diagnostics)).toContain('missing-b');
    expect(browsers).toHaveLength(0);
  });
});
