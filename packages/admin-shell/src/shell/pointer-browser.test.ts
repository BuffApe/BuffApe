// Real pointer sequences: an SVG stroke must not swallow a button's click when press state redraws it.
import { execFileSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { launchBrowser, type openPage } from '../../../cli/src/commands/prototype/browser.ts';

// Reuse the CLI's installed bundler and Chromium; the fixture needs neither Vite nor live services.
const cliPackage = resolve('../cli/package.json');
type Browser = Awaited<ReturnType<typeof launchBrowser>>;
type Page = Awaited<ReturnType<typeof openPage>>;
type Locator = ReturnType<Page['getByRole']>;
let browser: Browser;
let server: Server;
let url: string;
let page: Page;

beforeAll(async () => {
  // Compile outside jsdom's realm: esbuild needs Node's own Uint8Array and TextEncoder together.
  // Load its JS API by package name: bin/esbuild can be either a JS shim or a native executable.
  const bundle = execFileSync(
    process.execPath,
    [
      '-e',
      `
        const { createRequire } = require('node:module');
        const { readFileSync } = require('node:fs');
        const { buildSync } = createRequire(process.argv[1])('esbuild');
        const result = buildSync({
          stdin: { contents: readFileSync(0, 'utf8'), resolveDir: process.cwd(), loader: 'tsx' },
          bundle: true,
          write: false,
          format: 'iife',
          platform: 'browser',
          jsx: 'automatic',
          define: { 'process.env.NODE_ENV': '"development"' },
          logLevel: 'silent',
        });
        process.stdout.write(result.outputFiles[0].text);
      `,
      cliPackage,
    ],
    {
      cwd: resolve('src'),
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      input: `
        import { createRoot } from 'react-dom/client';
        import { createAdmin } from './admin.tsx';
        import { Page } from './components/Page.tsx';
        import { useState } from 'react';
        import { useT } from '@buffcore/i18n/react';
        import { DataList } from './components/DataList.tsx';
        import { Tabs } from './components/Tabs.tsx';
        import { ModuleLines } from './screens/ops/ModuleLines.tsx';
        import { NotesScreen } from '../../../apps/playground/admin/src/NotesScreen.tsx';
        import playgroundEn from '../../../apps/playground/admin/src/i18n/en.ts';
        import playgroundEs from '../../../apps/playground/admin/src/i18n/es.json';
        const role = new URLSearchParams(location.search).get('role') ?? 'owner';
        const SamplePage = () => <Page><input aria-label="Draft" /></Page>;
        const TargetsPage = () => {
          const t = useT();
          const [checked, setChecked] = useState(false);
          const [tab, setTab] = useState('all');
          return <Page>
            <Tabs tabs={[[ 'all', t('fixture.all') ],[ 'open', t('fixture.open') ]]}
              value={tab} onChange={setTab} />
            <a href="#target-table">{t('fixture.status')}</a>
            <ModuleLines checkedAt="2026-11-11T12:00:00.000Z" groups={[{key:'sample', name:'Example',
              lines:[{key:'worker', name:t('fixture.status'), status:'healthy', onOpen:()=>{}}]}]} />
            <div id="target-table"><DataList label={t('fixture.table')} narrow="scroll"
              cols={[{k:t('fixture.select')},{k:t('fixture.name')},{k:t('fixture.status')}]}
              rows={[{id:'mila', cells:[{el:<input type="checkbox" aria-label={t('fixture.selectRow')}
                checked={checked} onChange={e=>setChecked(e.target.checked)}
                style={{width:'var(--space-5)',height:'var(--space-5)',margin:0}} />},
                {v:'Mila'},{v:tab}]}]} /></div>
          </Page>;
        };
        const owner = {
          user: { id: '01928c6e-0000-7000-8000-000000000001', name: 'Olivia Owner',
            email: 'owner@example.test', emailVerified: true, locale: 'en', twoFactorEnabled: true },
          operator: { roles: [role], needsTwoFactor: false }, accounts: [],
        };
        const Admin = createAdmin({
          apiUrl: 'http://api.test', environment: 'development', mode: 'dark',
          product: { name: 'playground', buffcore: '0.1.0', platforms: ['web'],
            locales: ['en', 'es'], features: [] },
          catalogs: [{en:playgroundEn,es:playgroundEs},{
            en: { 'fixture.workspace': 'Example workspace', 'fixture.notes': 'Project notes',
              'fixture.archive': 'Archive', 'fixture.owners': 'Owner tools',
              'fixture.restricted': 'Owner workspace', 'fixture.hidden': 'Hidden page',
              'fixture.targets':'Touch targets', 'fixture.table':'Target records', 'fixture.all':'All',
              'fixture.open':'Open', 'fixture.status':'Status', 'fixture.name':'Name',
              'fixture.select':'Select', 'fixture.selectRow':'Select Mila' },
            es: { 'fixture.workspace': 'Espacio de ejemplo', 'fixture.notes': 'Notas del proyecto',
              'fixture.archive': 'Archivo', 'fixture.owners': 'Herramientas del propietario',
              'fixture.restricted': 'Espacio del propietario', 'fixture.hidden': 'Página oculta',
              'fixture.targets':'Controles táctiles', 'fixture.table':'Registros de prueba', 'fixture.all':'Todos',
              'fixture.open':'Abiertos', 'fixture.status':'Estado', 'fixture.name':'Nombre',
              'fixture.select':'Seleccionar', 'fixture.selectRow':'Seleccionar a Mila' },
          }],
          sections: [
            { key:'playground',label:'playground.rail.section',items:[
              {key:'notes',path:'/playground/notes',label:'playground.rail.notes',roles:['support'],screen:NotesScreen},
            ]},
            { key: 'sample', label: 'fixture.workspace', items: [
              { key: 'notes', path: '/sample/notes', label: 'fixture.notes', roles: ['support'],
                icon: 'book-open', screen: SamplePage },
              { key: 'archive', path: '/sample/archive', label: 'fixture.archive', roles: ['support'],
                icon: 'layers', screen: SamplePage },
            ] },
            { key: 'targets', label: 'fixture.targets', items: [
              { key: 'table', path: '/sample/targets', label: 'fixture.targets', roles: ['support'],
                icon: 'layers', screen: TargetsPage },
            ] },
            { key: 'restricted', label: 'fixture.restricted', items: [
              { key: 'owners', path: '/sample/owners', label: 'fixture.owners', roles: ['owner'],
                screen: SamplePage },
              { key: 'hidden', path: '/sample/hidden', label: 'fixture.hidden', shown: () => false,
                screen: SamplePage },
            ] },
          ],
          fetch: async (url) => {
            const path = new URL(url).pathname;
            const body = path === '/v1/me' ? owner
              : ['/v1/admin/errors','/v1/admin/notes'].includes(path) ? { items: [], nextCursor: null } : null;
            return new Response(JSON.stringify(body ?? {
              code: 'not_found', messageKey: 'core.errors.notFound',
            }), { status: body ? 200 : 404 });
          },
        });
        createRoot(document.getElementById('root')).render(<Admin />);
      `,
    },
  );
  server = createServer((request, response) => {
    const script = request.url === '/fixture.js';
    response.setHeader('Content-Type', script ? 'text/javascript' : 'text/html');
    response.end(
      script
        ? bundle
        : '<!doctype html><html lang="en"><body><div id="root"></div><script src="/fixture.js"></script></body></html>',
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  browser = await launchBrowser();
});

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
});
afterEach(async () => page?.context().close());

async function openShell(
  width: number,
  locale = 'en',
  touch = false,
  savedRail?: string,
  role = 'owner',
) {
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    hasTouch: touch,
    reducedMotion: 'reduce',
  });
  await context.addInitScript(
    ({ locale, savedRail }) => {
      localStorage.setItem('ape.admin.locale', locale);
      if (savedRail) localStorage.setItem('ape.admin.rail', savedRail);
    },
    { locale, savedRail },
  );
  page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(`${url}/operations/errors?role=${role}`);
  await page
    .getByRole('button', { name: /Expand|Collapse|Expandir|Contraer/ })
    .first()
    .waitFor();
}

