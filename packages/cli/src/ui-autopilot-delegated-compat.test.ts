import assert from 'node:assert/strict';
import type { IncomingMessage } from 'node:http';
import { afterAll, expect, it, vi } from 'vitest';
import { defaultMergeTools } from './commands/change-merge.ts';
import type { HostMerge } from './commands/ui/merge-authority.ts';
import { mergeRoutes } from './commands/ui/merge-route.ts';
import { clearProducts, fixtureEngine, git } from './test/autopilot-fixture.ts';
import { fixtureHost, mergeFixture } from './test/merge-authority-fixture.ts';

afterAll(clearProducts);

it('keeps the legacy delegated Autopilot candidate and permits an explicit Merge with the same hook', async () => {
  const f = mergeFixture();
  const { engine, turn } = fixtureEngine(f.root);
  vi.spyOn(defaultMergeTools, 'check').mockImplementation(f.check);
  let endedAtAsk: boolean | undefined;
  const host = vi.fn<HostMerge>(async (input) => {
    if (input.agent) {
      endedAtAsk = engine.store.all()[0]?.messages.some((entry) => entry.end);
      return { status: 'not_merged', code: 'fixture.manual' };
    }
    return fixtureHost(f.root)(input);
  });
  const person = { ...f.person(), merge: host };
  try {
    await turn({ page: 'work', change: 'C-001', work: 'validation' }, () => {}, person);
    expect(host).toHaveBeenCalledOnce();
    expect(endedAtAsk).toBe(false);
    expect(host.mock.calls[0]?.[0]).toMatchObject({ agent: 'claude', base: f.base, head: f.head });
    expect(git(f.root, 'rev-parse', 'main')).toBe(f.base);
    const route = mergeRoutes(f.root)[0];
    assert(route);
    expect(
      await route.handle({
        req: {} as IncomingMessage,
        params: {},
        body: async () => ({ change: 'C-001' }),
        ...person,
      }),
    ).toMatchObject({ status: 200, body: { ok: true } });
    expect(host).toHaveBeenCalledTimes(2);
    for (const [input] of host.mock.calls) {
      const keys = ['base', 'candidate', 'change', 'checks', 'head', 'publish', 'signal', 'viewer'];
      // Only Autopilot's call carries the settle claim (PM1); a person's Merge never does.
      if (input.agent) keys.unshift('agent', 'claim');
      keys.sort();
      expect(Object.keys(input).sort()).toEqual(keys);
      expect(git(f.root, 'show', '-s', '--format=%s', input.candidate)).toBe(
        `Merge commit '${f.head}' into HEAD`,
      );
    }
    expect(git(f.root, 'rev-parse', 'main')).toBe(host.mock.calls[1]?.[0].candidate);
  } finally {
    vi.restoreAllMocks();
    await engine.shutdown();
  }
}, 120_000);
