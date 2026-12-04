import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FRAME_SIZES, type Scene } from '@buffcore/config';
import { PSEUDO_LOCALES } from '@buffcore/i18n';
import { themes } from '@buffcore/tokens';
import { afterEach, describe, expect, it } from 'vitest';
import type { SnapshotReport } from './commands/prototype/report.ts';
import type { Run } from './commands/prototype/scene.ts';
import { sha256 } from './commands/prototype/snapshot-hashes.ts';
import {
  chooseMatrix,
  covers,
  drawnLooks,
  floorLocales,
  meetsFloor,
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
  it('draws exactly the floor by default: the product theme, light and dark, its languages and en-XA', () => {
    expect(names(drawnLooks({ ...run, matrix: 'floor' }))).toEqual([
      'neutral.light.en',
      'neutral.light.es',
      'neutral.light.en-XA',
      'neutral.dark.en',
      'neutral.dark.es',
      'neutral.dark.en-XA',
    ]);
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

  it('gives a product with a right-to-left language ar-XB in its floor, and only then', () => {
    expect(floorLocales(['ar', 'en', ...PSEUDO_LOCALES])).toEqual(['ar', 'en', 'en-XA', 'ar-XB']);
    expect(floorLocales(['en', 'es', ...PSEUDO_LOCALES])).toEqual(['en', 'es', 'en-XA']);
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
