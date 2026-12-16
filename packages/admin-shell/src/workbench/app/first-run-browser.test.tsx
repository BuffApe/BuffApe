// @vitest-environment node
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser } from '../../../../cli/src/commands/prototype/browser.ts';
import { pageHtml } from '../../../../cli/src/commands/ui/page.ts';
import { loopFacts } from './test/loop-fixture.tsx';

type Browser = Awaited<ReturnType<typeof launchBrowser>>;
type Page = Awaited<ReturnType<Browser['newPage']>>;
let browser: Browser;
let script: string;
const origin = 'http://127.0.0.1:8810';
const longPath = `sample/${'long-product-folder/'.repeat(18)}${'a'.repeat(180)}.tsx`;
const source = { change: 'C-001', checkout: longPath, commit: 'a'.repeat(40), dirty: false };

beforeAll(async () => {
  const { build } = createRequire(new URL('../../../../cli/package.json', import.meta.url))(
    'esbuild',
  );
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL('./test/first-run-fixture.tsx', import.meta.url))],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
  });
  script = bundle.outputFiles[0]?.text ?? '';
  browser = await launchBrowser();
}, 60_000);
afterAll(async () => browser?.close());

async function shot(page: Page, name: string) {
  const folder = process.env.STUDIO_FIRST_RUN_SHOTS_DIR;
  if (!folder) return;
  await mkdir(folder, { recursive: true });
  await page.screenshot({ path: join(folder, `${name}.png`) });
}

