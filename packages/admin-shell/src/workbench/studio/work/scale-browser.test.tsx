// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser } from '../../../../../cli/src/commands/prototype/browser.ts';
import { bundlePage, pageChunk, pageHtml } from '../../../../../cli/src/commands/ui/page.ts';
import { scaleFacts } from './work-test-data.ts';

let script: string;
let browser: Awaited<ReturnType<typeof launchBrowser>>;
beforeAll(async () => {
  script = await bundlePage();
  browser = await launchBrowser();
}, 60_000);
afterAll(async () => browser?.close());

async function workPage(width: number, height: number, state = scaleFacts()) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.setDefaultTimeout(5000);
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://studio.test') return route.abort();
    if (url.pathname === '/')
      return route.fulfill({ contentType: 'text/html', body: pageHtml('Fixture') });
    if (url.pathname === '/page.js')
      return route.fulfill({ contentType: 'text/javascript', body: script });
    // The page's chunks: shared code and each language besides English.
    if (url.pathname.startsWith('/chunks/'))
      return route.fulfill({
        contentType: 'text/javascript',
        body: (await pageChunk(url.pathname.slice('/chunks/'.length))) ?? '',
      });
    return route.fulfill({ json: url.pathname === '/api/studio' ? state : {} });
  });
  return page;
}

