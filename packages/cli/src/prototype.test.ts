import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineScenes } from '@buffcore/config';
import { themes } from '@buffcore/tokens';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clippedEdges,
  clippedText,
  dataWords,
  hardCodedText,
  intlWords,
  type Measured,
  pageProblems,
  smallTargets,
} from './commands/prototype/checks.ts';
import {
  missingScreenshots,
  newestReport,
  type SnapshotReport,
} from './commands/prototype/report.ts';
import { lookKey, photographed } from './commands/prototype/scene.ts';
import { pickScenes, themesOf } from './commands/prototype/snapshot.ts';
import { snapshotFailure } from './commands/ui/snapshot-problems.ts';

const props = {
  notes: [{ title: 'Groceries for Sunday', body: 'Rice, black beans' }],
  languages: [{ label: 'Español' }],
  email: 'ana.rivera@example.test',
  onSave: () => {},
};
const data = dataWords(props);
const allowed = new Set([...data, ...intlWords(['en', 'es'])]);

it('previews a product palette even when it keeps its starter’s key', () => {
  const product = structuredClone(themes.neutral);
  product.color.light['brand-solid'] = '#923e2b';
  expect(themesOf(product)).toEqual([product]);
});

describe('hard-coded text', () => {
  it('finds plain English in en-XA, not translated text, sample data or what Intl wrote', () => {
    const texts = [
      '[Šáṽé ···]', // translated
      'Groceries for Sunday', // data
      '[Šáṽéð: Groceries for Sunday ···]', // translated, with data in a placeholder
      '[Ĥéļļó{name}]'.replace('{name}', 'ana'), // a placeholder glued to a word
      'Español', // data, with an accent
      'Oct 9, 2026, 5:42 PM', // Intl
      'yesterday', // Intl, relative
      '640 ms', // Intl, a duration
      'Spanish', // a language's name
      'Sign in', // hard-coded
      '[Šáṽé ···] Cancel', // hard-coded beside a translated text
      'OK',
    ];
    expect(hardCodedText(texts, allowed)).toEqual(['Sign in', '[Šáṽé ···] Cancel', 'OK']);
  });

  it('collects the words of sample data at any depth, once, ignoring functions', () => {
    expect([...data].sort()).toEqual(
      ['groceries', 'for', 'sunday', 'rice', 'black', 'beans', 'español']
        .concat(['ana', 'rivera', 'example', 'test'])
        .sort(),
    );
    const loop: Record<string, unknown> = { name: 'Loop' };
    loop.self = loop;
    expect([...dataWords(loop)]).toEqual(['loop']);
  });
});

describe('clipped text', () => {
  const clip = (text: string, box: [number, number], content: [number, number]) => ({
    element: 'div',
    text,
    box: { width: box[0], height: box[1] },
    content: { width: content[0], height: content[1] },
  });

  it('finds interface text bigger than its box, not data cut off by design', () => {
    const found = clippedText(
      [
        clip('[Šáṽé ţĥé ñóţé ····]', [60, 20], [151, 20]), // cut off
        clip('[Šáṽé ···]', [60, 40], [60, 41]), // a pixel of rounding
        clip('Rice, black beans', [200, 40], [200, 120]), // data, two lines shown
        clip('Screen reader only', [1, 1], [140, 20]), // visually hidden
        clip('2026', [10, 20], [30, 20]), // no words
      ],
      data,
    );
    expect(found).toEqual(['div "[Šáṽé ţĥé ñóţé ····]": 151×20 in 60×20']);
  });
});

describe('boxes past the edges', () => {
  const edge = (text: string, left: number, right: number, from = 0, to = 390) => ({
    element: 'div',
    text,
    left,
    right,
    from,
    to,
  });

  it('finds a box that runs past what shows it, by more than a pixel of rounding', () => {
    expect(
      clippedEdges([
        edge('Inside', 16, 374),
        edge('Rounding', 0, 390.6),
        edge('Past the end', 100, 500),
        edge('Past the start', -145, 157),
        edge('Past a clipper', 0, 200, 0, 100),
        edge('Past a clipper', 0, 200, 0, 100), // once
      ]),
    ).toEqual([
      'div "Past the end": 100 to 500, held to 0 to 390',
      'div "Past the start": -145 to 157, held to 0 to 390',
      'div "Past a clipper": 0 to 200, held to 0 to 100',
    ]);
  });
});

