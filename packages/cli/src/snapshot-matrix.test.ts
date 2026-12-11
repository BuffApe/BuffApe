import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { FRAME_SIZES, type Scene } from '@buffcore/config';
import { PSEUDO_LOCALES } from '@buffcore/i18n';
import { themes } from '@buffcore/tokens';
import { afterEach, describe, expect, it } from 'vitest';
import type { SnapshotReport } from './commands/prototype/report.ts';
import type { Run } from './commands/prototype/scene.ts';
import { sha256 } from './commands/prototype/snapshot-hashes.ts';
import {
  catalogLanguage,
  changedFiles,
  floorLanguages,
  languagesByScene,
} from './commands/prototype/snapshot-languages.ts';
import {
  chooseMatrix,
  covers,
  drawnLooks,
  floorLocales,
  fullLocales,
  leftOut,
  meetsFloor,
  runLocales,
} from './commands/prototype/snapshot-matrix.ts';
import { sceneCandidates } from './commands/prototype/snapshot-scene-inputs.ts';

// The playground: no theme of its own, so the starters; English and Spanish, and both pseudo-locales.
const run = {
  looks: [themes.neutral, themes.soft],
  product: 'neutral',
  locales: ['en', 'es', ...PSEUDO_LOCALES],
};
const names = (looks: ReturnType<typeof drawnLooks>) =>
  looks.map(({ theme, mode, locale }) => `${theme.key}.${mode}.${locale}`);

