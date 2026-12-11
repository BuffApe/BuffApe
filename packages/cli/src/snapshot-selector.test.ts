// The selector (S3c) with the fake agent: its picks are drawn and recorded with reasons, the second
// turn only adds, nothing goes below the floor, and every fallback leaves the floor alone with why.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Scene } from '@buffcore/config';
import type { AgentsFile } from '@buffcore/contracts/workbench';
import { PSEUDO_LOCALES } from '@buffcore/i18n';
import { themes } from '@buffcore/tokens';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Run } from './commands/prototype/scene.ts';
import { runSelector, type SelectorDeps } from './commands/prototype/selector.ts';
import type { SelectorInput } from './commands/prototype/selector-prompt.ts';
import { selectForRun } from './commands/prototype/selector-run.ts';
import type { SnapshotOptions } from './commands/prototype/snapshot.ts';
import { drawnLooks, lookName } from './commands/prototype/snapshot-matrix.ts';
import { answer, fakeAgent, type Launch } from './test/fresh-fixture.ts';
import { promptText } from './test/prompt-text.ts';

const base = {
  looks: [themes.neutral, themes.soft],
  product: 'neutral',
  locales: ['en', 'es', ...PSEUDO_LOCALES],
};
const floor = drawnLooks({ ...base, matrix: 'floor' }).map(lookName);
const looks = drawnLooks({ ...base, matrix: 'full' }).map(lookName);
const input: SelectorInput = {
  base: 'abc1234',
  diff: 'apps/admin/src/views/Tasks.tsx | 2 +-',
  scenes: [
    { key: 'admin.tasks', surface: 'admin', view: 'Tasks' },
    { key: 'app.home', surface: 'app', view: 'Home' },
  ],
  floor,
  looks,
  misses: [],
};
const settings = {
  default: 'claude',
  work: { validation: 'claude' },
  model: { validation: 'sonnet-5.5' },
  effort: { validation: 'high' },
} as unknown as AgentsFile;
const json = (picks: unknown[]) => JSON.stringify({ picks });

async function launched(launches: Launch[], count: number) {
  await vi.waitFor(() => expect(launches.length).toBeGreaterThanOrEqual(count));
  return launches[count - 1];
}
const deps = (start: SelectorDeps['start'], more: Partial<SelectorDeps> = {}): SelectorDeps => ({
  start,
  settings,
  env: {},
  stop: vi.fn(),
  ...more,
});