describe('touch targets', () => {
  it('finds anything to tap under 44 px either way', () => {
    const target = (label: string, width: number, height: number) => ({
      element: 'div[role=button]',
      label,
      width,
      height,
    });
    vi.stubEnv('LC_ALL', 'en');
    const found = smallTargets([
      target('Save', 120, 48),
      target('Close', 32, 32),
      target('Wide but short', 200, 36),
      target('Rounded', 43.6, 44),
    ]);
    vi.unstubAllEnvs();
    expect(found).toHaveLength(2);
    expect(found[0]).toContain('div[role=button] "Close": 32 x 32');
    expect(found[1]).toContain('div[role=button] "Wide but short": 200 x 36');
  });

  it.each([
    [
      'en',
      'Draw the small visual inside a 44 px hit area, for example a 24 px icon inside a 44 px button.',
    ],
    [
      'es',
      'Dibuja el elemento pequeño dentro de un área táctil de 44 px, por ejemplo un icono de 24 px dentro de un botón de 44 px.',
    ],
  ])('gives a one-line touch target fix in %s', (locale, guidance) => {
    vi.stubEnv('LC_ALL', locale);
    try {
      const [detail] = smallTargets([{ element: 'button', label: 'Close', width: 24, height: 28 }]);
      const diagnostics = snapshotFailure(process.cwd(), [
        { check: 'target', scene: 'notes', detail },
      ]);
      expect(diagnostics.findings[0]?.message).toBe(`button "Close": 24 x 28. ${guidance}`);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('which checks run where', () => {
  const measured: Measured = {
    texts: ['Sign in'],
    clips: [
      {
        element: 'span',
        text: 'Save the note',
        box: { width: 40, height: 20 },
        content: { width: 90, height: 20 },
      },
    ],
    targets: [{ element: 'button', label: 'x', width: 20, height: 20 }],
    edges: [],
  };
  const look = { surface: 'app' as const, first: 'en', data, intl: allowed };

  it('checks text in en-XA, clipping everywhere, and app targets in the first language', () => {
    const checks = (locale: string, surface: 'app' | 'admin' = 'app') =>
      pageProblems(measured, { ...look, locale, surface }).map(([check]) => check);
    expect(checks('en')).toEqual(['overflow', 'target']);
    expect(checks('es')).toEqual(['overflow']);
    expect(checks('en-XA')).toEqual(['text', 'overflow']);
    expect(checks('en', 'admin')).toEqual(['overflow']);
  });

  it('snapshots a product’s own theme alone, else the starter themes', () => {
    expect(themesOf(undefined).map((t) => t.key)).toEqual(['neutral', 'soft']);
    expect(themesOf(themes.soft).map((t) => t.key)).toEqual(['neutral', 'soft']);
    // A product left on a newer starter is its own theme: it is checked alone.
    expect(themesOf(themes.warm).map((t) => t.key)).toEqual(['warm']);
    const brand = { ...themes.neutral, key: 'brand' };
    expect(themesOf(brand).map((t) => t.key)).toEqual(['brand']);
  });

  it('snapshots every scene, or the one --scene names', () => {
    const scene = (key: string) => ({
      key,
      title: key,
      surface: 'app' as const,
      view: 'V',
      props: {},
    });
    const scenes = defineScenes({ scenes: [scene('home'), scene('notes')] });
    expect(pickScenes(scenes, undefined).map((s) => s.key)).toEqual(['home', 'notes']);
    expect(pickScenes(scenes, 'notes').map((s) => s.key)).toEqual(['notes']);
    expect(() => pickScenes(scenes, 'note')).toThrow('No scene matches pattern "note".');
  });

  it('photographs every theme in light mode, and the product’s in dark mode too', () => {
    const shot = (theme: string, mode: string) => photographed(theme, mode, 'brand');
    expect([shot('neutral', 'light'), shot('brand', 'light'), shot('brand', 'dark')]).toEqual([
      true,
      true,
      true,
    ]);
    expect([shot('neutral', 'dark'), shot('brand', 'contrast')]).toEqual([false, false]);
    expect([lookKey('brand', 'light'), lookKey('brand', 'dark')]).toEqual(['brand', 'brand.dark']);
  });
});

describe('snapshots in git', () => {
  let repo: string;
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
      cwd: repo,
      encoding: 'utf8',
    }).trim();
  const report = (commit: string, createdAt: string, title: string): SnapshotReport => ({
    commit,
    createdAt,
    themes: ['neutral'],
    locales: ['en', 'en-XA', 'ar-XB'],
    scenes: [
      {
        key: 'home',
        title,
        surface: 'app',
        frame: 'phone',
        screenshots: { neutral: `${commit}/home.neutral.png` },
      },
    ],
    problems: [],
  });
  const save = async (r: SnapshotReport) => {
    await mkdir(join(repo, 'prototype', 'snapshots', r.commit), { recursive: true });
    await writeFile(
      join(repo, 'prototype', 'snapshots', r.commit, 'report.json'),
      JSON.stringify(r),
    );
  };

  beforeEach(async () => {
    repo = await mkdtemp(join(tmpdir(), 'ape-snapshots-'));
    git('init', '-q');
  });
  afterEach(() => rm(repo, { recursive: true, force: true }));

  it('commits only the report: git ignores the screenshots', async () => {
    await writeFile(join(repo, '.gitignore'), 'prototype/snapshots/**/*.png\n');
    const home = report('aaaaaaa', '2026-10-10T10:00:00.000Z', 'Home');
    await save(home);
    await writeFile(join(repo, 'prototype', 'snapshots', 'aaaaaaa', 'home.neutral.png'), 'png');
    git('add', '.');
    git('commit', '-q', '-m', 'snapshot');
    expect(git('ls-files', 'prototype')).toBe('prototype/snapshots/aaaaaaa/report.json');
    expect(missingScreenshots(repo, home.scenes)).toEqual([]);
    await rm(join(repo, 'prototype', 'snapshots', 'aaaaaaa', 'home.neutral.png'));
    expect(missingScreenshots(repo, home.scenes)).toEqual(['aaaaaaa/home.neutral.png']);
  });

  it('finds the newest snapshot by its report, none before the first', async () => {
    expect(await newestReport(repo)).toBeUndefined();
    await save(report('aaaaaaa', '2026-10-10T10:00:00.000Z', 'Old home'));
    await save(report('bbbbbbb', '2026-10-11T10:00:00.000Z', 'Home'));
    expect((await newestReport(repo))?.commit).toBe('bbbbbbb');
  });
});