describe('the looks a run draws', () => {
  it('draws exactly the floor by default: the product theme, light and dark, its first language and en-XA', () => {
    expect(names(drawnLooks({ ...run, matrix: 'floor' }))).toEqual([
      'neutral.light.en',
      'neutral.light.en-XA',
      'neutral.dark.en',
      'neutral.dark.en-XA',
    ]);
  });

  // Nine languages, Japanese among them: 20 looks a scene before (9 + en-XA, light and dark).
  const nine = ['en', 'es', 'fr', 'pt', 'tr', 'ru', 'ja', 'ko', 'zh'];
  const many = { ...run, locales: runLocales(nine) };

  it("draws a 9-language product's floor in its first language, en-XA and en-XC: 6 looks, not 20", () => {
    expect(runLocales(nine)).toEqual([...nine, 'en-XA', 'ar-XB', 'en-XC']);
    expect(names(drawnLooks({ ...many, matrix: 'floor' }, 'a'))).toEqual([
      'neutral.light.en',
      'neutral.light.en-XA',
      'neutral.light.en-XC',
      'neutral.dark.en',
      'neutral.dark.en-XA',
      'neutral.dark.en-XC',
    ]);
  });

  it('adds a language whose catalog changed, for the scenes it reaches only', () => {
    const files = new Map([
      ['people', new Set(['/p/admin/src/i18n/people.ru.json', '/p/admin/src/People.tsx'])],
      ['tasks', new Set(['/p/admin/src/Tasks.tsx'])],
    ]);
    const changed = ['/p/admin/src/i18n/people.ru.json', '/p/admin/src/Tasks.tsx'];
    const changedLocales = languagesByScene(
      [{ key: 'people' }, { key: 'tasks' }],
      nine,
      changed,
      (key) => files.get(key),
    );
    expect(changedLocales).toEqual(new Map([['people', new Set(['ru'])]]));
    const floor = { ...many, matrix: 'floor' as const, changedLocales };
    expect(names(drawnLooks(floor, 'people'))).toEqual([
      'neutral.light.en',
      'neutral.light.ru',
      'neutral.light.en-XA',
      'neutral.light.en-XC',
      'neutral.dark.en',
      'neutral.dark.ru',
      'neutral.dark.en-XA',
      'neutral.dark.en-XC',
    ]);
    expect(drawnLooks(floor, 'tasks')).toHaveLength(6);
    // A catalog no scene is known to load, a scene whose files aren't known, or Git unable to say:
    // the language is drawn everywhere.
    const elsewhere = ['/p/admin/src/i18n/ru.json'];
    expect(languagesByScene([{ key: 'tasks' }], nine, elsewhere, (key) => files.get(key))).toEqual(
      new Map([['tasks', new Set(['ru'])]]),
    );
    expect(languagesByScene([{ key: 'x' }], nine, changed, () => undefined)).toEqual(
      new Map([['x', new Set(['ru'])]]),
    );
    expect(languagesByScene([{ key: 'x' }], ['en', 'ru'], undefined, () => undefined)).toEqual(
      new Map([['x', new Set(['ru'])]]),
    );
    // No checkout or no last report to compare against: every language, known files or not.
    const all = new Set(nine.slice(1));
    const known = { files: (key: string) => files.get(key) };
    expect(floorLanguages([{ key: 'people' }], nine, undefined, 'abc1234', known)).toEqual(
      new Map([['people', all]]),
    );
    expect(floorLanguages([{ key: 'people' }], nine, '/p', undefined, known)).toEqual(
      new Map([['people', all]]),
    );
    // The first language's catalog adds nothing: the floor draws it already.
    expect(languagesByScene([{ key: 'x' }], nine, ['/p/en.ts'], () => undefined).size).toBe(0);
  });

  it('draws every theme and mode with --full, in a sample of the languages', () => {
    const full = drawnLooks({ ...many, matrix: 'full' }, 'a');
    const neutral = full.filter(({ theme, mode }) => theme.key === 'neutral' && mode === 'light');
    expect(neutral.map(({ locale }) => locale)).toEqual(fullLocales(many.locales));
    expect(full).toHaveLength(
      run.looks.reduce((n, theme) => n + Object.keys(theme.color).length, 0) * 6,
    );
  });

  it('lists the files changed since the last report with Git, committed, unsaved and new', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ape-languages-'));
    try {
      const git = (...args: string[]) =>
        execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir });
      const i18n = join(dir, 'admin', 'i18n');
      mkdirSync(i18n, { recursive: true });
      for (const name of ['ru.json', 'es.json', 'ja.json']) writeFileSync(join(i18n, name), '{}');
      git('init', '-q');
      git('add', '.');
      git('commit', '-qm', 'one');
      const base = git('rev-parse', 'HEAD').toString().trim();
      writeFileSync(join(i18n, 'es.json'), '{"a":"b"}');
      git('commit', '-qam', 'two');
      writeFileSync(join(i18n, 'ru.json'), '{"a":"b"}');
      writeFileSync(join(i18n, 'people.ko.json'), '{}');
      const files = changedFiles(join(dir, 'admin'), base)?.sort();
      expect(files).toEqual(
        ['es.json', 'people.ko.json', 'ru.json'].map((name) => resolve(i18n, name)),
      );
      expect(changedFiles(dir, 'f'.repeat(40))).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('names the language a catalog file holds, among the product’s', () => {
    expect(catalogLanguage('/a/i18n/ru.json', nine)).toBe('ru');
    expect(catalogLanguage('/a/i18n/people.ru.json', nine)).toBe('ru');
    expect(catalogLanguage('/a/i18n/lang/ru.ts', nine)).toBe('ru');
    expect(catalogLanguage('/a/i18n/pt-BR.json', ['en', 'pt-BR'])).toBe('pt-BR');
    expect(catalogLanguage('/a/i18n/de.json', nine)).toBeUndefined();
    expect(catalogLanguage('/a/src/index.ts', nine)).toBeUndefined();
  });

  it('draws every theme, mode and pseudo-locale with the full matrix (and when none is named)', () => {
    const every = run.looks.flatMap((theme) =>
      Object.keys(theme.color).flatMap((mode) =>
        run.locales.map((locale) => `${theme.key}.${mode}.${locale}`),
      ),
    );
    expect(every).toContain('soft.contrast.ar-XB');
    expect(names(drawnLooks({ ...run, matrix: 'full' }))).toEqual(every);
    expect(names(drawnLooks(run))).toEqual(every);
  });

  it('gives a product with a right-to-left language ar-XB in its floor, and a CJK one en-XC', () => {
    expect(floorLocales(['en', 'ar', ...PSEUDO_LOCALES])).toEqual(['en', 'en-XA', 'ar-XB']);
    expect(floorLocales(['en', 'es', ...PSEUDO_LOCALES])).toEqual(['en', 'en-XA']);
    expect(floorLocales(['es', 'ko'])).toEqual(['es', 'en-XA', 'en-XC']);
  });
});