describe('the selector turns', () => {
  it('records both turns, their picks with reasons, and drops what is outside the list or the floor', async () => {
    const { start, launches } = fakeAgent();
    const done = runSelector('/product', input, deps(start));
    await answer(
      await launched(launches, 1),
      json([
        {
          scene: 'admin.tasks',
          look: 'soft.light.en',
          reason: 'The soft theme draws the task list.',
        },
        { scene: 'app.home', reason: 'Home imports the changed view.' },
        { scene: 'app.gone', reason: 'No such scene.' },
        { scene: 'admin.tasks', look: 'neutral.sepia.en', reason: 'No such look.' },
        { scene: 'admin.tasks', look: 'neutral.light.en', reason: 'Already in the floor.' },
      ]),
    );
    const second = await launched(launches, 2);
    // The second turn sees the first's kept picks, without their reasons.
    const prompt = promptText(second?.input ?? '');
    expect(prompt).toContain(
      '[{"scene":"admin.tasks","look":"soft.light.en"},{"scene":"app.home"}]',
    );
    expect(prompt).not.toContain('The soft theme draws');
    await answer(
      second,
      json([
        { scene: 'app.home', reason: 'Again.' },
        { scene: 'admin.tasks', look: 'neutral.contrast.en', reason: 'Contrast of the new badge.' },
      ]),
    );
    const record = await done;
    expect(record.skipped).toBeUndefined();
    expect(record.turns.map(({ model, effort, state }) => [model, effort, state])).toEqual([
      ['sonnet-5.5', 'high', 'done'],
      ['sonnet-5.5', 'high', 'done'],
    ]);
    expect(record.picks).toEqual([
      {
        scene: 'admin.tasks',
        look: 'soft.light.en',
        reason: 'The soft theme draws the task list.',
        turn: 1,
      },
      { scene: 'app.home', reason: 'Home imports the changed view.', turn: 1 },
      {
        scene: 'admin.tasks',
        look: 'neutral.contrast.en',
        reason: 'Contrast of the new badge.',
        turn: 2,
      },
    ]);
    expect(record.dropped).toEqual([
      { scene: 'app.gone', turn: 1, why: 'scene' },
      { scene: 'admin.tasks', look: 'neutral.sepia.en', turn: 1, why: 'look' },
      { scene: 'admin.tasks', look: 'neutral.light.en', turn: 1, why: 'floor' },
      { scene: 'app.home', turn: 2, why: 'repeat' },
    ]);
    expect(record.floor).toEqual(floor);
    // A fresh, read-only Claude turn each time: never a resume.
    for (const launch of launches) {
      expect(launch.args.slice(0, 2)).toEqual(['exec', 'claude']);
      expect(launch.args).toContain('dontAsk');
      expect(launch.args.join(' ')).not.toMatch(/--resume|--continue/);
    }
  });

  it('keeps the first turn when the second fails', async () => {
    const { start, launches } = fakeAgent();
    const done = runSelector('/product', input, deps(start));
    await answer(await launched(launches, 1), json([{ scene: 'app.home', reason: 'Imports it.' }]));
    await answer(await launched(launches, 2), 'not json', 1);
    const record = await done;
    expect(record.turns.map((turn) => turn.state)).toEqual(['done', 'failed']);
    expect(record.picks).toHaveLength(1);
  });

  it('runs Claude Code without plan/agents.md, as the critique does', async () => {
    const { start, launches } = fakeAgent();
    const done = runSelector('/product', input, deps(start, { settings: undefined }));
    await answer(await launched(launches, 1), json([]));
    await answer(await launched(launches, 2), json([]));
    expect((await done).turns.map((turn) => turn.state)).toEqual(['done', 'done']);
  });

  it('runs Codex’s own fresh read-only turns when Codex is set for validation', async () => {
    const { start, launches } = fakeAgent();
    const folder = mkdtempSync(join(tmpdir(), 'selector-codex-'));
    const codex = { settings: { ...settings, work: { validation: 'codex' } } as AgentsFile };
    const done = runSelector(folder, input, deps(start, codex));
    for (const count of [1, 2]) {
      const launch = await launched(launches, count);
      expect(launch?.args.slice(0, 3)).toEqual(['exec', 'codex', 'exec']);
      expect(launch?.args.join(' ')).toContain('-s read-only');
      expect(launch?.args).not.toContain('resume');
      await answer(launch, json([]));
    }
    const record = await done;
    expect(record.turns.map((turn) => [turn.agent, turn.state])).toEqual([
      ['codex', 'done'],
      ['codex', 'done'],
    ]);
    rmSync(folder, { recursive: true, force: true });
  });

  it('says the selector runs only with Claude Code or Codex when OpenCode is set', async () => {
    const { start } = fakeAgent();
    const opencode = { settings: { ...settings, work: { validation: 'opencode' } } as AgentsFile };
    const record = await runSelector('/product', input, deps(start, opencode));
    expect(record).toMatchObject({ skipped: 'agent-unsupported', agent: 'opencode', picks: [] });
    expect(start).not.toHaveBeenCalled();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const run = { ...base, matrix: 'floor', commit: 'abc1234' } as unknown as Run;
    const options = {
      scenes: { scenes: [] },
      dir: tmpdir(),
      commit: 'abc1234',
      selector: async () => record,
    };
    await selectForRun(options as unknown as SnapshotOptions, run);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('runs only with Claude Code or Codex (OpenCode is set'),
    );
    log.mockRestore();
  });

  it.each([
    ['CI', { env: { CI: 'true' } }, 'ci'],
    ['a test run', { env: { VITEST: 'true' } }, 'ci'],
    ['a host launcher', { env: { APE_HOST_LAUNCHED: '1' } }, 'host'],
  ])('draws the floor alone with %s, without a turn', async (_, more, why) => {
    const { start } = fakeAgent();
    const record = await runSelector('/product', input, deps(start, more));
    expect(record).toEqual({ skipped: why, turns: [], picks: [], dropped: [], floor });
    expect(start).not.toHaveBeenCalled();
  });

  it('draws the floor alone after a timeout, a failure, an answer out of shape or a launch that fails', async () => {
    const slow = fakeAgent();
    const stop = vi.fn();
    const timedOut = await runSelector(
      '/product',
      input,
      deps(slow.start, { seconds: 0.05, stop, stopWaitMs: 20 }),
    );
    expect([timedOut.skipped, timedOut.turns[0]?.state]).toEqual(['timeout', 'timeout']);
    expect(stop).toHaveBeenCalledWith(slow.launches[0]?.child, true);

    for (const [text, code, why] of [
      ['{"picks":[]}', 1, 'failed'],
      ['{"picks":[{"scene":"app.home"}]}', 0, 'shape'],
      ['{"picks":[],"remove":["neutral.dark.en"]}', 0, 'shape'],
    ] as const) {
      const { start, launches } = fakeAgent();
      const done = runSelector('/product', input, deps(start));
      await answer(await launched(launches, 1), text, code);
      const record = await done;
      expect([record.skipped, record.picks, launches.length]).toEqual([why, [], 1]);
    }
    const thrown = await runSelector(
      '/product',
      input,
      deps(() => {
        throw new Error('ENOENT');
      }),
    );
    expect(thrown.skipped).toBe('launch');
  });
});

