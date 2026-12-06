// Autopilot merges only the change its own turn ended: an outside change beside it is never merged.
import type { Server } from 'node:http';
import { join } from 'node:path';
import { type OutsideChange, type Viewer, workbenchApi } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { defaultMergeTools } from './commands/change-merge.ts';
import { chatRoutes } from './commands/ui/chat/routes.ts';
import { Runner } from './commands/ui/runner.ts';
import { createUiServer, type HostOutside, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';
import {
  clearProducts,
  commit,
  fixtureEngine,
  git,
  product,
  put,
} from './test/autopilot-fixture.ts';

vi.setConfig({ testTimeout: 120_000 });
type Act = NonNullable<NonNullable<HostOutside['changes']>['act']>;
const builder: Viewer = { name: 'Builder', role: 'builder', rights: 'all', own: true };
const servers: Server[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
  vi.restoreAllMocks();
});
afterAll(clearProducts);

it('runs an Autopilot coding turn to its merge with outside changes listed, and never calls act', async () => {
  const root = product('auto');
  put(
    root,
    'plan/changes/C-001-notes.md',
    '---\nid: C-001\ntitle: Notes\ntype: feature\nmilestone: First\ntouches: {}\nnoScreens: true\ndoneWhen: [pnpm test]\n---\nNotes.\n',
  );
  const main = commit(root);
  const tree = join(root, '.ape', 'worktrees', 'C-001');
  git(root, 'worktree', 'add', '-qb', 'change/C-001-notes', tree);
  put(tree, 'feature.txt', 'first commit\n');
  commit(tree);
  vi.spyOn(defaultMergeTools, 'check').mockResolvedValue(true);

  // The host lists a ready change, one with the same id as the studio's own among them.
  const listed: OutsideChange[] = [
    { id: 'PR-7', title: 'Outside fix', state: 'ready', checks: 'passed', summary: 'Ready.' },
    { id: 'C-001', title: 'Same id', state: 'ready', checks: 'passed', summary: 'Ready.' },
  ];
  const act = vi.fn<Act>(async () => ({ status: 'merged' }));
  const read = vi.fn(async () => ({ changes: listed }));
  const { engine, turn } = fixtureEngine(root);
  const stack = new Stack(root, { app: '', admin: '', api: '' });
  const server = createUiServer({
    product: 'Fixture',
    script: async () => '',
    stack,
    runner: new Runner(root),
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    outside: { changes: { source: 'Review', read, act } },
    signIn: async () => ({ viewer: builder, machine: { name: 'Seat', short: 'seat' } }),
    routes: [
      ...chatRoutes(engine),
      ...studioRoutes(root, async () => ({
        product: { name: 'Fixture', branch: 'main' },
        agents: { file: null, found: [] },
        stack: stack.info(),
        runs: {},
        seeds: [],
      })),
    ],
  });
  servers.push(server);
  const url = `http://127.0.0.1:${await listenLocal(server, 0)}`;
  try {
    const outside = await (
      await fetch(`${url}${workbenchApi.outside}`, { headers: { origin: url } })
    ).json();
    expect(outside.changes).toEqual({ source: 'Review', state: 'ok', changes: listed });
    await turn({ page: 'work', work: 'coding', change: 'C-001' }, () => {});
    // Autopilot merged its own change (the level's rule for an inside one) and nothing else.
    expect(git(root, 'rev-parse', 'main')).not.toBe(main);
    expect(git(root, 'merge-base', '--is-ancestor', git(tree, 'rev-parse', 'HEAD'), 'main')).toBe(
      '',
    );
    await fetch(`${url}${workbenchApi.outside}`, { headers: { origin: url } });
    expect(read).toHaveBeenCalledTimes(2);
    expect(act).not.toHaveBeenCalled();
  } finally {
    await engine.shutdown();
  }
});