interface MountOptions {
  fresh?: boolean;
  reply?: unknown;
  pending?: boolean;
  route?: string;
}
async function mount(width: number, locale: string, options: MountOptions = {}) {
  const page = await browser.newPage({ viewport: { width, height: 1100 }, locale });
  page.setDefaultTimeout(3000);
  page.on('pageerror', (error) => {
    process.stderr.write(`Browser: ${error.message}\n`);
  });
  const state = loopFacts();
  state.product.branch = 'main';
  state.work = { worktrees: [], clashes: [], merging: null };
  state.versions = [];
  state.runs['version:C-001'] = { state: 'failed', output: `Unable to read ${longPath}` };
  if (options.fresh) {
    state.chats = [];
    state.plan = {
      brief: { kind: 'b2b', sections: {} },
      changes: [],
      milestones: [],
      journeys: [],
      brand: null,
    };
    state.runs = {};
  }
  let reply: unknown = options.reply ?? {
    status: 'failed',
    source,
    output: `${longPath}: contrast failed\n${'wide-report-column '.repeat(40)}${longPath}`,
  };
  let release = () => {};
  const waiting = options.pending
    ? new Promise<void>((resolve) => {
        release = resolve;
      })
    : undefined;
  await page.route(`${origin}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/')
      return route.fulfill({ contentType: 'text/html', body: pageHtml('Loop product') });
    if (path === '/page.js') return route.fulfill({ contentType: 'text/javascript', body: script });
    if (path === '/api/prototype/snapshot') {
      await waiting;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(reply),
      });
    }
    const body =
      path === '/api/studio'
        ? state
        : path === '/api/prototype/scenes'
          ? { ok: true, scenes: [] }
          : {};
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto(`${origin}/?token=test#/${options.route ?? 'prototype'}`);
  await page
    .getByRole('button', {
      name: locale === 'es' ? 'Ajustes' : 'Settings',
      exact: true,
    })
    .waitFor();
  if ((options.route ?? 'prototype') === 'prototype') {
    // The saved source and check panels sit in the step's closed Details fold.
    const fold = page.getByRole('button', {
      name: locale === 'es' ? 'Detalles' : 'Details',
      exact: true,
      expanded: false,
    });
    await fold.first().waitFor();
    for (const button of await fold.all()) await button.click();
  }
  return {
    page,
    state,
    finish: (next: unknown) => {
      reply = next;
      release();
    },
  };
}

it.each(['en', 'es'])(
  '%s: prototype paths and report rows fit at 1400 and 390',
  async (locale) => {
    for (const width of [1400, 390]) {
      const { page } = await mount(width, locale);
      try {
        await page.getByText(longPath, { exact: true }).first().waitFor();
        const widths = await page.locator('main').evaluateAll((nodes) =>
          nodes.map((node) => ({
            scroll: node.scrollWidth,
            client: node.clientWidth,
          })),
        );
        process.stdout.write(
          `${locale}/${width}: main ${widths.map((size) => `${size.scroll}/${size.client}`).join(', ')} (scroll/client)\n`,
        );
        for (const size of widths) expect(size.scroll).toBeLessThanOrEqual(size.client);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        const report = page.getByRole('table', { name: 'Snapshot report' });
        await report.waitFor();
        await page.waitForFunction(
          () => document.querySelector('[role="table"]')?.getAttribute('tabindex') === '0',
        );
        expect(await report.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
        await report.evaluate((node) => {
          node.scrollLeft = 100;
        });
        expect(await report.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
        await shot(page, `prototype-${locale}-${width}`);
        await report.scrollIntoViewIfNeeded();
        if (width === 390) {
          const scenes = page.locator('[data-section="scenes"] details');
          if ((await scenes.getAttribute('open')) === null) await scenes.locator('summary').click();
          const consoleTitle = page.getByRole('heading', {
            name: locale === 'es' ? 'La consola' : 'The console',
            exact: true,
          });
          await consoleTitle.waitFor();
          const bounds = await consoleTitle.locator('xpath=ancestor::section[1]').boundingBox();
          expect(bounds?.width).toBeGreaterThanOrEqual(300);
        }
        await shot(page, `prototype-report-${locale}-${width}`);
      } finally {
        await page.close();
      }
    }
  },
  60_000,
);

it.each(['en', 'es'])(
  '%s: fresh source says it is empty at both widths',
  async (locale) => {
    for (const width of [1400, 390]) {
      const { page } = await mount(width, locale, {
        fresh: true,
        reply: { status: 'empty', change: '' },
      });
      try {
        const empty =
          locale === 'es' ? 'Añade primero un cambio en Plan.' : 'Add a change in Plan first.';
        await page.getByText(empty, { exact: true }).waitFor();
        expect(
          await page
            .getByRole('button', {
              name: locale === 'es' ? 'Tomar instantánea' : 'Take snapshot',
              exact: true,
            })
            .isDisabled(),
        ).toBe(true);
        expect(await page.getByText('·', { exact: true }).count()).toBe(0);
        expect(await page.getByRole('alert').count()).toBe(0);
        await shot(page, `source-empty-${locale}-${width}`);
      } finally {
        await page.close();
      }
    }
  },
  60_000,
);

it.each(['en', 'es'])(
  '%s: Build says when there are no changes at both widths',
  async (locale) => {
    for (const width of [1400, 390]) {
      const { page } = await mount(width, locale, { fresh: true, route: 'build' });
      try {
        await page
          .getByText(locale === 'es' ? 'Aún no hay cambios.' : 'No changes yet.', { exact: true })
          .waitFor();
        await shot(page, `changes-empty-${locale}-${width}`);
      } finally {
        await page.close();
      }
    }
  },
  60_000,
);

// The server's one read refusal (ui.snapshot.readFailed) arrives already translated; any
// other reason is unknown and shows the generic sentence, never its own text.
const known = {
  en: [
    'Git could not read the saved source.',
    'Git could not read the saved source. Reload the page.',
  ],
  es: [
    'Git no pudo leer el código guardado.',
    'Git no pudo leer el código guardado. Recarga la página.',
  ],
} as const;
const generic = {
  en: 'The saved source could not be read. Reload the page.',
  es: 'No se pudo leer el código guardado. Recarga la página.',
} as const;

it.each(['en', 'es'] as const)(
  '%s: an unavailable read ends loading and shows the fixed sentence, never the empty state',
  async (locale) => {
    const [reason, sentence] = known[locale];
    for (const width of [1400, 390]) {
      const f = await mount(width, locale, { pending: true });
      const { page } = f;
      const reply = { status: 'unavailable', change: source.change, reason };
      try {
        const loading = page
          .locator('#studio-page')
          .getByRole('status')
          .filter({ hasText: locale === 'es' ? /^Cargando…$/ : /^Loading…$/ });
        await loading.waitFor();
        expect(await page.getByRole('alert').count()).toBe(0);
        f.finish(reply);
        await loading.waitFor({ state: 'hidden' });
        const error = page.getByRole('alert');
        await error.waitFor();
        expect(await error.textContent()).toBe(sentence);
        expect(
          await page.getByText(/Nothing recorded yet|Aún no hay nada registrado/).count(),
        ).toBe(0);
        await shot(page, `source-error-${locale}-${width}`);
      } finally {
        f.finish(reply);
        await page.close();
      }
    }
  },
  60_000,
);

it.each(['en', 'es'] as const)(
  '%s: an unknown unavailable reason shows the generic sentence, never its own text',
  async (locale) => {
    const reason = 'Error: private key=secret at C:\\private\\source.ts';
    const f = await mount(1400, locale, { pending: true });
    const { page } = f;
    const reply = { status: 'unavailable', change: source.change, reason };
    try {
      await page.locator('#studio-page').getByRole('status').first().waitFor();
      f.finish(reply);
      const error = page.getByRole('alert');
      await error.waitFor();
      expect(await error.textContent()).toBe(generic[locale]);
      expect(await page.locator('body').textContent()).not.toContain('key=secret');
    } finally {
      f.finish(reply);
      await page.close();
    }
  },
  60_000,
);

it.each(['en', 'es'])(
  '%s: the current step and its number follow the route',
  async (locale) => {
    for (const width of [1400, 390]) {
      const { page } = await mount(width, locale, { fresh: true, route: 'brief' });
      try {
        const idea = page.getByRole('textbox', { name: locale === 'es' ? 'Tu idea' : 'Your idea' });
        await idea.waitFor();
        expect(await idea.inputValue()).toBe('');
        for (const [route, label, number] of [
          ['plan', 'Plan', '2'],
          ['structure', locale === 'es' ? 'Estructura' : 'Structure', '5'],
          ['prototype', locale === 'es' ? 'Prototipo' : 'Prototype', '6'],
        ]) {
          await page.evaluate((route) => {
            location.hash = `/${route}`;
          }, route);
          if (width === 390)
            await page
              .getByRole('tab', { name: locale === 'es' ? 'El ciclo' : 'The loop', exact: true })
              .click();
          const current = page.locator('nav [aria-current="step"]');
          await current.waitFor();
          expect(await current.count()).toBe(1);
          expect(await current.getAttribute('aria-label')).toBe(label);
          const pip = current.locator(':scope > span[aria-hidden="true"]');
          expect(await pip.textContent()).toBe(number);
          expect(await pip.evaluate((node) => (node as HTMLElement).style.background)).toBe(
            'var(--brand-solid)',
          );
        }
        await shot(page, `step-current-${locale}-${width}`);
      } finally {
        await page.close();
      }
    }
  },
  60_000,
);

it.each(['en', 'es'])(
  '%s: a pending step read uses the existing loading state',
  async (locale) => {
    for (const width of [1400, 390]) {
      const f = await mount(width, locale, { fresh: true, pending: true, route: 'brief' });
      try {
        await f.page.evaluate(() => {
          location.hash = '/prototype';
        });
        // The saved source's loading line sits in the step's closed Details fold.
        const fold = f.page.getByRole('button', {
          name: locale === 'es' ? 'Detalles' : 'Details',
          exact: true,
          expanded: false,
        });
        await fold.first().waitFor();
        for (const button of await fold.all()) await button.click();
        const loading = f.page
          .locator('#studio-page')
          .getByRole('status')
          .filter({ hasText: locale === 'es' ? /^Cargando…$/ : /^Loading…$/ });
        await loading.waitFor();
        expect(await f.page.getByRole('alert').count()).toBe(0);
        await shot(f.page, `step-loading-${locale}-${width}`);
        f.finish({ status: 'empty', change: '' });
        await loading.waitFor({ state: 'hidden' });
        await f.page
          .getByText(
            locale === 'es' ? 'Añade primero un cambio en Plan.' : 'Add a change in Plan first.',
            { exact: true },
          )
          .waitFor();
      } finally {
        f.finish({ status: 'empty', change: '' });
        await f.page.close();
      }
    }
  },
  60_000,
);