it('removes a timed-out turn’s settings file even when its child never closes', async () => {
  const home = mkdtempSync(join(tmpdir(), 'selector-home-'));
  try {
    mkdirSync(join(home, '.claude'));
    writeFileSync(
      join(home, '.claude', 'settings.json'),
      JSON.stringify({ env: { FIXTURE: '1' } }),
    );
    const { start, launches } = fakeAgent();
    const record = await runSelector(
      '/product',
      input,
      deps(start, { home, seconds: 0.05, stopWaitMs: 20 }),
    );
    expect(record.skipped).toBe('timeout');
    const args = launches[0]?.args ?? [];
    const file = args[args.indexOf('--settings') + 1] ?? '';
    expect(file).toMatch(/settings.json$/);
    expect(existsSync(file)).toBe(false);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

describe('the selector in a run', () => {
  let dir: string;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const scenes = input.scenes.map((s) => ({
    ...s,
    title: s.key,
    frame: 'desktop',
    props: {},
  })) as unknown as Scene[];
  const options = (selector?: SnapshotOptions['selector']) => {
    dir = mkdtempSync(join(tmpdir(), 'selector-run-'));
    return {
      scenes: { scenes },
      dir,
      commit: 'abc1234',
      locales: base.locales,
      selector,
    } as unknown as SnapshotOptions;
  };
  const runOf = (matrix: 'floor' | 'full') =>
    ({ ...base, matrix, commit: 'abc1234' }) as unknown as Run;

  it('draws the picks on top of the floor and keeps the record for the report', async () => {
    const selector = vi.fn(async (_: string, given: SelectorInput) => ({
      turns: [],
      picks: [
        {
          scene: 'admin.tasks',
          look: 'soft.light.es',
          reason: 'Spanish in soft.',
          turn: 1 as const,
        },
        { scene: 'app.home', reason: 'Imports it.', turn: 2 as const },
      ],
      dropped: [],
      floor: [...given.floor],
    }));
    const run = runOf('floor');
    await selectForRun(options(selector), run);
    expect(selector.mock.calls[0]?.[1].scenes).toEqual(input.scenes);
    expect(run.selector?.picks).toHaveLength(2);
    expect([...(run.redraw ?? [])]).toEqual(['admin.tasks', 'app.home']);
    // The floor stays whole; the pick is added in the full matrix's order.
    const tasks = drawnLooks(run, 'admin.tasks').map(lookName);
    expect(tasks).toEqual(looks.filter((look) => floor.includes(look) || look === 'soft.light.es'));
    expect(drawnLooks(run, 'app.home').map(lookName)).toEqual(floor);
  });

  it('skips the selector for a full run and falls back to the floor when it throws', async () => {
    const selector = vi.fn();
    const full = runOf('full');
    await selectForRun(options(selector), full);
    expect(selector).not.toHaveBeenCalled();
    expect(full.selector?.skipped).toBe('full');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const run = runOf('floor');
    await selectForRun(options(vi.fn().mockRejectedValue(new Error('boom'))), run);
    expect(run.selector?.skipped).toBe('failed');
    expect(drawnLooks(run, 'admin.tasks').map(lookName)).toEqual(floor);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('the agent turn failed'));
    log.mockRestore();
  });
});