it('fits the newer-main notice, merge and hold targets at 390 pixels', async () => {
  const state = scaleFacts();
  state.viewer = { name: 'Owner', role: 'owner', rights: 'all', own: true };
  state.effectiveLevel = state.committedLevel = 'auto';
  if (!state.work) throw new Error('Missing work fixture');
  state.work.autopilotMergeHeld = false;
  state.work.worktrees = [
    {
      change: 'C-015',
      branch: 'change/C-015-draft',
      path: '/fixture',
      ahead: 1,
      behind: 2,
      merge: 'clean',
      dirty: 0,
    },
  ];
  const page = await workPage(390, 844, state);
  try {
    await page.goto('http://studio.test/?token=fixture#/work');
    const work = page.locator('[data-work-page]');
    const row = work.getByRole('article', { name: 'C-015 Save a draft offline' });
    await row.getByText('Main has 2 newer changes than this change’s checks.').waitFor();
    for (const target of [
      row.getByRole('button', { name: 'Merge' }),
      work.getByRole('switch', { name: 'Hold Autopilot merges' }),
    ]) {
      const box = await target.boundingBox();
      expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(44);
    }
    expect(await work.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
  } finally {
    await page.close();
  }
});

it.each([
  [1440, 900, 900],
  // The phone page grows by the studio's 15 px interface line (7 rows of 61 px), its 20 px page
  // padding and the views' segmented track; it still fits the 844 px screen.
  [390, 844, 797],
])(
  'fits the default at %i×%i, including a reachable phone filter sheet',
  async (width, height, max) => {
    const page = await workPage(width, height);
    try {
      await page.goto('http://studio.test/?token=fixture#/work');
      const work = page.locator('[data-work-page]');
      await work.getByRole('button', { name: '105 later', exact: true }).waitFor();
      const content = await work.evaluate((node) => ({
        height: node.getBoundingClientRect().height,
        overflow: node.scrollWidth - node.clientWidth,
      }));
      expect(content.height).toBeLessThanOrEqual(max);
      expect(content.overflow).toBe(0);
      const rowHeights = await work
        .locator('[data-work-change]')
        .evaluateAll((rows) => rows.map((row) => Math.round(row.getBoundingClientRect().height)));
      expect(rowHeights).toHaveLength(7);
      // One line each: the studio's 15 px text on a 22 px line, in a 36 px row.
      if (width === 1440) expect(rowHeights).toEqual(Array(7).fill(37));
      if (width !== 390) return;
      expect(rowHeights[0]).toBe(rowHeights[2]);
      const blocked = work.getByRole('button', {
        name: /Choose C-020.*Waits for “Save a draft offline” \+2 more/,
      });
      expect(await blocked.count()).toBe(1);
      expect(await blocked.locator('[data-work-next]').textContent()).toMatch(/…$/);

      const view = work.getByRole('radiogroup', { name: 'View changes' });
      const search = work.getByRole('searchbox');
      const viewBox = await view.boundingBox();
      const searchBox = await search.boundingBox();
      const buttonBoxes = await view.getByRole('radio').evaluateAll((nodes) =>
        nodes.map((node) => {
          const { x, y, width } = node.getBoundingClientRect();
          return { x, y, width };
        }),
      );
      expect(new Set(buttonBoxes.map(({ y }) => y)).size).toBe(1);
      expect(buttonBoxes[0]?.x).toBeCloseTo(viewBox?.x ?? -1);
      expect(buttonBoxes).toHaveLength(4);
      expect((buttonBoxes[3]?.x ?? 0) + (buttonBoxes[3]?.width ?? 0)).toBeCloseTo(
        (viewBox?.x ?? 0) + (viewBox?.width ?? 0),
        1,
      );
      expect(searchBox?.y).toBeGreaterThan((viewBox?.y ?? 0) + (viewBox?.height ?? 0));
      const sizes = (selector: string) =>
        work.locator(selector).evaluateAll((nodes) =>
          nodes
            .filter((node) => node.getClientRects().length)
            .map((node) => {
              const { height, width } = node.getBoundingClientRect();
              return Number(Math.min(height, width).toFixed(2));
            }),
        );
      expect(Math.min(...(await sizes('button, input, select')))).toBeGreaterThanOrEqual(44);
      const filter = work.getByRole('button', { name: /^Filters/ });
      await filter.click();
      const sheet = work.getByRole('dialog', { name: 'Filters' });
      await sheet.waitFor();
      expect(await sheet.evaluate((node) => node.contains(document.activeElement))).toBe(true);
      expect(
        Math.min(...(await sizes('[role=dialog] button, [role=dialog] select'))),
      ).toBeGreaterThanOrEqual(44);
      await sheet
        .getByRole('combobox', { name: 'Milestone' })
        .selectOption({ label: 'Milestone 3' });
      await page.keyboard.press('Escape');
      await sheet.waitFor({ state: 'hidden' });
      expect(await filter.evaluate((node) => node === document.activeElement)).toBe(true);
      expect(await filter.textContent()).toBe('Filters (1)');
      expect(await work.getByRole('button', { name: '105 later', exact: true }).count()).toBe(0);
    } finally {
      await page.close();
    }
  },
);

it('uses one native radio tab stop and selects the Work view with arrow keys', async () => {
  const page = await workPage(1440, 900);
  try {
    await page.goto('http://studio.test/?token=fixture#/work');
    const group = page.getByRole('radiogroup', { name: 'View changes' });
    const list = group.getByRole('radio', { name: 'List', exact: true });
    const milestone = group.getByRole('radio', { name: 'By milestone' });
    const journey = group.getByRole('radio', { name: 'By journey' });
    const search = page.getByRole('searchbox');
    await list.focus();
    await page.keyboard.press('Tab');
    expect(await search.evaluate((node) => document.activeElement === node)).toBe(true);
    await page.keyboard.press('Shift+Tab');
    expect(await list.evaluate((node) => document.activeElement === node)).toBe(true);
    await page.keyboard.press('ArrowRight');
    expect(await milestone.isChecked()).toBe(true);
    expect(await page.getByRole('button', { name: 'Milestone 3 3 of 10 done' }).count()).toBe(1);
    await page.keyboard.press('ArrowRight');
    expect(await journey.isChecked()).toBe(true);
    expect(await page.getByRole('button', { name: 'Find notes 124 changes' }).count()).toBe(1);
    await page.keyboard.press('Tab');
    expect(await search.evaluate((node) => document.activeElement === node)).toBe(true);
  } finally {
    await page.close();
  }
});

it('restores the Work opener and offset after browser Back from a waiting change', async () => {
  const page = await workPage(1440, 900);
  try {
    await page.goto('http://studio.test/?token=fixture#/work');
    await page.getByRole('radio', { name: 'By milestone', exact: true }).check();
    const journey = page.getByRole('combobox', { name: 'Journey' });
    await journey.selectOption({ label: 'Find notes' });
    await page.getByRole('button', { name: 'Show all 8', exact: true }).click();
    const pane = page.locator('[data-work-scroll]');
    const waiting = pane.getByRole('button', {
      name: 'Choose C-018 Choose a saving message',
      exact: true,
    });
    await waiting.waitFor();
    const offset = await pane.evaluate((node) => {
      node.scrollTop = 380;
      return node.scrollTop;
    });
    expect(offset).toBe(380);
    await waiting.evaluate((node) => {
      (node as HTMLElement).focus({ preventScroll: true });
      (node as HTMLElement).click();
    });
    await page.waitForURL(/#\/prototype$/, { timeout: 5000 });
    await page.getByRole('button', { name: /v2.*draft/i }).waitFor();
    await page.goBack();
    await waiting.waitFor();
    expect(await waiting.evaluate((node) => document.activeElement === node)).toBe(true);
    expect(await pane.evaluate((node) => node.scrollTop)).toBe(offset);
    expect(await journey.inputValue()).toBe(':Find notes');
    expect(await pane.getByRole('button', { name: 'Show fewer' }).count()).toBe(1);
  } finally {
    await page.close();
  }
});