async function pointerClick(button: Locator, touch = false) {
  const box = await button.boundingBox();
  if (!box) throw new Error('The pointer target is hidden');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

function contentWidth() {
  return page
    .locator('main > div')
    .first()
    .evaluate((content) => {
      const style = getComputedStyle(content);
      return (
        content.getBoundingClientRect().width -
        Number.parseFloat(style.paddingInlineStart) -
        Number.parseFloat(style.paddingInlineEnd)
      );
    });
}

describe.each(['mouse', 'touch'] as const)('the phone shell with %s', (pointer) => {
  beforeEach(async () => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: pointer === 'touch',
      reducedMotion: 'reduce',
    });
    page = await context.newPage();
    await page.goto(`${url}/operations/errors`);
    await page.getByRole('button', { name: 'Expand the menu', exact: true }).waitFor();
  });

  // A shape's stroke exercises the failing target, rather than the empty space in its SVG box.
  async function clickIcon(button: Locator, last = false) {
    await button.scrollIntoViewIfNeeded();
    const icons = button.locator('svg');
    const point = await (last ? icons.last() : icons.first())
      .locator('path,line,circle,rect,polyline,polygon')
      .first()
      .evaluate((shape) => {
        const geometry = shape as SVGGeometryElement;
        const point = geometry
          .getPointAtLength(geometry.getTotalLength() / 2)
          .matrixTransform(geometry.getScreenCTM() as DOMMatrix);
        return { x: point.x, y: point.y };
      });
    if (pointer === 'touch') await page.touchscreen.tap(point.x, point.y);
    else await page.mouse.click(point.x, point.y);
  }

  it('expands and collapses the rail from the menu icon', async () => {
    const toggle = page.locator('header button').first();
    await clickIcon(toggle);
    await expect.poll(() => toggle.getAttribute('aria-expanded')).toBe('true');
    await clickIcon(page.getByRole('dialog').getByRole('button', { name: 'Collapse the menu' }));
    await expect.poll(() => toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('navigates from a rail icon', async () => {
    await clickIcon(page.getByRole('button', { name: 'Expand the menu', exact: true }));
    const accounts = page.getByRole('button', { name: 'Accounts', exact: true });
    await clickIcon(accounts);
    await expect.poll(() => new URL(page.url()).pathname).toBe('/people/accounts');
  });

  it.each([false, true])('opens and closes the operator menu (last icon: %s)', async (last) => {
    const operator = page.getByRole('button', { name: 'Olivia Owner', exact: true });
    await clickIcon(operator, last);
    await expect.poll(() => operator.getAttribute('aria-expanded')).toBe('true');
    await expect
      .poll(() => page.getByRole('region', { name: 'Your account' }).isVisible())
      .toBe(true);
    await clickIcon(operator, last);
    await expect.poll(() => operator.getAttribute('aria-expanded')).toBe('false');
  });

  it.each(['Light', 'Dark'])('changes appearance from the %s header icon', async (mode) => {
    await page.evaluate(
      (saved) => localStorage.setItem('ape.admin.mode', saved),
      mode === 'Light' ? 'dark' : 'light',
    );
    await page.reload();
    const button = page.getByRole('button', { name: mode, exact: true });
    await button.waitFor();
    expect(await button.getAttribute('aria-pressed')).toBe('false');
    await clickIcon(button);
    await expect.poll(() => button.getAttribute('aria-pressed')).toBe('true');
    expect(await page.locator('html').getAttribute('data-mode')).toBe(mode.toLowerCase());
  });
});

describe.each([false, true])('the phone rail drawer (touch: %s)', (touch) => {
  beforeEach(async () => openShell(390, 'en', touch));

  async function expand() {
    await pointerClick(page.getByRole('button', { name: 'Expand the menu', exact: true }), touch);
  }

  it('keeps the page full width when expanded, and its navigation works', async () => {
    await expand();
    await expect.poll(contentWidth).toBeGreaterThanOrEqual(320);
    expect((await page.locator('main').boundingBox())?.width).toBe(390);
    await pointerClick(page.getByRole('button', { name: 'Accounts', exact: true }), touch);
    await expect.poll(() => new URL(page.url()).pathname).toBe('/people/accounts');
    await expect.poll(() => page.getByRole('dialog').count()).toBe(0);
    expect(
      await page
        .getByRole('button', { name: 'Expand the menu', exact: true })
        .evaluate((button) => document.activeElement === button),
    ).toBe(true);
  });

  it('closes from the backdrop and returns focus to the toggle', async () => {
    await expand();
    await expect.poll(() => page.getByRole('dialog').count()).toBe(1);
    if (touch) await page.touchscreen.tap(380, 400);
    else await page.mouse.click(380, 400);
    await expect.poll(() => page.getByRole('dialog').count()).toBe(0);
    expect(
      await page
        .getByRole('button', { name: 'Expand the menu', exact: true })
        .evaluate((button) => document.activeElement === button),
    ).toBe(true);
  });

  it('keeps keyboard focus inside, closes with Escape and restores the toggle', async () => {
    await expand();
    await expect.poll(() => page.getByRole('dialog').count()).toBe(1);
    await page.keyboard.press('Shift+Tab');
    expect(
      await page.getByRole('dialog').evaluate((dialog) => dialog.contains(document.activeElement)),
    ).toBe(true);
    await page.keyboard.press('Tab');
    expect(
      await page.getByRole('dialog').evaluate((dialog) => dialog.contains(document.activeElement)),
    ).toBe(true);
    await page.keyboard.press('Escape');
    await expect.poll(() => page.getByRole('dialog').count()).toBe(0);
    expect(
      await page
        .getByRole('button', { name: 'Expand the menu', exact: true })
        .evaluate((button) => document.activeElement === button),
    ).toBe(true);
  });
});

it('opens a saved expanded phone rail over the page and restores the toggle on Escape', async () => {
  await openShell(390, 'en', false, 'open');
  await expect.poll(contentWidth).toBeGreaterThanOrEqual(320);
  expect(await page.getByRole('dialog').count()).toBe(1);
  await page.keyboard.press('Escape');
  expect(
    await page
      .getByRole('button', { name: 'Expand the menu', exact: true })
      .evaluate((button) => document.activeElement === button),
  ).toBe(true);
});

it('keeps the desktop rail beside the page at its existing widths', async () => {
  await openShell(1440);
  expect((await page.locator('main').boundingBox())?.width).toBe(1208);
  expect(await page.getByRole('dialog').count()).toBe(0);
  await pointerClick(page.getByRole('button', { name: 'Collapse the menu', exact: true }));
  await expect.poll(async () => (await page.locator('main').boundingBox())?.width).toBe(1376);
  await pointerClick(page.getByRole('button', { name: 'Expand the menu', exact: true }));
  await expect.poll(async () => (await page.locator('main').boundingBox())?.width).toBe(1208);
});

it('switches an open rail between phone drawer and desktop without losing the saved choice', async () => {
  await openShell(1440);
  await page.setViewportSize({ width: 390, height: 900 });
  await expect.poll(() => page.getByRole('dialog').count()).toBe(1);
  await expect.poll(contentWidth).toBeGreaterThanOrEqual(320);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(() => page.getByRole('dialog').count()).toBe(0);
  await expect.poll(async () => (await page.locator('main').boundingBox())?.width).toBe(1208);
});

describe.each([390, 1440])('the skip link at %s px', (width) => {
  it.each([
    ['en', 'Skip to main content'],
    ['es', 'Saltar al contenido principal'],
  ])('is the first Tab stop in %s and moves focus into main', async (locale, label) => {
    await openShell(width, locale);
    const skip = page.getByRole('link', { name: label, exact: true });
    expect(await skip.count()).toBe(1);
    const hidden = await skip.boundingBox();
    expect(hidden && hidden.y + hidden.height).toBeLessThanOrEqual(0);
    await page.keyboard.press('Tab');
    expect(await skip.evaluate((link) => document.activeElement === link)).toBe(true);
    expect((await skip.boundingBox())?.y).toBeGreaterThanOrEqual(0);
    await page.keyboard.press('Enter');
    const main = page.getByRole('main');
    expect(await main.evaluate((element) => document.activeElement === element)).toBe(true);
    expect(await main.getAttribute('tabindex')).toBe('-1');
    expect(await skip.getAttribute('href')).toBe(`#${await main.getAttribute('id')}`);
    expect((await skip.boundingBox())?.y).toBeLessThan(0);
  });
});

describe('Find in the admin shell', () => {
  const dialog = () => page.getByRole('dialog', { name: 'Find a page', exact: true });
  const field = () => page.getByRole('combobox', { name: 'Page or section' });

  it.each(['Control', 'Meta'])(
    '%s+K focuses Find and Escape restores its opener',
    async (modifier) => {
      await openShell(390);
      const opener = page.getByRole('button', { name: 'Light', exact: true });
      await opener.focus();
      await page.keyboard.press(`${modifier}+k`);
      await expect.poll(() => dialog().count()).toBe(1);
      expect(await field().evaluate((input) => document.activeElement === input)).toBe(true);
      expect(await dialog().getByRole('option').count()).toBeGreaterThan(0);
      await page.keyboard.press(`${modifier}+k`);
      expect(await dialog().count()).toBe(1);
      await page.keyboard.press('Escape');
      expect(await dialog().count()).toBe(0);
      expect(await opener.evaluate((button) => document.activeElement === button)).toBe(true);
    },
  );

  it.each([
    ['en', 'Page or section', 'PrOjEcT', 'Project notes'],
    ['es', 'Página o sección', 'PROYECTO', 'Notas del proyecto'],
  ])(
    'filters translated extension labels in %s and Enter opens the page',
    async (locale, label, query, result) => {
      await openShell(390, locale);
      await page.keyboard.press('Control+k');
      await expect.poll(() => page.getByRole('dialog').count()).toBe(1);
      await page.getByRole('combobox', { name: label }).fill(query);
      expect(await page.getByRole('dialog').getByRole('option').count()).toBe(1);
      expect(await page.getByRole('dialog').getByRole('option').innerText()).toContain(result);
      await page.keyboard.press('Enter');
      await expect.poll(() => new URL(page.url()).pathname).toBe('/sample/notes');
      expect(await page.getByRole('dialog').count()).toBe(0);
    },
  );

  it('matches section names and moves the selection with Up and Down', async () => {
    await openShell(1440);
    await page.keyboard.press('Control+k');
    await expect.poll(() => dialog().count()).toBe(1);
    await field().fill('example WORKSPACE');
    expect(await dialog().getByRole('option').count()).toBe(2);
    const selected = () => dialog().getByRole('option', { selected: true }).innerText();
    expect(await selected()).toContain('Project notes');
    await page.keyboard.press('ArrowUp');
    expect(await selected()).toContain('Archive');
    await page.keyboard.press('ArrowUp');
    expect(await selected()).toContain('Project notes');
    await page.keyboard.press('ArrowDown');
    expect(await selected()).toContain('Archive');
    await page.keyboard.press('Enter');
    await expect.poll(() => new URL(page.url()).pathname).toBe('/sample/archive');
  });

  it('omits pages excluded by roles or shown, including a wholly restricted section', async () => {
    await openShell(390, 'en', false, undefined, 'support');
    await page.keyboard.press('Control+k');
    await expect.poll(() => dialog().count()).toBe(1);
    expect(
      await dialog()
        .getByRole('option', { name: /Project notes/ })
        .count(),
    ).toBe(1);
    expect(
      await dialog()
        .getByRole('option', { name: /Owner tools|Hidden page|Owner workspace/ })
        .count(),
    ).toBe(0);
    await field().fill('owner workspace');
    expect(await dialog().getByRole('option').count()).toBe(0);
    expect(await dialog().getByText('No matching pages.', { exact: true }).isVisible()).toBe(true);
  });

  it.each([false, true])(
    'opens from the 44 px header button and selects by pointer (touch: %s)',
    async (touch) => {
      await openShell(390, 'en', touch);
      const button = page.getByRole('button', { name: 'Find', exact: true });
      expect(await button.count()).toBe(1);
      const target = await button.boundingBox();
      expect(target?.width).toBeGreaterThanOrEqual(44);
      expect(target?.height).toBeGreaterThanOrEqual(44);
      await pointerClick(button, touch);
      await expect.poll(() => dialog().count()).toBe(1);
      const bounds = await dialog().boundingBox();
      expect(bounds?.x).toBe(0);
      expect(bounds?.width).toBe(390);
      await field().fill('project');
      const entry = dialog().getByRole('option', { name: /Project notes/ });
      expect((await entry.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await pointerClick(entry, touch);
      await expect.poll(() => new URL(page.url()).pathname).toBe('/sample/notes');
      expect(await dialog().count()).toBe(0);
    },
  );

  it.each([
    ['en', 'Page or section', 'No matching pages.'],
    ['es', 'Página o sección', 'No hay páginas que coincidan.'],
  ])(
    'shows the no-results message in %s without navigating on Enter',
    async (locale, label, empty) => {
      await openShell(390, locale);
      await page.keyboard.press('Control+k');
      await expect.poll(() => page.getByRole('dialog').count()).toBe(1);
      await page.getByRole('combobox', { name: label }).fill('unmatched-xyz');
      expect(await page.getByRole('dialog').getByRole('option').count()).toBe(0);
      expect(await page.getByText(empty, { exact: true }).isVisible()).toBe(true);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('Enter');
      expect(new URL(page.url()).pathname).toBe('/operations/errors');
      expect(await page.getByRole('dialog').count()).toBe(1);
    },
  );

  it('leaves ordinary typing alone but accepts Ctrl+K from an input', async () => {
    await openShell(390);
    await page.goto(`${url}/sample/notes`);
    const draft = page.getByRole('textbox', { name: 'Draft', exact: true });
    await draft.focus();
    await page.keyboard.type('k');
    expect(await draft.inputValue()).toBe('k');
    expect(await dialog().count()).toBe(0);
    await page.keyboard.press('Control+k');
    await expect.poll(() => dialog().count()).toBe(1);
    expect(await field().evaluate((input) => document.activeElement === input)).toBe(true);
    await page.keyboard.press('Escape');
    expect(await draft.evaluate((input) => document.activeElement === input)).toBe(true);
  });

  it('opens over the phone rail and restores focus inside it without dismissing it', async () => {
    await openShell(390);
    await pointerClick(page.getByRole('button', { name: 'Expand the menu', exact: true }));
    const opener = page.getByRole('button', { name: 'Accounts', exact: true });
    await opener.focus();
    await page.keyboard.press('Control+k');
    await expect.poll(() => dialog().count()).toBe(1);
    expect(await field().evaluate((input) => document.activeElement === input)).toBe(true);
    await page.keyboard.press('Escape');
    expect(await dialog().count()).toBe(0);
    expect(await page.getByRole('dialog').count()).toBe(1);
    expect(await opener.evaluate((button) => document.activeElement === button)).toBe(true);
    await page.keyboard.press('Control+k');
    await expect.poll(() => dialog().count()).toBe(1);
    await field().fill('project');
    await page.keyboard.press('Enter');
    await expect.poll(() => new URL(page.url()).pathname).toBe('/sample/notes');
    expect(await page.getByRole('dialog').count()).toBe(0);
  });
});

async function visibleTargets() {
  return page.evaluate(() => {
    const controls = [];
    for (const element of document.querySelectorAll<HTMLElement>(
      'button,a[href],input[type="checkbox"],select',
    )) {
      if (!element.checkVisibility()) continue;
      const rect = element.getBoundingClientRect();
      let fromX = Math.max(0, rect.x),
        toX = Math.min(innerWidth, rect.right);
      let fromY = Math.max(0, rect.y),
        toY = Math.min(innerHeight, rect.bottom);
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        const bounds = parent.getBoundingClientRect();
        if (/auto|scroll|hidden|clip/.test(style.overflowX)) {
          fromX = Math.max(fromX, bounds.x);
          toX = Math.min(toX, bounds.right);
        }
        if (/auto|scroll|hidden|clip/.test(style.overflowY)) {
          fromY = Math.max(fromY, bounds.y);
          toY = Math.min(toY, bounds.bottom);
        }
      }
      if (toX <= fromX || toY <= fromY) continue;
      const hit = document.elementFromPoint((fromX + toX) / 2, (fromY + toY) / 2);
      if (!hit || !element.contains(hit)) continue;
      controls.push({
        tag: element.tagName,
        role: element.getAttribute('role'),
        type: element.getAttribute('type'),
        name: element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 60),
        sort: !!element.closest('[role="columnheader"]'),
        width: rect.width,
        height: rect.height,
      });
    }
    return controls;
  });
}

describe('phone control targets', () => {
  it.each([false, true])(
    'measures all visible shell/table controls and activates the target edges (touch: %s)',
    async (touch) => {
      await openShell(390, 'en', touch);
      await page.goto(`${url}/playground/notes`);
      await page.getByRole('table', { name: 'Notes from every account' }).waitFor();
      expect(
        (await visibleTargets()).filter(({ width, height }) => width < 44 || height < 44),
      ).toEqual([]);
      await page.goto(`${url}/sample/targets`);
      await page.getByRole('checkbox', { name: 'Select Mila' }).waitFor();
      const controls = await visibleTargets();
      expect(controls.some((control) => control.type === 'checkbox')).toBe(true);
      expect(controls.some((control) => control.sort)).toBe(true);
      expect(controls.some((control) => control.tag === 'A')).toBe(true);
      expect(controls.filter(({ width, height }) => width < 44 || height < 44)).toEqual([]);
      const checkbox = page.getByRole('checkbox', { name: 'Select Mila' });
      const checkBox = await checkbox.boundingBox();
      if (!checkBox) throw new Error('Missing checkbox target');
      if (touch) await page.touchscreen.tap(checkBox.x + 1, checkBox.y + 1);
      else await page.mouse.click(checkBox.x + 1, checkBox.y + 1);
      expect(await checkbox.isChecked()).toBe(true);
      const header = page
        .getByRole('table', { name: 'Target records' })
        .getByRole('columnheader')
        .first();
      const sortBox = await header.getByRole('button').boundingBox();
      if (!sortBox) throw new Error('Missing sort target');
      if (touch) await page.touchscreen.tap(sortBox.x + 1, sortBox.y + 1);
      else await page.mouse.click(sortBox.x + 1, sortBox.y + 1);
      await expect.poll(() => header.getAttribute('aria-sort')).toBe('ascending');
    },
  );

  it('keeps desktop chrome compact with large tab and sort targets', async () => {
    await openShell(1440);
    await page.goto(`${url}/sample/targets`);
    const light = await page.getByRole('button', { name: 'Light', exact: true }).boundingBox();
    expect([light?.width, light?.height]).toEqual([40, 38]);
    const checkbox = await page.getByRole('checkbox', { name: 'Select Mila' }).boundingBox();
    expect([checkbox?.width, checkbox?.height]).toEqual([20, 20]);
    expect((await page.getByRole('tab', { name: 'All', exact: true }).boundingBox())?.height).toBe(
      52,
    );
    const header = page
      .getByRole('table', { name: 'Target records' })
      .getByRole('columnheader')
      .first();
    expect((await header.getByRole('button').boundingBox())?.height).toBe(52);
  });
});
