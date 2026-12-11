import { EventEmitter } from 'node:events';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdtemp, realpath, rm, symlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FRAME_SIZES, type Scenes, sceneUrl } from '@buffcore/config';
import { themes } from '@buffcore/tokens';
import type { Browser, ConsoleMessage, Page, Request, Response } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { writeTemplates } from './commands/create-template.ts';
import * as browserDriver from './commands/prototype/browser.ts';
import { launchBrowser, waitForScene } from './commands/prototype/browser.ts';
import * as fontChecks from './commands/prototype/fonts.ts';
import { adviceBudget } from './commands/prototype/scene-render.ts';
import { loadScenes } from './commands/prototype/snapshot-command.ts';
import { oneHeavyBrowserSuite } from './test/playground-run-lock.ts';
import { chromiumInstalled, smallScenes } from './test/prototype-browser.ts';
import { exportWeb, patchScaffoldMetro, serveWeb, startWeb } from './test/prototype-web.ts';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const playground = join(repo, 'apps/playground');

/** The actual scaffold, using the workspace's installed peers for an offline export. */
async function scaffold(root: string) {
  await writeTemplates(root, { name: 'font-check', appId: 'fontcheck', block: '44' }, false);
  await patchScaffoldMetro(join(root, 'apps', 'app'), repo);
  for (const folder of ['', 'app', 'admin']) {
    const target = folder ? join(root, 'apps', folder) : root;
    await symlink(
      join(playground, folder, 'node_modules'),
      join(target, 'node_modules'),
      'junction',
    );
  }
}

