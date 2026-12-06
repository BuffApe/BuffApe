import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FRAME_SIZES, type Scene } from '@buffcore/config';
import { themes } from '@buffcore/tokens';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser } from './commands/prototype/browser.ts';
import { layoutFindings, spacingSteps } from './commands/prototype/layout-hints.ts';
import { measureLayout } from './commands/prototype/layout-measure.ts';
import { checkLook, type Run } from './commands/prototype/scene.ts';
import { layoutDetail, setAside } from './commands/prototype/scene-layout.ts';
import { chromiumInstalled } from './test/prototype-browser.ts';

const steps = spacingSteps(themes.neutral.space);

const card = (padding: number, text: string) =>
  `<div style="padding:${padding}px;border-radius:8px;background:#eee"><span>${text}</span></div>`;

/** Four slips, one of each kind: a 3 px edge, an odd card's padding, an overlap, a 13 px gap. */
const faulty = `<div id="root" style="display:flex;flex-direction:column;gap:16px;padding:16px">
  <section style="display:flex;flex-direction:column;gap:8px">
    <div>One</div><div>Two</div><div style="margin-inline-start:3px">Three</div>
  </section>
  <section style="display:flex;flex-direction:column;gap:12px">
    ${card(16, 'Milk')}${card(16, 'Bread')}${card(16, 'Eggs')}${card(12, 'Tea')}
  </section>
  <section style="display:flex;flex-direction:column">
    <div style="height:40px">Top</div><div style="height:40px;margin-top:-10px">Pulled up</div>
  </section>
  <section style="display:flex;flex-direction:column">
    <div>First</div><div style="margin-top:13px">Second</div>
  </section>
</div>`;

/**
 * The same page done right, with layers over the flow, a centred row of mixed heights, options
 * whose margin gives back a thinner border, a list whose first item drops its top padding, and a
 * bullet icon nudged down by eye, and a body that bleeds by its padding (room for focus rings).
 */
const clean = `<div id="root" style="display:flex;flex-direction:column;gap:16px;padding:16px">
  <section style="display:flex;flex-direction:column;gap:8px">
    <div>One</div><div>Two</div><div>Three</div>
  </section>
  <section style="display:flex;flex-direction:column;gap:12px;position:relative">
    ${card(16, 'Milk')}${card(16, 'Bread')}${card(16, 'Eggs')}${card(16, 'Tea')}
    <span style="position:absolute;top:4px;right:4px;width:20px;height:20px">3</span>
  </section>
  <section style="display:flex;align-items:center;gap:8px">
    <div style="width:24px;height:24px"></div><div>Settings</div><div style="height:44px">Go</div>
  </section>
  <div style="display:flex;flex-direction:column;gap:4px">
    <div>First</div><div>Second</div>
  </div>
  <div role="radiogroup" style="display:flex;flex-direction:column;gap:8px">
    <div role="radio" style="border:1px solid #888;margin:1px;padding:8px">Light</div>
    <div role="radio" style="border:2px solid #000;padding:8px">Dark</div>
    <div role="radio" style="border:1px solid #888;margin:1px;padding:8px">Contrast</div>
  </div>
  <div style="display:flex;flex-direction:column">
    ${['Plan', 'Build', 'Ship', 'Learn'].map((step, i) => `<div style="padding:${i ? 12 : 0}px 0 0;display:flex;gap:8px"><span>${step}</span></div>`).join('')}
  </div>
  <div style="display:flex;gap:12px;align-items:flex-start"><span style="padding-top:4px"><svg width="8" height="8"></svg></span><div>A note</div><div>Its line</div></div>
  <div style="display:flex;flex-direction:column;gap:16px">
    <div>Title</div><div style="margin:-4px;padding:4px;background:#fff">Body</div><div>Foot</div>
  </div>
  <div role="status" style="position:fixed;bottom:0;left:0;right:0;height:40px">Saved</div>
</div>`;

const page = (body: string) =>
  `<!doctype html><html lang="en"><body style="margin:0;font:16px sans-serif">${body}</body></html>`;

