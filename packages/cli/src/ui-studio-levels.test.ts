import { afterAll, describe, expect, it } from 'vitest';
import { agentLevels, committedLevel, effectiveLevel } from './commands/agents-file.ts';
import { readableFields } from './commands/ui/access.ts';
import type { Runner } from './commands/ui/runner.ts';
import type { Stack } from './commands/ui/stack.ts';
import { studioAccess } from './commands/ui/studio-routes.ts';
import { studioState } from './commands/ui/studio-state.ts';
import { clearProducts, commit, git, product, put } from './test/autopilot-fixture.ts';

afterAll(clearProducts);

const settings = (level: string) => `---\ndefault: claude\nwork: {}\nlevel: ${level}\n---\n`;

/** The studio's state, read the way a poll reads it. */
function poll(root: string) {
  const options = {
    product: 'Fixture',
    stack: { info: () => ({ state: 'stopped', app: '', api: '', admin: '' }) } as unknown as Stack,
    runner: { all: () => ({}) } as unknown as Runner,
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  };
  return studioState(root, options, async () => [])();
}
const levels = async (root: string) => {
  const state = await poll(root);
  return [state.committedLevel, state.effectiveLevel, state.agents.file?.level];
};

describe("the studio's committed and effective levels", { timeout: 30_000 }, () => {
  it('serves what agents-file reports: main committed, then the level in effect', async () => {
    const root = product('auto');
    expect(await levels(root)).toEqual(['auto', 'auto', 'auto']);
    expect((await poll(root)).committedLevel).toBe(committedLevel(root));
    expect((await poll(root)).effectiveLevel).toBe(effectiveLevel(root));
  });

  it('serves a pending downgrade as lower than committed, and a pending upgrade as not granted', async () => {
    const root = product('auto');
    put(root, 'plan/agents.md', settings('lead'));
    expect(await levels(root)).toEqual(['auto', 'lead', 'lead']);
    const other = product('guide');
    put(other, 'plan/agents.md', settings('auto'));
    expect(await levels(other)).toEqual(['guide', 'guide', 'auto']);
  });

  it.each(['--soft', '--mixed'])(
    'follows main when its commit is reset (%s) while the working copy stays as saved',
    async (mode) => {
      const root = product('guide');
      put(root, 'plan/agents.md', settings('auto'));
      commit(root);
      expect(await levels(root)).toEqual(['auto', 'auto', 'auto']);
      git(root, 'reset', mode, 'HEAD~1');
      // The file still says auto; main says guide, so nothing more is granted.
      expect(await levels(root)).toEqual(['guide', 'guide', 'auto']);
    },
  );

  it('reads a damaged committed settings file as guide, as agents-file does, without a new failure', async () => {
    const root = product('auto');
    put(root, 'plan/agents.md', 'not settings');
    commit(root);
    // The working copy is readable again (the studio itself refuses an unreadable one).
    put(root, 'plan/agents.md', settings('auto'));
    expect(await levels(root)).toEqual(['guide', 'guide', 'auto']);
  });

  it('serves both levels only to a viewer who may read the agents settings', () => {
    const body = { product: 'x', agents: 1, committedLevel: 'auto', effectiveLevel: 'guide' };
    const viewer = (rights: string[]) =>
      ({ name: 'Rae', role: 'reviewer', rights }) as Parameters<typeof readableFields>[1];
    expect(Object.keys(readableFields(body, viewer(['read:runs']), studioAccess as never))).toEqual(
      ['product'],
    );
    expect(
      Object.keys(readableFields(body, viewer(['read:agents']), studioAccess as never)),
    ).toEqual(['product', 'agents', 'committedLevel', 'effectiveLevel']);
  });
});

describe('agentLevels, the one read both fields come from', { timeout: 60_000 }, () => {
  const LEVELS = ['auto', 'guide', 'review', 'lead'];

  it('answers what committedLevel and effectiveLevel answer, for every pair, without blocking', async () => {
    for (const committed of LEVELS)
      for (const working of LEVELS) {
        const root = product(committed);
        put(root, 'plan/agents.md', settings(working));
        // Neither copy names Never ask, so it is on at every level (a file left out counts as on).
        expect(await agentLevels(root)).toEqual({
          committed: committedLevel(root),
          effective: effectiveLevel(root),
          neverAsk: true,
        });
      }
    // The loop keeps turning while the read runs: no synchronous git call holds it. A counter on the
    // event loop's check phase moves at least once before the read ends, whatever the machine's load
    // (a timer against the read's own process exit raced under load).
    const root = product('auto');
    let turns = 0;
    let reading = true;
    const spin = () => {
      if (!reading) return;
      turns += 1;
      setImmediate(spin);
    };
    setImmediate(spin);
    await agentLevels(root);
    reading = false;
    expect(turns).toBeGreaterThan(0);
  });

  it('keeps the same safe fallbacks: a damaged draft or a damaged commit reads as guide', async () => {
    const root = product('auto');
    put(root, 'plan/agents.md', 'not settings');
    expect(await agentLevels(root)).toEqual({
      committed: 'auto',
      effective: 'guide',
      neverAsk: false,
    });
    expect(await agentLevels(root)).toEqual({
      committed: committedLevel(root),
      effective: effectiveLevel(root),
      neverAsk: false,
    });
    commit(root);
    put(root, 'plan/agents.md', settings('auto'));
    expect(await agentLevels(root)).toEqual({
      committed: 'guide',
      effective: 'guide',
      neverAsk: false,
    });
  });
});