describe('when the full matrix runs', () => {
  it('runs with the switch, when the shared inputs changed or are unknown, and otherwise not', () => {
    expect(chooseMatrix(true, 'a', { fullInputs: 'a' })).toEqual({
      matrix: 'full',
      reason: 'switch',
    });
    expect(chooseMatrix(false, 'b', { fullInputs: 'a' })).toEqual({
      matrix: 'full',
      reason: 'shared',
    });
    expect(chooseMatrix(false, 'a', undefined).matrix).toBe('full');
    expect(chooseMatrix(false, undefined, { fullInputs: 'a' }).matrix).toBe('full');
    expect(chooseMatrix(false, 'a', { fullInputs: 'a' })).toEqual({
      matrix: 'floor',
      reason: 'floor',
    });
  });

  let root: string | undefined;
  afterEach(() => root && rmSync(root, { recursive: true, force: true }));

  it('sees a design/ or theme change as a shared input, and a scene view change as not one', async () => {
    root = mkdtempSync(join(tmpdir(), 'ape-matrix-'));
    mkdirSync(join(root, 'design'));
    const scene = { key: 'a', title: 'A', surface: 'admin', frame: 'desktop', view: 'A' } as Scene;
    const deps = { digest: async (file: string) => sha256(readFileSync(file)) };
    const parts = async (view: string, product = 'neutral') => {
      const candidates = sceneCandidates(
        root as string,
        [scene],
        { ...run, product, frames: FRAME_SIZES } as unknown as Run,
        deps as never,
      );
      const graph = { topology: [], files: [], setup: [['shell.tsx', 'x']], view: () => [[view]] };
      await candidates.compare(
        new Map([['admin', { graph, settings: {}, pageAssets: [] }]]) as never,
        'shared',
      );
      return candidates.parts;
    };
    writeFileSync(join(root, 'design', 'DESIGN.md'), 'one');
    const before = await parts('view-1');
    expect(before).toMatch(/^[a-f0-9]{64}$/);
    expect(await parts('view-2')).toBe(before);
    expect(await parts('view-1', 'soft')).not.toBe(before);
    writeFileSync(join(root, 'design', 'DESIGN.md'), 'two');
    expect(await parts('view-1')).not.toBe(before);
  });
});

