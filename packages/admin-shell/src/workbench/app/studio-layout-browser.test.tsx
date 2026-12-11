// @vitest-environment node
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Chat } from '@buffcore/contracts/workbench';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser } from '../../../../cli/src/commands/prototype/browser.ts';
import { pageHtml } from '../../../../cli/src/commands/ui/page.ts';
import { at, loopFacts } from './test/loop-fixture.tsx';

type Browser = Awaited<ReturnType<typeof launchBrowser>>;
type Page = Awaited<ReturnType<Browser['newPage']>>;
let browser: Browser;
let script: string;
let esbuild: { stop: () => void };
const origin = 'http://127.0.0.1:8810';
const long = `sample/${'long-folder/'.repeat(15)}${'a'.repeat(200)}.tsx`;
const tables = `| Field | Value |\n| --- | --- |\n| Path | ${long} |\n\n| ${Array.from({ length: 8 }, (_, n) => `Column ${n + 1}`).join(' | ')} |\n| ${Array(8).fill('---').join(' | ')} |\n| ${Array(8).fill(long).join(' | ')} |`;

beforeAll(async () => {
  const bundler = createRequire(new URL('../../../../cli/package.json', import.meta.url))(
    'esbuild',
  );
  esbuild = bundler;
  const bundle = await bundler.build({
    entryPoints: [fileURLToPath(new URL('./test/studio-layout-fixture.tsx', import.meta.url))],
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
afterAll(async () => {
  await browser?.close();
  esbuild?.stop();
});

async function shot(page: Page, name: string) {
  const folder = process.env.STUDIO_LAYOUT_SHOTS_DIR;
  if (!folder) return;
  await mkdir(folder, { recursive: true });
  await page.screenshot({ path: join(folder, `${name}.png`) });
}

async function mount(
  width: number,
  locale: string,
  running = false,
  routeName = 'brief',
  more = 0,
) {
  const page = await browser.newPage({ viewport: { width, height: 1100 }, locale });
  page.setDefaultTimeout(4000);
  const state = loopFacts();
  state.product.branch = 'main';
  state.committedLevel = state.effectiveLevel = 'guide';
  state.work = { worktrees: [], clashes: [], merging: null };
  state.versions = [];
  state.runs = {};
  if (state.plan?.brief)
    state.plan.brief.sections['Open questions'] =
      `${long}\n${Array.from({ length: 20 }, (_, n) => `Question ${n + 1}?`).join('\n')}`;
  if (routeName === 'brand' && state.plan) {
    state.plan.theme = 'neutral';
    state.plan.themeVoice =
      locale === 'es'
        ? '- Palabras sencillas.\n- Frases cortas.\n- Un tono cálido.'
        : '- Plain words.\n- Short sentences.\n- A warm tone.';
  }
  const chat: Chat = {
    id: 'layout',
    title: 'brief',
    page: 'brief',
    work: 'planning',
    agent: 'claude',
    state: running ? 'running' : 'idle',
    messages: [
      { from: 'you', text: long, at },
      { from: 'system', text: '', tool: { verb: 'ran', targets: [long], refused: true }, at },
      { from: 'agent', text: `${long}\n\n\`\`\`sh\n${long}\n\`\`\`\n\n${tables}`, at },
      ...Array.from({ length: more }, (_, n) => ({
        from: 'you' as const,
        text: `Message ${n + 1}`,
        at,
      })),
      ...(!running
        ? [{ from: 'system' as const, text: '', end: { seconds: 4, refused: 1 }, at }]
        : []),
    ],
  };
  state.chats = [chat];
  await page.route(`${origin}/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/')
      return route.fulfill({ contentType: 'text/html', body: pageHtml('Studio fixture') });
    if (path === '/page.js') return route.fulfill({ contentType: 'text/javascript', body: script });
    const body = path === '/api/studio' ? state : path === '/api/chats/layout' ? chat : {};
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto(`${origin}/?token=test#/${routeName}`);
  await page.getByRole('button', { name: /^(Settings|Ajustes)$/ }).waitFor();
  await expect
    .poll(() => page.locator('[data-layout]').getAttribute('data-layout'))
    .toBe(width === 390 ? 'narrow' : 'wide');
  return page;
}

async function fits(page: Page, selector: string) {
  const sizes = await page.locator(selector).evaluateAll((nodes) =>
    nodes.map((node) => ({
      tag: node.tagName,
      scroll: node.scrollWidth,
      client: node.clientWidth,
    })),
  );
  expect(sizes.length).toBeGreaterThan(0);
  for (const size of sizes)
    expect(size.scroll, JSON.stringify(size)).toBeLessThanOrEqual(size.client);
}

it.each(['en', 'es'])(
  '%s: chat, code and composer fit at 1400 and 390; Send and Stop remain visible',
  async (locale) => {
    for (const width of [1400, 390]) {
      for (const running of [false, true]) {
        const page = await mount(width, locale, running);
        try {
          // On a phone the agent is its own tab; wide, it sits beside the page.
          if (width === 390)
            await page
              .getByRole('tab', { name: locale === 'es' ? 'Agente' : 'Agent', exact: true })
              .click();
          const panel = page.getByRole('complementary', {
            name: locale === 'es' ? 'Tu agente' : 'Your agent',
          });
          await panel.getByText(long, { exact: true }).first().waitFor();
          await fits(page, 'aside, aside > ol, aside > div, aside textarea, aside pre');
          await panel.locator('textarea').fill(long);
          await fits(page, 'aside, aside > div, aside textarea');
          const send = panel.getByRole('button', {
            name: locale === 'es' ? 'Enviar' : 'Send',
            exact: true,
          });
          const buttons = running
            ? [
                send,
                panel.getByRole('button', {
                  name: locale === 'es' ? 'Detener este turno' : 'Stop this turn',
                }),
              ]
            : [send];
          const panelBounds = await panel.boundingBox();
          expect(panelBounds).toBeTruthy();
          for (const button of buttons) {
            const bounds = await button.boundingBox();
            expect(bounds).toBeTruthy();
            expect(await button.isVisible()).toBe(true);
            expect(bounds?.x).toBeGreaterThanOrEqual(panelBounds?.x ?? 0);
            expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThanOrEqual(
              (panelBounds?.x ?? 0) + (panelBounds?.width ?? 0),
            );
            expect(bounds?.y).toBeGreaterThanOrEqual(Math.max(0, panelBounds?.y ?? 0));
            expect((bounds?.y ?? 0) + (bounds?.height ?? 0)).toBeLessThanOrEqual(
              Math.min(
                page.viewportSize()?.height ?? 0,
                (panelBounds?.y ?? 0) + (panelBounds?.height ?? 0),
              ),
            );
          }
          expect(await panel.locator('table').count()).toBe(2);
          const tableRegions = await panel.locator('table').evaluateAll((nodes) =>
            nodes.map((node) => {
              const region = node.parentElement;
              return (
                region && {
                  scroll: region.scrollWidth,
                  client: region.clientWidth,
                  width: region.getBoundingClientRect().width,
                }
              );
            }),
          );
          for (const region of tableRegions)
            expect(region?.width).toBeLessThanOrEqual(panelBounds?.width ?? 0);
          expect(tableRegions.some((region) => region && region.scroll > region.client)).toBe(true);
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
          if (!running) {
            await panel
              .getByText(
                locale === 'es'
                  ? 'El estudio no ejecutó un comando en este paso; el agente siguió adelante.'
                  : 'The studio did not run one command in this step; the agent carried on.',
                { exact: true },
              )
              .scrollIntoViewIfNeeded();
            await shot(page, `chat-neutral-${locale}-${width}`);
          }
        } finally {
          await page.close();
        }
      }
    }
  },
  60_000,
);

it('a long chat scrolls inside the agent panel; the page still fits the window', async () => {
  const page = await mount(1400, 'en', false, 'brief', 40);
  try {
    await page.getByText(/Message 40$/).waitFor();
    // Each message's hidden "You:" label is positioned inside the list, not past the window.
    const sizes = await page.evaluate(() => ({
      page: document.documentElement.scrollHeight,
      window: innerHeight,
    }));
    expect(sizes.page, JSON.stringify(sizes)).toBeLessThanOrEqual(sizes.window);
  } finally {
    await page.close();
  }
}, 60_000);

it.each(['en', 'es'])(
  '%s: collapsed header and Brand’s empty preview and voice at both widths',
  async (locale) => {
    for (const width of [1400, 390]) {
      const page = await mount(width, locale, false, 'brand');
      try {
        // The header is one quiet row: no disclosures, the settings gear and the level chip fit.
        const header = page.locator('header').first();
        expect(await header.locator('fieldset').count()).toBe(0);
        expect(await header.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
        const gear = header.getByRole('button', { name: locale === 'es' ? 'Ajustes' : 'Settings' });
        const box = await gear.boundingBox();
        // The studio's design draws the top bar's icon buttons at 40 px (a product keeps 44).
        expect(box?.width).toBeGreaterThanOrEqual(40);
        expect(box?.height).toBeGreaterThanOrEqual(40);
        const level = header.getByRole('button', {
          name: new RegExp(`^${locale === 'es' ? 'Nivel de desarrollo' : 'Development level'}: `),
        });
        expect(await level.count()).toBe(1);
        const empty = page.getByText(
          locale === 'es'
            ? 'Las pantallas aparecen aquí cuando tu aplicación responde; iníciala desde Servidor de desarrollo.'
            : 'Screens appear here when your app is responding; start it from Dev server.',
          { exact: true },
        );
        await empty.waitFor();
        await shot(page, `header-brand-empty-${locale}-${width}`);
        const voice = page
          .locator('#studio-page')
          .getByRole('list', { name: locale === 'es' ? 'Voz' : 'Voice' });
        await voice.scrollIntoViewIfNeeded();
        expect(await voice.getByRole('listitem').allTextContents()).toEqual(
          locale === 'es'
            ? ['Palabras sencillas.', 'Frases cortas.', 'Un tono cálido.']
            : ['Plain words.', 'Short sentences.', 'A warm tone.'],
        );
        const positions = await voice
          .getByRole('listitem')
          .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().y));
        expect(positions).toHaveLength(3);
        expect(positions[1]).toBeGreaterThan(positions[0] ?? 0);
        expect(positions[2]).toBeGreaterThan(positions[1] ?? 0);
        await shot(page, `brand-voice-${locale}-${width}`);
      } finally {
        await page.close();
      }
    }
  },
  60_000,
);

it.each(['en', 'es'])(
  '%s: narrow tabs select and show only their pane without changing the layout',
  async (locale) => {
    const page = await mount(390, locale);
    try {
      const pane = page.getByRole('tabpanel');
      await page.getByRole('tab', { name: 'Tall content' }).click();
      await pane.evaluate((node) => {
        node.scrollTop = 400;
      });
      expect(await pane.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
      for (const [name, visible, hidden] of [
        [locale === 'es' ? 'El ciclo' : 'The loop', 'nav', '#studio-page, aside'],
        [locale === 'es' ? 'Agente' : 'Agent', 'aside', '#studio-page, nav'],
        [locale === 'es' ? 'Página' : 'Page', '#studio-page', 'nav, aside'],
      ] as const) {
        const tab = page.getByRole('tab', { name, exact: true });
        await tab.click();
        expect(await tab.getAttribute('aria-selected')).toBe('true');
        expect(await page.locator('[data-layout]').getAttribute('data-layout')).toBe('narrow');
        expect(await page.getByRole('tabpanel').locator(visible).isVisible()).toBe(true);
        expect(await page.getByRole('tabpanel').locator(`:scope > :is(${hidden})`).count()).toBe(0);
        expect(
          await page
            .getByRole('tablist', { name: locale === 'es' ? 'Zonas' : 'Regions' })
            .getByRole('tab', { selected: true })
            .count(),
        ).toBe(1);
        expect(
          await tab.evaluate((node) => {
            const box = node.getBoundingClientRect();
            return box.y >= 0 && box.bottom <= innerHeight;
          }),
        ).toBe(true);
      }
    } finally {
      await page.close();
    }
  },
  60_000,
);