it('points scaffold Metro at the real workspace dependency folders', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ape-fonts-config-'));
  try {
    await scaffold(root);
    const config = readFileSync(join(root, 'apps', 'app', 'metro.config.cjs'), 'utf8');
    const playgroundModules = await realpath(join(playground, 'node_modules'));
    const paths = [playgroundModules, await realpath(join(playground, 'app', 'node_modules'))];
    const repoModules = join(repo, 'node_modules');
    if (existsSync(repoModules)) paths.push(await realpath(repoModules));
    const modules = paths.map((path) => path.split(sep).join('/'));
    expect(config).toContain(
      `config.resolver.nodeModulesPaths = ${JSON.stringify(modules)}.map(path.normalize);`,
    );
    expect(config).toContain('config.resolver.unstable_enableSymlinks = true;');
    expect(config).toContain('config.resolver.unstable_enablePackageExports = true;');
    const watchFolders = [await realpath(repo), playgroundModules];
    expect(config).toContain(
      `config.watchFolders = [...new Set([\n  ...(config.watchFolders ?? []),\n  ...${JSON.stringify(watchFolders)},\n])];\n\nmodule.exports = config;`,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

/** Bundle the dev scene route once, as `ape prototype export` does. */
async function buildAdmin(admin: string, out: string, appUrl: string, reusePage: boolean) {
  const require = createRequire(join(admin, 'package.json'));
  const vite = await import(pathToFileURL(require.resolve('vite')).href);
  await vite.build({
    root: admin,
    logLevel: 'error',
    define: {
      'import.meta.env.DEV': 'true',
      'import.meta.env.VITE_APP_URL': JSON.stringify(appUrl),
    },
    plugins: reusePage
      ? [
          {
            name: 'font-scenes',
            transformIndexHtml: {
              order: 'pre',
              handler: (html: string) => html.replace('/src/main.tsx', '/src/test/font-scenes.tsx'),
            },
          },
        ]
      : [],
    build: { outDir: out, emptyOutDir: true },
  });
}

interface AppWeb {
  url: string;
  describeFailure?: (bundleUrl?: string) => Promise<string>;
}

function describeResponse(response: Response, summary: string) {
  const type = response.headers()['content-type']?.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!type.startsWith('text/') && !/^application\/(?:json|[^/]+\+json)$/.test(type))
    return summary;
  const body = response.text().then(
    (text) => `Response body: ${text.slice(0, 2_000)}`,
    (error) => `Response body unavailable: ${error}`,
  );
  return Promise.race([body, setTimeout(5_000, 'Response body timed out', { ref: false })]).then(
    (text) => `${summary}\n${text}`,
  );
}

async function withSceneDiagnostics(
  page: Page,
  url: string,
  app: AppWeb,
  draw: (checkCrash: () => void) => Promise<void>,
) {
  const messages: string[] = [];
  const errors: string[] = [];
  const requests: (string | Promise<string>)[] = [];
  const statuses: number[] = [];
  let crashed = false;
  let bundleUrl: string | undefined;
  const onConsole = (message: ConsoleMessage) =>
    messages.push(`${message.type()}: ${message.text()}`);
  const onError = (error: Error) => errors.push(error.stack ?? error.message);
  const onCrash = () => {
    crashed = true;
  };
  const onFailed = (request: Request) =>
    requests.push(
      `${request.existingResponse()?.status() ?? 'no response'} ${request.url()} (${request.failure()?.errorText})`,
    );
  const onResponse = (response: Response) => {
    const status = response.status();
    const requestUrl = response.url();
    if (requestUrl === url) statuses.push(status);
    if (status >= 200 && status < 300) return;
    const summary = `${status} ${requestUrl}`;
    requests.push(app.describeFailure ? describeResponse(response, summary) : summary);
    if (app.describeFailure && status >= 400 && response.request().method() === 'GET') {
      const bundle = new URL(requestUrl);
      if (bundle.origin === app.url && bundle.pathname.endsWith('.bundle'))
        bundleUrl ??= requestUrl;
    }
  };
  page.on('console', onConsole);
  page.on('pageerror', onError);
  page.on('crash', onCrash);
  page.on('requestfailed', onFailed);
  page.on('response', onResponse);
  try {
    await draw(() => {
      if (crashed) throw new Error('Page crashed');
    });
  } catch (error) {
    const [body, failedRequests, server] = await Promise.all([
      page
        .locator('body')
        .innerText({ timeout: 1_000 })
        .then(
          (text) => JSON.stringify(text.slice(0, 300)),
          () => '(unavailable)',
        ),
      Promise.all(requests),
      app.describeFailure?.(bundleUrl),
    ]);
    throw new Error(
      [
        String(error),
        `Scene URL: ${url}`,
        `Scene response status: ${statuses.join(', ') || '(no response)'}`,
        `Page URL: ${page.url()}`,
        `Console:\n${messages.join('\n') || '(none)'}`,
        `Page errors:\n${errors.join('\n') || '(none)'}`,
        `Failed or non-2xx requests:\n${failedRequests.join('\n') || '(none)'}`,
        `Body text: ${body}`,
        ...(server ? [server] : []),
      ].join('\n'),
      { cause: error },
    );
  } finally {
    page.off('console', onConsole);
    page.off('pageerror', onError);
    page.off('crash', onCrash);
    page.off('requestfailed', onFailed);
    page.off('response', onResponse);
  }
}

const SCENES_PER_CONTEXT = 8;

function fontScenePages(open: () => Promise<Page>, reusePage: boolean) {
  let page: Page | undefined;
  let checked = 0;
  async function close() {
    const previous = page;
    page = undefined;
    checked = 0;
    await previous?.context().close();
  }
  return {
    close,
    async check(scene: string, draw: (page: Page) => Promise<void>) {
      if (!reusePage && checked === SCENES_PER_CONTEXT) await close();
      page ??= await open();
      try {
        await draw(page);
      } catch (error) {
        // Match the browser error at the start, before any scene diagnostics.
        if (
          reusePage ||
          !(error instanceof Error) ||
          !/^(?:[\w.$]+: )*(?:Page|Target) crashed\b/.test(error.message)
        )
          throw error;
        console.log(`Chromium crashed while checking fonts for "${scene}". Retrying once.`);
        await close();
        page = await open();
        await draw(page);
      }
      checked++;
    },
  };
}

async function checkSceneFonts(
  browser: Browser,
  product: Scenes,
  app: AppWeb,
  adminUrl: string,
  modes: readonly string[],
  reusePage: boolean,
) {
  const theme = product.theme;
  if (!theme) throw new Error('Expected the product to declare its theme');
  const urls = { app: app.url, admin: adminUrl };
  const checked: string[] = [];
  const pages = fontScenePages(async () => {
    const page = await browserDriver.openPage(browser, FRAME_SIZES.phone, 30_000);
    try {
      await page.route('**/*', (route) => {
        const origin = new URL(route.request().url()).origin;
        return origin === urls.app || origin === urls.admin ? route.continue() : route.abort();
      });
      return page;
    } catch (error) {
      await page.context().close();
      throw error;
    }
  }, reusePage);
  let locale = 'en';
  try {
    for (const scene of product.scenes.toSorted((a, b) => a.surface.localeCompare(b.surface))) {
      await pages.check(scene.key, async (page) => {
        const advise = adviceBudget();
        const read = fontChecks.watchFonts(page, scene.key, theme);
        if (!read) throw new Error('Expected the product to declare its fonts');
        for (const [index, mode] of modes.entries()) {
          // The app writes the requested locale after committing the new route. Both use English.
          locale = reusePage && scene.surface === 'app' && locale === 'en' ? 'en-US' : 'en';
          const look = { theme: theme.key, mode, locale };
          const url = sceneUrl(urls[scene.surface], scene.key, look);
          await withSceneDiagnostics(page, url, app, async (checkCrash) => {
            if (index === 0) await page.setViewportSize(FRAME_SIZES[scene.frame]);
            if (reusePage && page.url().startsWith(`${urls[scene.surface]}/`)) {
              const drawn = await page.evaluate((next) => {
                history.pushState(null, '', next);
                dispatchEvent(new PopStateEvent('popstate'));
                return document.getElementById('root')?.dataset.scene;
              }, url);
              if (scene.surface === 'admin') expect(drawn).toBe(scene.key);
              await waitForScene(page, look.locale, { animationWait: 0 });
            } else await browserDriver.openScene(page, url, look.locale);
            if (!reusePage && scene.key === 'sign-in') {
              // Expo's root may render before the development scene or a redirect settles.
              const { email } = scene.props as { email: string };
              await page
                .locator(`input[value=${JSON.stringify(email)}]`)
                .waitFor({ timeout: 10_000 });
              await waitForScene(page, look.locale);
            }
            expect(page.url()).toBe(url);
            const advice = await advise(read);
            // The advice deadline can hide a failed read from a crashed page.
            checkCrash();
            expect(advice, url).toEqual([]);
          });
        }
      });
      checked.push(scene.key);
    }
  } finally {
    await pages.close();
  }
  return checked;
}

function fakeFontPage(failure?: string) {
  const events = new EventEmitter();
  const close = vi.fn(async () => {});
  let currentUrl = 'about:blank';
  const goto = vi.fn(async (url: string) => {
    if (failure) throw new Error(failure);
    currentUrl = url;
  });
  const page = Object.assign(events, {
    goto,
    context: () => ({ close }),
    route: vi.fn(),
    setViewportSize: vi.fn(),
    url: () => currentUrl,
    locator: () => ({ innerText: async () => 'Page crashed' }),
  }) as unknown as Page;
  return { page, close, goto, crash: () => events.emit('crash') };
}

it.each([
  { first: 'Page crashed', second: undefined, attempts: 2 },
  { first: 'page.$$: Target crashed', second: 'page.goto: Page crashed', attempts: 2 },
  { first: 'Navigation failed', second: undefined, attempts: 1 },
])('checks a scene in $attempts page(s) after "$first"', async ({ first, second, attempts }) => {
  const origin = 'http://127.0.0.1:4400';
  const url = `${origin}/_scene?key=fonts`;
  const original = fakeFontPage(first);
  const replacement = fakeFontPage(second);
  const open = vi
    .fn()
    .mockResolvedValueOnce(original.page)
    .mockImplementationOnce(async () => {
      expect(original.close).toHaveBeenCalledOnce();
      return replacement.page;
    });
  const pages = fontScenePages(open, false);
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    const checked = pages.check('fonts', (page) =>
      withSceneDiagnostics(page, url, { url: origin }, async () => {
        await page.goto(url);
      }),
    );
    const failure = attempts === 1 ? first : second;
    if (failure) await expect(checked).rejects.toThrow(`Error: ${failure}\nScene URL: ${url}`);
    else await checked;
    expect(open).toHaveBeenCalledTimes(attempts);
    expect(original.goto).toHaveBeenCalledWith(url);
    if (attempts === 2) {
      expect(replacement.goto).toHaveBeenCalledWith(url);
      expect(log).toHaveBeenCalledExactlyOnceWith(
        'Chromium crashed while checking fonts for "fonts". Retrying once.',
      );
    } else expect(log).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
    await pages.close();
  }
  expect(original.close).toHaveBeenCalledOnce();
  expect(replacement.close).toHaveBeenCalledTimes(attempts - 1);
});

it('retries a scene when its page crashes before the font advice deadline', async () => {
  const original = fakeFontPage();
  const replacement = fakeFontPage();
  const open = vi.spyOn(browserDriver, 'openPage').mockResolvedValueOnce(original.page);
  open.mockResolvedValueOnce(replacement.page);
  const show = vi.spyOn(browserDriver, 'openScene').mockImplementation(async (page, url) => {
    await page.goto(url);
    return false;
  });
  const watch = vi
    .spyOn(fontChecks, 'watchFonts')
    .mockImplementation((page) => async (timeLeft) => {
      if (page !== original.page) return [];
      globalThis.setTimeout(() => original.crash(), timeLeft() - 1);
      return new Promise<string[]>(() => {});
    });
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  try {
    const app = { url: 'http://127.0.0.1:4400' };
    const product = { ...smallScenes(), theme: themes.neutral };
    const modes = ['light', 'dark', 'contrast'];
    const checked = checkSceneFonts({} as Browser, product, app, app.url, modes, false);
    await Promise.all([expect(checked).resolves.toEqual(['fu1-0']), vi.runAllTimersAsync()]);
    expect(open).toHaveBeenCalledTimes(2);
    expect(original.goto).toHaveBeenCalledOnce();
    expect(
      replacement.goto.mock.calls.map(([url]) => new URL(url).searchParams.get('mode')),
    ).toEqual(modes);
  } finally {
    vi.useRealTimers();
    open.mockRestore();
    show.mockRestore();
    watch.mockRestore();
    log.mockRestore();
  }
});

it('recycles a context before opening the ninth scene', async () => {
  const original = fakeFontPage();
  const replacement = fakeFontPage();
  let closed = false;
  original.close.mockImplementationOnce(async () => {
    await Promise.resolve();
    closed = true;
  });
  const open = vi
    .fn()
    .mockResolvedValueOnce(original.page)
    .mockImplementationOnce(async () => {
      expect(closed).toBe(true);
      return replacement.page;
    });
  const pages = fontScenePages(open, false);
  const draw = vi.fn(async (_page: Page) => {});
  try {
    for (let scene = 1; scene <= 8; scene++) await pages.check(String(scene), draw);
    expect(open).toHaveBeenCalledOnce();
    expect(original.close).not.toHaveBeenCalled();
    expect(draw).toHaveBeenCalledTimes(8);
    await pages.check('9', draw);
    expect(open).toHaveBeenCalledTimes(2);
    expect(draw).toHaveBeenLastCalledWith(replacement.page);
  } finally {
    await pages.close();
  }
});

describe.skipIf(!chromiumInstalled)('bundled fonts on actual prototype scenes', () => {
  oneHeavyBrowserSuite();
  let dir: string;
  let browser: Browser;
  beforeAll(async () => {
    vi.stubEnv('LC_ALL', 'en');
    dir = await realpath(await mkdtemp(join(tmpdir(), 'ape-fonts-')));
    browser = await launchBrowser();
  });
  afterAll(async () => {
    await browser?.close();
    if (dir) await rm(dir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  }, 60_000);

  async function checkProduct(
    root: string,
    adminDir: string,
    app: AppWeb,
    modes: string[],
    reusePage = false,
  ) {
    const out = join(dir, 'admin-web');
    await buildAdmin(adminDir, out, app.url, reusePage);
    const admin = await serveWeb(out);
    try {
      const product = await loadScenes(root);
      const checked = await checkSceneFonts(browser, product, app, admin.url, modes, reusePage);
      expect(checked.sort()).toEqual(product.scenes.map(({ key }) => key).sort());
    } finally {
      admin.close();
    }
  }

  // A hosted four-core runner took 236 s of the 300 this test had, then over 300 the next day.
  it('the scaffold draws its scene fonts and exports all three notices next to the fonts', async () => {
    const root = join(dir, 'scaffold');
    const out = join(dir, 'template-web');
    // A retry starts clean: a first try's scaffold, links and export would stay in the way.
    for (const folder of [root, out]) await rm(folder, { recursive: true, force: true });
    await scaffold(root);
    const appDir = join(root, 'apps', 'app');
    // Metro caches Expo Router's generated route context, including the generated product's path.
    const app = await startWeb(appDir, dir);
    try {
      expect(new URL(app.url).hostname).toBe('127.0.0.1');
      await checkProduct(root, join(root, 'apps', 'admin'), app, ['light', 'dark', 'contrast']);
    } finally {
      await app.close();
    }
    await exportWeb(appDir, out, dir);
    const fonts = join('assets', 'assets', 'fonts');
    const exported = readdirSync(join(out, fonts));
    for (const name of ['PublicSans', 'Nunito', 'IBMPlexMono']) {
      expect(exported).toContainEqual(expect.stringMatching(new RegExp(`^${name}\\..+\\.ttf$`)));
      const notice = `${name}-LICENSE.txt`;
      expect(readFileSync(join(out, fonts, notice))).toEqual(
        readFileSync(join(repo, 'packages/cli/templates/product/apps/app/public', fonts, notice)),
      );
    }
  }, 600_000);

  it('the playground draws its scene fonts on the app and admin', async () => {
    const out = join(dir, 'playground-web');
    await exportWeb(join(playground, 'app'), out);
    const app = await serveWeb(out);
    try {
      await checkProduct(playground, join(playground, 'admin'), app, ['light'], true);
    } finally {
      app.close();
    }
  }, 180_000);
});
