import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defaultMergeTools } from './commands/change-merge.ts';
import { approveVersion, readVersions, recordVersion } from './commands/prototype/versions.ts';
import { readAutoChoices } from './commands/ui/autopilot-records.ts';
import { brandFingerprint, readBrandApproval, signBrand } from './commands/ui/brand-approval.ts';
import { brandApproval, prototypeApproval } from './commands/ui/loop-approve.ts';
import { releaseApproval, releaseHolds } from './commands/ui/release-approval.ts';
import { workFacts } from './commands/ui/worktrees.ts';
import {
  clearProducts,
  commit,
  fixtureEngine,
  git,
  product,
  put,
} from './test/autopilot-fixture.ts';
import { snapshotStudio } from './test/autopilot-snapshot.ts';
import { brandDesign } from './test/brand-fixture.ts';

// S4: the approver turn is its own tests' (ai-approval.test.ts); here it approves.
vi.mock('./commands/ui/autopilot-ai-approve.ts', () => ({
  aiApprove: async () => ({
    agent: 'claude',
    ai: { model: 'sonnet-5.5', reason: 'Looks finished.' },
  }),
}));

const engines: ReturnType<typeof fixtureEngine>[] = [];
beforeEach(() => vi.stubEnv('LC_ALL', 'en'));
const studios: ReturnType<typeof snapshotStudio>[] = [];
const open = (root: string) => {
  const f = fixtureEngine(root);
  engines.push(f);
  studios.push(snapshotStudio(root));
  return f;
};
afterEach(async () => {
  for (const f of engines.splice(0)) await f.engine.shutdown();
  for (const studio of studios.splice(0)) studio.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(clearProducts);

async function prototype(root: string) {
  const source = git(root, 'rev-parse', 'HEAD');
  const folder = `prototype/snapshots/${source}`;
  put(
    root,
    `${folder}/report.json`,
    JSON.stringify({
      commit: source,
      createdAt: '2026-11-06T12:00:00.000Z',
      dirty: false,
      design: brandDesign,
      scenes: [{ key: 'home', screenshots: { light: 'home.png' } }],
      problems: [],
    }),
  );
  put(root, `${folder}/data.json`, '{"records":[],"relationships":[]}');
}
const change =
  '---\nid: C-001\ntitle: Notes\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nNotes.\n';

it('runs the fixture loop, saves every step, merges only after its checks, and still refuses an agent release', async () => {
  const root = product();
  const f = open(root);
  const before = git(root, 'rev-parse', 'HEAD');
  await f.turn({ work: 'loop', page: 'brief' }, () =>
    put(root, 'plan/brief.md', '# Brief\n## The idea\nA notes app.\n## Who\nFounders.\n'),
  );
  expect(git(root, 'show', 'HEAD:plan/brief.md')).toContain('Founders');
  await f.turn({ work: 'loop', page: 'plan' }, () => {
    put(root, 'plan/roadmap.md', '## First\n- C-001 Notes\n');
    put(root, 'plan/changes/C-001-notes.md', change);
  });
  await f.turn({ work: 'design', page: 'brand' }, () => {});
  expect(readBrandApproval(root)?.signatures[0]).toMatchObject({
    by: 'person@example.test',
    agent: 'claude',
    fingerprint: await brandFingerprint(root, 'neutral'),
  });
  await f.turn({ work: 'loop', page: 'journeys' }, () =>
    put(
      root,
      'plan/journeys.md',
      '| Journey | Actor | Where | Steps |\n|---|---|---|---|\n| Write | Owner | app | Open → Save |\n',
    ),
  );
  put(root, 'apps/app/src/app/index.tsx', 'export default function Home() {}');
  put(root, 'apps/app/src/app/settings.tsx', 'export default function Settings() {}');
  commit(root);
  await f.turn({ work: 'planning', page: 'structure' }, () => {
    put(
      root,
      'plan/structure.md',
      readFileSync(new URL('../templates/product/plan/structure.md', import.meta.url), 'utf8'),
    );
  });
  await f.turn({ work: 'design', page: 'prototype', change: 'C-001' }, () => prototype(root));
  expect(readVersions(root, 'C-001').approved?.approval.signatures[0]).toMatchObject({
    by: 'person@example.test',
    agent: 'claude',
  });
  expect(git(root, 'status', '--porcelain')).toBe('');
  expect(readAutoChoices(root)?.map((item) => item.step)).toEqual([
    'brief',
    'plan',
    'brand',
    'journeys',
    'structure',
    'prototype',
  ]);
  expect(git(root, 'rev-parse', 'HEAD')).not.toBe(before);
  const tree = join(root, '.ape/worktrees/C-001');
  git(root, 'worktree', 'add', '-qb', 'change/C-001-notes', tree);
  put(tree, 'feature.txt', 'built\n');
  commit(tree);
  const checks = vi.spyOn(defaultMergeTools, 'check').mockResolvedValue(true);
  await f.turn({ work: 'coding', page: 'work', change: 'C-001' }, () => {});
  expect(checks).toHaveBeenCalledTimes(2);
  const chosen = readAutoChoices(root)?.at(-1);
  expect(chosen).toMatchObject({
    step: 'merge',
    agent: 'claude',
    by: 'person@example.test',
    commit: git(root, 'rev-parse', 'HEAD'),
  });
  expect(chosen?.revert).toBe(`git revert -m 1 ${chosen?.commit}`);
  expect((await workFacts(root))?.autopilot?.at(-1)).toEqual(chosen);
  put(
    root,
    '.git/ape-release-approval.json',
    JSON.stringify({
      kind: 'release',
      signatures: [
        {
          by: 'person@example.test',
          agent: 'claude',
          at: new Date().toISOString(),
          commit: chosen?.commit,
          fingerprint: chosen?.commit,
        },
      ],
    }),
  );
  expect(releaseHolds(root)).toBe(false);
  expect(releaseApproval(root).status).toBe(409);
}, 60_000);

it('asks a hosted sender lacking approve:brand and never signs for another identity', async () => {
  const root = product();
  const f = open(root);
  const head = git(root, 'rev-parse', 'HEAD');
  const chat = await f.turn({ work: 'design', page: 'brand' }, () => {}, {
    hosted: true,
    identity: {
      viewer: {
        name: 'Reviewer',
        email: 'reviewer@example.test',
        role: 'reviewer',
        rights: ['build'],
      },
    },
  });
  expect(readBrandApproval(root)).toBeUndefined();
  expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
  expect(chat?.messages.at(-2)?.text).toContain('approve:brand');
});

it('uses a hosted sender’s own email, role rights and Git author for automatic saves', async () => {
  const root = product();
  const f = open(root);
  await f.turn({ work: 'design', page: 'brand' }, () => {}, {
    hosted: true,
    identity: {
      viewer: {
        name: 'Host Person',
        email: 'host@example.test',
        role: 'owner',
        rights: ['build', 'approve:brand'],
      },
    },
  });
  expect(readBrandApproval(root)?.signatures[0]).toMatchObject({
    by: 'host@example.test',
    agent: 'claude',
  });
  expect(git(root, 'log', '-1', '--format=%ae')).toBe('host@example.test');
}, 30_000);

it.each(['guide', 'review', 'lead'])('never presses a door at %s', async (level) => {
  const root = product(level);
  const f = open(root);
  const head = git(root, 'rev-parse', 'HEAD');
  await f.turn({ work: 'loop', page: 'brief' }, () =>
    put(root, 'plan/brief.md', '## Idea\nAnswered\n'),
  );
  expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
  expect(readAutoChoices(root)).toEqual([]);
});

it('asks on missing identity and does not turn a failed turn into a saved choice', async () => {
  const root = product();
  const f = open(root);
  const head = git(root, 'rev-parse', 'HEAD');
  const chat = await f.turn(
    { work: 'loop', page: 'brief' },
    () => put(root, 'plan/brief.md', '## Idea\nAnswered\n'),
    {},
  );
  expect(chat?.messages.map((m) => m.text).join()).toContain('person for this turn is unknown');
  await f.turn({ work: 'loop', page: 'brief' }, () => {}, undefined, true);
  expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
  expect(readAutoChoices(root)).toEqual([]);
});

it('lets the person replace only an agent choice; their own signature stays immutable', async () => {
  const root = product();
  await signBrand(
    root,
    'neutral',
    'person@example.test',
    git(root, 'rev-parse', 'HEAD'),
    undefined,
    'claude',
  );
  expect(readBrandApproval(root)?.signatures[0]?.agent).toBe('claude');
  expect((await brandApproval(root, 'soft')).status).toBe(201);
  expect(readBrandApproval(root)?.signatures[0]?.agent).toBeUndefined();
  const original = readFileSync(join(root, 'design/approval.json'), 'utf8');
  expect((await brandApproval(root, 'neutral')).status).toBe(409);
  expect(readFileSync(join(root, 'design/approval.json'), 'utf8')).toBe(original);
});

it('a person can replace an agent prototype approval, without changing a person’s approval rules', async () => {
  const root = product();
  put(root, 'plan/changes/C-001-notes.md', change);
  commit(root);
  // The full automatic loop is covered above; this test exercises replacing its signed artifact.
  await prototype(root);
  commit(root);
  await recordVersion(root, 'C-001', 'First draft');
  approveVersion(root, 'C-001', 1, 'person@example.test', new Date(), undefined, 'claude');
  expect(readVersions(root, 'C-001').approved?.approval.signatures[0]?.agent).toBe('claude');
  expect((await prototypeApproval(root, { change: 'C-001', version: 1 })).status).toBe(201);
  const file = join(root, 'prototype/versions/C-001.json');
  const original = readFileSync(file, 'utf8');
  expect((await prototypeApproval(root, { change: 'C-001', version: 1 })).status).toBe(409);
  expect(readFileSync(file, 'utf8')).toBe(original);
}, 30_000);

it('unknown prototype versions ask without a signature', async () => {
  const root = product();
  const f = open(root);
  const chat = await f.turn({ work: 'design', page: 'prototype' }, () => {});
  expect(chat?.messages.map((m) => m.text).join()).toContain('unknown');
  expect(existsSync(join(root, 'design/approval.json'))).toBe(false);
});

it('damaged committed levels ask without a signature', async () => {
  const root = product();
  const f = open(root);
  put(root, 'plan/agents.md', 'damaged');
  commit(root);
  put(root, 'plan/agents.md', '---\ndefault: claude\nlevel: auto\n---\n');
  await f.turn({ work: 'design', page: 'brand' }, () => {});
  expect(existsSync(join(root, 'design/approval.json'))).toBe(false);
});

it.each(['release', 'money', 'live'])(
  'never turns the %s page into an automatic door',
  async (page) => {
    const root = product();
    const f = open(root);
    const head = git(root, 'rev-parse', 'HEAD');
    const chat = await f.turn({ work: 'loop', page }, () => {});
    expect(chat?.messages.map((message) => message.text).join()).toContain('needs your OK');
    expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
    expect(readAutoChoices(root)).toEqual([]);
    expect(existsSync(join(root, '.git/ape-release-approval.json'))).toBe(false);
  },
);
