// Learning without a person (S3c): a full run's problems in looks the last selector run didn't draw
// are written to the misses file, bounded, and the next selector turn is given them.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Scene } from '@buffcore/config';
import { themes } from '@buffcore/tokens';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SnapshotReport } from './commands/prototype/report.ts';
import type { Run } from './commands/prototype/scene.ts';
import {
  findMisses,
  MAX_MISSES,
  MISSES_FILE,
  readMisses,
  recordMisses,
} from './commands/prototype/selector-misses.ts';
import type { SelectorInput } from './commands/prototype/selector-prompt.ts';
import { selectForRun } from './commands/prototype/selector-run.ts';
import type { SnapshotOptions } from './commands/prototype/snapshot.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'selector-misses-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const last = {
  commit: 'aaa1111',
  selector: {
    turns: [],
    picks: [{ scene: 'admin.tasks', look: 'soft.light.en', reason: 'Soft.', turn: 1 }],
    dropped: [],
    floor: ['neutral.light.en', 'neutral.dark.en', 'neutral.light.en-XA', 'neutral.dark.en-XA'],
  },
} as unknown as SnapshotReport;
const problem = (scene: string, theme: string, mode?: string, locale?: string) => ({
  check: 'contrast' as const,
  scene,
  theme,
  ...(mode ? { mode } : {}),
  ...(locale ? { locale } : {}),
  detail: 'low contrast',
});
const full = (problems: SnapshotReport['problems']) =>
  ({ commit: 'bbb2222', matrix: 'full', problems, scenes: [] }) as unknown as SnapshotReport;

describe('the selector misses', () => {
  it('records a full run problem only in a look the last selector run did not draw', () => {
    const report = full([
      problem('admin.tasks', 'neutral', 'dark', 'en'), // the floor drew it
      problem('admin.tasks', 'soft', 'light', 'en'), // picked for this scene
      problem('app.home', 'soft', 'light', 'en'), // picked for another scene only: a miss
      problem('app.home', 'neutral', 'contrast', 'en'), // beyond the floor: a miss
      { check: 'theme', theme: 'soft', detail: 'a theme problem' } as never,
    ]);
    const misses = findMisses(report, last);
    expect(misses).toEqual([
      {
        report: 'bbb2222',
        scene: 'app.home',
        check: 'contrast',
        theme: 'soft',
        mode: 'light',
        locale: 'en',
      },
      {
        report: 'bbb2222',
        scene: 'app.home',
        check: 'contrast',
        theme: 'neutral',
        mode: 'contrast',
        locale: 'en',
      },
    ]);
    // No selector run before, or a floor report: nothing to learn.
    expect(findMisses(report, { commit: 'aaa1111' } as SnapshotReport)).toEqual([]);
    expect(findMisses({ ...report, matrix: 'floor' }, last)).toEqual([]);

    expect(recordMisses(dir, misses)).toBe(true);
    expect(recordMisses(dir, misses)).toBe(false); // once each
    expect(readMisses(dir)).toEqual(misses);
  });

  it('keeps only the latest misses', () => {
    const many = Array.from({ length: MAX_MISSES + 5 }, (_, i) => ({
      report: 'ccc3333',
      scene: `scene.${i}`,
      check: 'contrast',
      theme: 'soft',
    }));
    recordMisses(dir, many);
    const kept = JSON.parse(readFileSync(join(dir, MISSES_FILE), 'utf8')).misses;
    expect(kept).toHaveLength(MAX_MISSES);
    expect(kept.at(-1).scene).toBe(`scene.${MAX_MISSES + 4}`);
  });

  it('gives the latest misses to the next selector turn', async () => {
    const misses = [{ report: 'bbb2222', scene: 'app.home', check: 'contrast', theme: 'soft' }];
    recordMisses(dir, misses);
    const selector = vi.fn(async (_: string, input: SelectorInput) => ({
      turns: [],
      picks: [],
      dropped: [],
      floor: [...input.floor],
    }));
    const options = {
      scenes: { scenes: [{ key: 'app.home', surface: 'app', view: 'Home' }] as unknown as Scene[] },
      dir,
      commit: 'ddd4444',
      locales: ['en'],
      selector,
    } as unknown as SnapshotOptions;
    const run = { looks: [themes.neutral], product: 'neutral', locales: ['en'], matrix: 'floor' };
    await selectForRun(options, run as unknown as Run);
    expect(selector.mock.calls[0]?.[1].misses).toEqual(misses);
  });
});