describe.skipIf(process.env.CI === undefined && !chromiumInstalled)('layout hints', () => {
  let browser: Browser;
  let tab: Page;
  beforeAll(async () => {
    browser = await launchBrowser();
    tab = await browser.newPage({ viewport: FRAME_SIZES.phone });
  });
  afterAll(async () => {
    await browser?.close();
  });

  const findings = async (html: string) => {
    await tab.setContent(page(html));
    return layoutFindings(JSON.parse(await tab.evaluate(measureLayout)), steps);
  };

  it('finds exactly the four slips of a faulty page', async () => {
    const found = await findings(faulty);
    expect(found).toEqual([
      expect.objectContaining({ kind: 'edge', element: 'div "Three"', offset: 3, count: 2 }),
      expect.objectContaining({
        kind: 'padding',
        element: 'div "Tea"',
        own: '12 12 12 12 / 0 0',
        usual: '16 16 16 16 / 0 0',
        count: 3,
      }),
      expect.objectContaining({ kind: 'overlap', element: 'div "Pulled up"', other: 'div "Top"' }),
      expect.objectContaining({ kind: 'gap', gap: 13, token: 'space-3', value: 12 }),
    ]);
    expect(found).toHaveLength(4);
    expect(layoutDetail('list', found[3] as never)).toBe(
      'Layout hint: scene "list": 13 px between div "First" and div "Second" is not a step of the spacing scale; the nearest is space-3 (12 px).',
    );
  });

  it('finds nothing on a clean page, its layers and centred row included', async () => {
    expect(await findings(clean)).toEqual([]);
  });

  it('reads the inline start edge in a right-to-left page', async () => {
    const rtl = faulty.replace('id="root"', 'id="root" dir="rtl"');
    const found = await findings(rtl);
    expect(found.filter((one) => one.kind === 'edge')).toEqual([
      expect.objectContaining({ element: 'div "Three"', offset: 3 }),
    ]);
  });

  it('measures a long page in a few milliseconds', async () => {
    const rows = Array.from({ length: 300 }, (_, i) => card(16, `Row ${i}`)).join('');
    await tab.setContent(
      page(`<div style="display:flex;flex-direction:column;gap:8px">${rows}</div>`),
    );
    let reading = 0;
    const started = performance.now();
    for (let i = 0; i < 5; i++) {
      const boxes = JSON.parse(await tab.evaluate(measureLayout));
      const read = performance.now();
      layoutFindings(boxes, steps);
      reading += performance.now() - read;
    }
    const each = (performance.now() - started) / 5;
    const cost = `${each.toFixed(1)} ms per look, ${(reading / 5).toFixed(1)} ms of it reading the boxes`;
    console.log(`layout hints over 600 elements: ${cost}`);
    // A few milliseconds here; a shared CI runner takes up to ~100. A pass that grows with the
    // square of the page would take seconds.
    expect(each).toBeLessThan(250);
  });

  it('adds a look’s hints during the check, in light and the first language only', async () => {
    const out = await mkdtemp(join(tmpdir(), 'ape-layout-'));
    try {
      const scene: Scene = {
        key: 'list',
        title: 'List',
        surface: 'app',
        frame: 'phone',
        view: 'List',
        props: {},
        layoutExceptions: [{ kind: 'overlap', element: 'Pulled', reason: 'A stacked look.' }],
      };
      const run: Run = {
        looks: [themes.neutral],
        frames: FRAME_SIZES,
        product: 'neutral',
        locales: ['en', 'es'],
        first: 'en',
        intl: new Set(),
        urls: { app: '', admin: '' },
        commit: 'c',
        out,
      };
      const found: Parameters<typeof checkLook>[3] = {
        scene,
        data: new Set(),
        screenshots: {},
        cut: [],
        problems: [],
        hints: [],
        pairs: new Set(),
      };
      await tab.setContent(page(faulty));
      for (const look of [
        { theme: 'neutral', mode: 'light', locale: 'en' },
        { theme: 'neutral', mode: 'dark', locale: 'en' },
        { theme: 'neutral', mode: 'light', locale: 'es' },
        { theme: 'neutral', mode: 'light', locale: 'en' },
      ])
        await checkLook(tab, look, run, found);
      // The overlap is set aside; the same look measured twice adds nothing new.
      expect(found.layout?.map((hint) => hint.detail.split(':')[2]?.trim().split(' ')[0])).toEqual([
        'div',
        'div',
        '13',
      ]);
      expect(found.layout?.every((hint) => hint.mode === 'light' && hint.locale === 'en')).toBe(
        true,
      );
      expect(found.hints).toEqual([]);
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });
});

describe('layout exceptions', () => {
  const gap = {
    kind: 'gap',
    element: 'div "B"',
    other: 'div "A"',
    gap: 13,
    token: 'space-3',
    value: 12,
  } as const;
  it('sets aside a finding by kind, and by words of either element', () => {
    expect(setAside(gap, [{ kind: 'gap', reason: 'r' }])).toBe(true);
    expect(setAside(gap, [{ kind: 'gap', element: '"A"', reason: 'r' }])).toBe(true);
    expect(setAside(gap, [{ kind: 'gap', element: 'C', reason: 'r' }])).toBe(false);
    expect(setAside(gap, [{ kind: 'edge', reason: 'r' }])).toBe(false);
  });

  it('scales the spacing steps with the scene', () => {
    expect(spacingSteps({ 'space-0': 0, 'space-1': 4, 'space-2': 8 }, 1.5)).toEqual([
      ['space-1', 6],
      ['space-2', 12],
    ]);
  });
});