describe('what a version accepts', () => {
  type Shot = SnapshotReport['scenes'][number];
  const shots = (...looks: string[]) =>
    Object.fromEntries(looks.map((look) => [look, `c/${look}`]));
  const floor = shots('neutral', 'neutral.dark');
  const full = shots('neutral', 'soft', 'neutral.dark');
  const scene = (screenshots: Record<string, string>, extra: Partial<Shot> = {}) =>
    ({ key: 'a', title: 'A', surface: 'admin', frame: 'desktop', screenshots, ...extra }) as Shot;
  const report = (matrix: SnapshotReport['matrix'], ...scenes: Shot[]) => ({
    ...(matrix ? { matrix } : {}),
    themes: ['neutral', 'soft'],
    locales: ['en', 'es', ...PSEUDO_LOCALES],
    scenes,
  });

  it('accepts a floor report and a full one, judged on the looks each scene was drawn in', () => {
    const reused = scene(full, { reusedFrom: 'abc1234' });
    expect(meetsFloor(report('floor', scene(floor, { matrix: 'floor' }), reused))).toBe(true);
    expect(meetsFloor(report('full', scene(full)))).toBe(true);
    expect(meetsFloor(report(undefined, scene(full)))).toBe(true);
  });

  it('records a floor scene whose selector picked soft.light.en, with its own extra photo only', () => {
    const picked = {
      matrix: 'floor' as const,
      extraLooks: ['soft.light.en', 'neutral.contrast.en'],
    };
    const withPick = shots('neutral', 'neutral.dark', 'soft');
    expect(meetsFloor(report('floor', scene(withPick, picked)))).toBe(true);
    // A photo no pick names, or a pick on another scene, still counts as off the floor.
    expect(meetsFloor(report('floor', scene(withPick, { matrix: 'floor' })))).toBe(false);
    expect(meetsFloor(report('floor', scene(shots('neutral', 'soft'), picked)))).toBe(false);
  });

  it('refuses a scene whose pictures are fewer than its matrix needs, whatever its label says', () => {
    expect(meetsFloor(report('floor', scene(shots('neutral'), { matrix: 'floor' })))).toBe(false);
    expect(meetsFloor(report('full', scene(floor)))).toBe(false);
    expect(meetsFloor(report(undefined, scene(floor, { matrix: 'floor' })))).toBe(false);
    const below = 'single' as unknown as 'floor';
    expect(meetsFloor(report('floor', scene(floor, { matrix: below })))).toBe(false);
    expect(meetsFloor(report(below, scene(full)))).toBe(false);
  });

  it('refuses a full report holding a floor scene, drawn or reused, as reuse does', () => {
    expect(meetsFloor(report('full', scene(floor, { matrix: 'floor' })))).toBe(false);
    const reused = scene(floor, { matrix: 'floor', reusedFrom: 'abc1234' });
    expect(meetsFloor(report('full', reused))).toBe(false);
  });

  it('refuses a report whose languages lack the floor pseudo-locale', () => {
    const r = { ...report('floor', scene(floor, { matrix: 'floor' })), locales: ['en', 'es'] };
    expect(meetsFloor(r)).toBe(false);
  });

  it('reuses a full scene in any run, and a floor scene only in a floor run', () => {
    expect(covers(undefined, 'full')).toBe(true);
    expect(covers('full', 'floor')).toBe(true);
    expect(covers('floor', 'floor')).toBe(true);
    expect(covers('floor', 'full')).toBe(false);
    expect(covers('floor', undefined)).toBe(false);
  });
});

describe('a full run’s languages', () => {
  const nine = ['en', 'es', 'fr', 'pt', 'tr', 'ru', 'ja', 'ko', 'zh'];
  const many = { ...run, locales: runLocales(nine), matrix: 'full' as const };
  const drawn = (commit: string, changedLocales?: Map<string, Set<string>>) => [
    ...new Set(drawnLooks({ ...many, commit, changedLocales }, 'a').map((l) => l.locale)),
  ];

  it('is the first, the pseudo-locales and two more picked by the commit, never all nine', () => {
    expect(drawn('0000000')).toEqual(['en', 'es', 'fr', 'en-XA', 'ar-XB', 'en-XC']);
    expect(drawn('0000007')).toEqual(['en', 'es', 'zh', 'en-XA', 'ar-XB', 'en-XC']);
  });

  it('draws every language over enough commits', () => {
    const seen = new Set(
      Array.from({ length: 8 }, (_, i) => fullLocales(many.locales, `000000${i}`)).flat(),
    );
    expect(seen).toEqual(new Set(many.locales));
  });

  it('keeps every language of a product with three or fewer', () => {
    const three = runLocales(['en', 'es', 'fr']);
    expect(fullLocales(three, 'abc1234')).toEqual(three);
    expect(fullLocales(runLocales(['en']), 'abc1234')).toEqual(runLocales(['en']));
  });

  it('adds a changed language in the product theme’s light and dark only', () => {
    const changed = new Map([['a', new Set(['ru'])]]);
    const looks = drawnLooks({ ...many, commit: '0000000', changedLocales: changed }, 'a');
    expect(names(looks).filter((name) => name.endsWith('.ru'))).toEqual([
      'neutral.light.ru',
      'neutral.dark.ru',
    ]);
  });

  it('is named on each scene that left a language out', () => {
    expect(leftOut({ ...many, commit: '0000000' }, 'a')).toEqual({
      languagesNotDrawn: ['pt', 'tr', 'ru', 'ja', 'ko', 'zh'],
    });
    expect(leftOut({ ...many, matrix: 'floor' }, 'a')).toEqual({});
    expect(leftOut(run, 'a')).toEqual({});
  });
});
