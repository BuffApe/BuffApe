import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defineScenes } from '@buffcore/config';
import { describe, expect, it, vi } from 'vitest';
import * as browserDriver from './commands/prototype/browser.ts';
import { snapAll, takeSnapshot } from './commands/prototype/snapshot.ts';
import { sha256 } from './commands/prototype/snapshot-hashes.ts';
import { browserFixture, chromiumInstalled, smallScenes } from './test/prototype-browser.ts';

describe.skipIf(!chromiumInstalled)('snapshot reports in Chromium', () => {
  const site = browserFixture();

  it('keeps real check findings without retrying the scene', async () => {
    const pages = vi.spyOn(browserDriver, 'openPage');
    const run = { ...(await site.run('problems')), photosOnly: false };
    const results = await snapAll(smallScenes().scenes, run);
    expect(results[0]?.problems.filter((p) => p.check === 'contrast')).toHaveLength(3);
    expect(pages.mock.calls).toHaveLength(2); // warm-up and one checked scene
  }, 60_000);

  it('screenshots each theme and the product’s in dark, and reports what the checks find', async () => {
    const base = site.url;
    const scenes = defineScenes({
      scenes: [
        {
          key: 'notes',
          title: 'Notes',
          surface: 'app',
          view: 'NotesView',
          props: { title: 'Groceries for Sunday' },
        },
      ],
    });
    const report = await takeSnapshot({
      scenes,
      locales: ['en'],
      urls: { app: base, admin: base },
      commit: 'abc1234',
      dir: site.dir,
    });

    const looks = ['neutral', 'neutral.dark', 'soft'];
    const screenshotHashes = Object.fromEntries(
      await Promise.all(
        looks.map(async (look) => [
          look,
          sha256(await readFile(join(site.dir, 'abc1234', `notes.${look}.png`))),
        ]),
      ),
    );
    expect(report.scenes).toEqual([
      {
        key: 'notes',
        title: 'Notes',
        surface: 'app',
        frame: 'phone',
        apiCalls: false,
        screenshotHashes,
        // No product theme: the first starter theme stands in for it, in dark mode too.
        screenshots: {
          neutral: 'abc1234/notes.neutral.png',
          'neutral.dark': 'abc1234/notes.neutral.dark.png',
          soft: 'abc1234/notes.soft.png',
        },
      },
    ]);
    const png = await readFile(join(site.dir, 'abc1234', 'notes.neutral.png'));
    expect(png.readUInt32BE(16)).toBe(390); // the phone frame's width

    const neutral = report.problems
      .filter((p) => p.theme === 'neutral')
      .map(({ check, mode, locale, detail }) => ({ check, mode, locale, detail }));
    // The faint line in each mode, once: the same colors in another language aren't repeated.
    const faint = (mode: string) => ({
      check: 'contrast',
      mode,
      locale: 'en',
      detail: '"Faint": 2.32:1 (needs 4.5:1), #aaaaaa on #ffffff',
    });
    expect(neutral).toEqual([
      {
        check: 'target',
        mode: undefined, // translation, clipping and targets are checked in light mode
        locale: 'en',
        detail:
          'button "Close": 30 x 30. Draw the small visual inside a 44 px hit area, for example a 24 px icon inside a 44 px button.',
      },
      faint('light'),
      { check: 'text', mode: undefined, locale: 'en-XA', detail: 'Sign in' },
      // Hidden for the first 300 ms: measured only once the animations have finished.
      { check: 'text', mode: undefined, locale: 'en-XA', detail: 'Fades in' },
      {
        check: 'overflow',
        mode: undefined,
        locale: 'en-XA',
        detail: expect.stringMatching(/^div "\[Šáṽé ţĥé ñóţé ·····\]": \d+×\d+ in 60×\d+$/),
      },
      faint('dark'),
      faint('contrast'),
    ]);
    expect(report.problems.filter((p) => p.check === 'theme')).toEqual([]);
    expect(report.hints).toBeUndefined();
    expect(JSON.parse(await readFile(join(site.dir, 'abc1234', 'report.json'), 'utf8'))).toEqual(
      report,
    );
  }, 120_000);

  it('clipped: a box past the screen’s edge or its clipping parent’s fails, in each mode; a scroller holds its content', async () => {
    const base = site.url;
    const scene = (key: string) =>
      ({ key, title: key, surface: 'app', frame: 'phone', view: 'V', props: {} }) as const;
    const report = await takeSnapshot({
      scenes: defineScenes({ scenes: [scene('sticks-out'), scene('holds')] }),
      locales: ['en'],
      urls: { app: base, admin: base },
      commit: 'edge123',
      dir: site.dir,
    });
    const clipped = report.problems
      .filter((p) => p.check === 'clipped' && p.theme === 'neutral' && p.locale === 'en')
      .map(({ scene, mode, detail }) => ({ scene, mode, detail }));
    const found = (mode: string) => [
      { scene: 'sticks-out', mode, detail: 'div "Planted": 0 to 500, held to 0 to 390' },
      { scene: 'sticks-out', mode, detail: 'button "Cut": 0 to 200, held to 0 to 100' },
    ];
    expect(clipped).toEqual([...found('light'), ...found('dark'), ...found('contrast')]);
  }, 120_000);
});
