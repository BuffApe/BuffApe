import { existsSync, linkSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { studioStateSchema, type Viewer } from '@buffcore/contracts/workbench';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Grants } from './commands/extension/grants.ts';
import { readPlaces } from './commands/extension/places-approval.ts';
import * as safeGit from './commands/safe-git.ts';
import type { HostApproval } from './commands/ui/approval-authority.ts';
import type { HostSave } from './commands/ui/host-save.ts';
import type { Runner } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';
import { studioState } from './commands/ui/studio-state.ts';
import { cleanup, commit, config, git, grant, product, put } from './test/places-fixture.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
const servers: Server[] = [];
const change = 'C-012';
const branch = 'change/C-012-extension';
const otherBranch = 'change/C-014-another';
const person: Viewer = {
  name: 'Host Person',
  email: 'host@example.test',
  role: 'owner',
  rights: 'all',
  own: true,
};
const file = 'plan/places.json';
const introduced = {
  a: { ...grant('api.sign.example', 'files.sign.example'), reads: ['status', 'title'] },
  b: { ...grant('api.review.example'), package: '@example/b' },
};

beforeEach(() => vi.stubEnv('LC_ALL', 'en'));
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
  cleanup();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function plan(root: string, id: string, slug: string) {
  put(
    root,
    `plan/changes/${id}-${slug}.md`,
    `---\nid: ${id}\ntitle: Extension\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\n`,
  );
}

async function fixture({
  elsewhere,
  empty,
  viewer = person,
  approval,
  save,
  rule,
  hosted = true,
  extraConfig,
  inherited,
  initialRecord,
  sameTip,
  slug = 'extension',
  invalidHost,
}: {
  elsewhere?: boolean;
  empty?: boolean;
  viewer?: Viewer;
  approval?: HostApproval;
  save?: HostSave;
  rule?: string;
  hosted?: boolean;
  extraConfig?: string;
  inherited?: boolean;
  initialRecord?: boolean;
  sameTip?: boolean;
  slug?: string;
  invalidHost?: boolean;
} = {}) {
  const shared: Grants = inherited ? { inherited: grant('api.shared.example') } : {};
  const root = product(shared);
  git(root, 'branch', '-m', 'main');
  plan(root, change, slug);
  plan(root, 'C-014', 'another');
  if (rule) put(root, 'plan/approvals.md', `---\nplaces: ${rule}\n---\n`);
  if (initialRecord) put(root, file, '{"approvals":[]}\n');
  const main = commit(root);
  const tree = join(root, '.ape/worktrees', elsewhere ? 'elsewhere' : change);
  const checkedOut = `change/${change}-${slug}`;
  git(root, 'worktree', 'add', '-qb', checkedOut, tree);
  config(tree, {
    ...shared,
    ...(empty ? {} : introduced),
    ...(invalidHost ? { c: grant('bad host') } : {}),
  });
  if (extraConfig)
    put(
      tree,
      'buffcore.config.ts',
      `${extraConfig}\nexport default ${JSON.stringify({ extensions: { ...shared, ...introduced } })};\n`,
    );
  put(tree, 'extension.txt', 'Extension code');
  const tip = commit(tree);
  const other = join(root, '.ape/worktrees', 'C-014');
  git(root, 'worktree', 'add', '-qb', otherBranch, other, sameTip ? tip : main);
  const options = {
    product: 'Fixture',
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    runner: { cwd: root, all: () => ({}) } as unknown as Runner,
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  };
  const server = createUiServer({
    ...options,
    script: async () => '',
    approval,
    save,
    ...(hosted ? { signIn: async () => ({ viewer }) } : { token: 'the-persons-studio-token' }),
    routes: studioRoutes(
      root,
      studioState(root, options, async () => []),
    ),
  });
  servers.push(server);
  const origin = `http://127.0.0.1:${await listenLocal(server, 0)}`;
  const headers = {
    origin,
    'sec-fetch-site': 'same-origin',
    'x-ape-token': 'the-persons-studio-token',
  };
  const facts = async () => {
    const studio = await fetch(`${origin}/api/studio`, {
      headers,
      signal: AbortSignal.timeout(60_000),
    });
    return studioStateSchema
      .parse(await studio.json())
      .plan?.changes.find(({ id }) => id === change)?.places;
  };
  const call = (revision: string | undefined, extra?: Record<string, string>, id = change) =>
    fetch(`${origin}/api/approve`, {
      method: 'POST',
      signal: AbortSignal.timeout(60_000),
      headers: { ...headers, 'if-match': `"${revision}"`, ...extra },
      body: JSON.stringify({ kind: 'places', change: id }),
    });
  const untouched = () => {
    expect(git(root, 'rev-parse', 'main')).toBe(main);
    expect(git(root, 'rev-parse', otherBranch)).toBe(sameTip ? tip : main);
    for (const untouchedPath of [root, other]) {
      if (initialRecord)
        expect(readFileSync(join(untouchedPath, file), 'utf8')).toBe('{"approvals":[]}\n');
      else expect(existsSync(join(untouchedPath, file))).toBe(false);
    }
  };
  const refused = () => {
    untouched();
    expect(git(root, 'rev-parse', checkedOut)).toBe(tip);
    expect(existsSync(join(tree, file))).toBe(false);
  };
  return { root, tree, tip, facts, call, untouched, refused };
}

it.each([true, false])(
  'one person signs all new places on the planned branch (hosted %s)',
  async (hosted) => {
    const f = await fixture({
      hosted,
      rule: hosted
        ? '{ kind: one, of: ["role:owner"] }'
        : '{ kind: one, of: [person@example.test] }',
    });
    put(f.tree, 'staged.txt', 'Separate work');
    git(f.tree, 'add', 'staged.txt');
    const before = await f.facts();
    expect(before?.signerAllowed).toBe(true);
    expect(before?.grants).toEqual([
      {
        extension: 'a',
        package: '@example/a',
        host: 'api.sign.example',
        reads: ['status', 'title'],
        approved: false,
      },
      {
        extension: 'a',
        package: '@example/a',
        host: 'files.sign.example',
        reads: ['status', 'title'],
        approved: false,
      },
      {
        extension: 'b',
        package: '@example/b',
        host: 'api.review.example',
        reads: [],
        approved: false,
      },
    ]);
    const result = await f.call(before?.revision);
    expect(await result.json()).toMatchObject({ kind: 'places' });
    expect(result.status).toBe(200);
    expect(git(f.tree, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD')).toBe(file);
    expect(git(f.tree, 'diff', '--cached', '--name-only')).toBe('staged.txt');
    expect(git(f.tree, 'rev-parse', 'HEAD^')).toBe(f.tip);
    expect(readPlaces(f.tree).approvals.map(({ signatures }) => signatures[0])).toEqual(
      ['a@api.sign.example', 'a@files.sign.example', 'b@api.review.example'].map((fingerprint) => ({
        by: hosted ? person.email : 'person@example.test',
        ...(hosted ? { role: 'owner' } : {}),
        commit: f.tip,
        fingerprint,
        at: expect.any(String),
      })),
    );
    expect((await f.facts())?.grants.map(({ approved }) => approved)).toEqual([true, true, true]);
    const next = git(f.tree, 'rev-parse', 'HEAD');
    expect((await f.call(before?.revision)).status).toBe(409);
    expect(git(f.tree, 'rev-parse', 'HEAD')).toBe(next);
    f.untouched();
  },
);

it('refuses a delegated agent even if it has the right', async () => {
  const f = await fixture({ viewer: { ...person, own: false } });
  expect((await f.call((await f.facts())?.revision)).status).toBe(403);
  f.refused();
});

it('refuses a coding turn bearer even with a signed-in session', async () => {
  const f = await fixture();
  expect(
    (await f.call((await f.facts())?.revision, { authorization: `Bearer ape-${'a'.repeat(32)}` }))
      .status,
  ).toBe(403);
  f.refused();
});

it('refuses an MCP client even if it includes browser headers', async () => {
  const f = await fixture();
  expect(
    (
      await f.call((await f.facts())?.revision, {
        'mcp-protocol-version': '2025-11-25',
      })
    ).status,
  ).toBe(403);
  f.refused();
});

it('refuses a request without same-origin browser provenance', async () => {
  const f = await fixture();
  expect((await f.call((await f.facts())?.revision, { 'sec-fetch-site': 'none' })).status).toBe(
    403,
  );
  f.refused();
});

it('refuses a hosted answer carrying a coding signature', async () => {
  const approval: HostApproval = async ({ artifact, viewer }) => ({
    allowed: true,
    approval: {
      kind: 'places',
      signatures: [
        {
          by: viewer.email ?? viewer.name,
          agent: 'codex',
          at: new Date().toISOString(),
          commit: artifact.commit,
          fingerprint: artifact.fingerprint,
        },
      ],
    },
  });
  const f = await fixture({ approval });
  const result = await f.call((await f.facts())?.revision);
  expect(result.status).toBe(409);
  expect(await result.json()).toMatchObject({ code: 'approval_authority_invalid' });
  f.refused();
});

it('refuses a viewer without places approval rights', async () => {
  const f = await fixture({ viewer: { ...person, rights: ['approve:prototype'] } });
  expect((await f.call((await f.facts())?.revision)).status).toBe(403);
  f.refused();
});

it('refuses a viewer excluded by the places rule and reports the disabled state', async () => {
  const f = await fixture({
    viewer: { ...person, role: 'member' },
    rule: '{ kind: one, of: ["role:owner"] }',
  });
  const facts = await f.facts();
  expect(facts?.signerAllowed).toBe(false);
  expect((await f.call(facts?.revision)).status).toBe(403);
  f.refused();
});

it('does not let local Git identity claim a hosted role', async () => {
  const f = await fixture({ hosted: false, rule: '{ kind: one, of: ["role:owner"] }' });
  const facts = await f.facts();
  expect(facts?.signerAllowed).toBe(false);
  expect((await f.call(facts?.revision)).status).toBe(403);
  f.refused();
});

it('polls a branch without places without inspecting its checkout for approvals', async () => {
  const f = await fixture({ empty: true });
  const reads = vi.spyOn(safeGit, 'hostGit');
  expect(await f.facts()).toBeUndefined();
  expect(
    reads.mock.calls.some(
      ([cwd, args]) =>
        cwd === f.root &&
        args.includes(`refs/heads/${branch}`) &&
        args.includes('./buffcore.config.ts'),
    ),
  ).toBe(true);
  expect(reads.mock.calls.some(([cwd, args]) => cwd === f.tree && args[0] === 'symbolic-ref')).toBe(
    false,
  );
});

it('refuses a planned change that adds no places', async () => {
  const f = await fixture({ empty: true });
  expect(await f.facts()).toBeUndefined();
  const result = await f.call(undefined);
  expect(result.status).toBe(409);
  expect(await result.json()).toMatchObject({
    error: 'This change has no places waiting for approval.',
  });
  f.refused();
});

it('reads pending places from the branch record even when main declares the same place', async () => {
  const f = await fixture({ empty: true, inherited: true });
  const facts = await f.facts();
  expect(facts?.grants).toMatchObject([
    { extension: 'inherited', host: 'api.shared.example', approved: false },
  ]);
  expect((await f.call(facts?.revision)).status).toBe(200);
  f.untouched();
});

it('refuses a change absent from the plan', async () => {
  const f = await fixture();
  const result = await f.call((await f.facts())?.revision, {}, 'C-999');
  expect(result.status).toBe(409);
  expect(await result.json()).toMatchObject({ error: 'This change is not in the plan.' });
  f.refused();
});

it('refuses the planned branch checked out elsewhere and the wrong branch in its place', async () => {
  const f = await fixture({ elsewhere: true });
  git(
    f.root,
    'worktree',
    'add',
    '-qb',
    'change/C-012-wrong',
    join(f.root, '.ape/worktrees', change),
  );
  expect(await f.facts()).toBeUndefined();
  expect((await f.call(undefined)).status).toBe(409);
  f.refused();
});

it('refuses the only checkout for the change when its branch differs from the plan', async () => {
  const f = await fixture({ slug: 'wrong' });
  const revision = (await f.facts())?.revision;
  expect(revision).toBeDefined();
  renameSync(
    join(f.root, 'plan/changes/C-012-wrong.md'),
    join(f.root, 'plan/changes/C-012-extension.md'),
  );
  const result = await f.call(revision);
  expect(result.status).toBe(409);
  expect(await result.json()).toEqual({
    error: 'Open the planned branch in its own Studio worktree before approving places.',
  });
  f.refused();
});

it('refuses a stale card after new grants are committed', async () => {
  const f = await fixture();
  const before = await f.facts();
  config(f.tree, { ...introduced, c: grant('api.new.example') });
  const head = commit(f.tree);
  expect((await f.call(before?.revision)).status).toBe(409);
  expect(existsSync(join(f.tree, file))).toBe(false);
  expect(git(f.tree, 'rev-parse', 'HEAD')).toBe(head);
  f.untouched();
});

it('refuses the revision from another change even at the same commit', async () => {
  const f = await fixture({ sameTip: true });
  const facts = await f.facts();
  const result = await f.call(facts?.revision, {}, 'C-014');
  expect(result.status).toBe(409);
  expect(await result.json()).toMatchObject({
    error: 'The places have changed. Review the updated card before approving.',
  });
  f.refused();
});

it('reads the branch config as data without evaluating its top-level code', async () => {
  const f = await fixture({ extraConfig: "throw new Error('Unexpected branch import');" });
  expect((await f.facts())?.grants).toHaveLength(3);
  expect((await f.call((await f.facts())?.revision)).status).toBe(200);
  f.untouched();
});

const hostSignature: HostApproval = async ({ artifact, viewer }) => ({
  allowed: true,
  approval: {
    kind: 'places',
    signatures: [
      {
        by: viewer.email ?? viewer.name,
        at: new Date().toISOString(),
        commit: artifact.commit,
        fingerprint: artifact.fingerprint,
      },
    ],
  },
});

it('authorizes exactly the change record with the host and runs no worktree commit hook', async () => {
  const approval = vi.fn(hostSignature);
  const save = vi.fn<HostSave>(async () => ({ status: 'saved', receipt: 'fixture' }));
  const f = await fixture({ approval, save });
  put(f.tree, '.no-hooks/pre-commit', '#!/bin/sh\nexit 91\n');
  expect((await f.call((await f.facts())?.revision)).status).toBe(200);
  const calls = approval.mock.calls.filter(([input]) => input.action === 'approve');
  expect(calls.map(([input]) => input.artifact.commit)).toEqual([f.tip, f.tip, f.tip]);
  expect(save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      base: f.tip,
      step: 'places-approval',
      files: [{ path: file, hash: expect.stringMatching(/^[0-9a-f]{64}$/) }],
    }),
  );
  f.untouched();
});

it('writes nothing if the planned checkout switches branches while the host is deciding', async () => {
  let tree: string;
  let switched = false;
  const approval: HostApproval = (input) => {
    if (input.action === 'approve' && !switched) {
      switched = true;
      git(tree, 'checkout', '--detach');
    }
    return hostSignature(input);
  };
  const f = await fixture({ approval });
  tree = f.tree;
  expect((await f.call((await f.facts())?.revision)).status).toBe(409);
  expect(switched).toBe(true);
  f.refused();
});

it('records a partial signature, then a second eligible person completes the rule', async () => {
  const viewer = { ...person };
  const f = await fixture({
    viewer,
    rule: '{ kind: two, of: [host@example.test, other@example.test] }',
  });
  expect((await f.call((await f.facts())?.revision)).status).toBe(202);
  const partial = git(f.tree, 'rev-parse', 'HEAD');
  expect(readPlaces(f.tree).approvals).toHaveLength(3);
  const waiting = await f.facts();
  expect(waiting?.grants.every(({ approved }) => !approved)).toBe(true);
  expect((await f.call(waiting?.revision)).status).toBe(202);
  expect(git(f.tree, 'rev-parse', 'HEAD')).toBe(partial);
  viewer.email = 'other@example.test';
  expect((await f.call(waiting?.revision)).status).toBe(200);
  expect((await f.facts())?.grants.every(({ approved }) => approved)).toBe(true);
  f.untouched();
});

const retry = 'Approval could not be recorded. Try again.';

it.each(['index', 'HEAD'])(
  'refuses a locked %s with the generic approval refusal',
  async (name) => {
    const f = await fixture();
    const path = git(f.tree, 'rev-parse', '--path-format=absolute', '--git-path', name);
    writeFileSync(`${path}.lock`, 'terminal');
    const result = await f.call((await f.facts())?.revision);
    expect(result.status).toBe(409);
    expect(await result.json()).toEqual({ error: retry });
    expect(readFileSync(`${path}.lock`, 'utf8')).toBe('terminal');
    f.refused();
  },
);

it('keeps a Git timeout generic while rechecking the checkout', async () => {
  const f = await fixture();
  const revision = (await f.facts())?.revision;
  const run = safeGit.hostGit;
  let reads = 0;
  vi.spyOn(safeGit, 'hostGit').mockImplementation((cwd, args, options) => {
    if (cwd === f.tree && args[0] === 'symbolic-ref' && args.at(-1) === 'HEAD' && ++reads === 2)
      return Promise.reject(Object.assign(new Error('fixture timeout'), { code: 'ETIMEDOUT' }));
    return run(cwd, args, options);
  });
  const result = await f.call(revision);
  expect(result.status).toBe(409);
  expect(await result.json()).toEqual({ error: retry });
  expect(reads).toBe(2);
  f.refused();
});

it('uses the Spanish generic refusal for a host rejected by the record schema', async () => {
  vi.stubEnv('LC_ALL', 'es');
  const f = await fixture({ invalidHost: true });
  const result = await f.call((await f.facts())?.revision);
  expect(result.status).toBe(409);
  expect(await result.json()).toEqual({
    error: 'No se pudo registrar la aprobación. Inténtalo de nuevo.',
  });
  f.refused();
});

it('holds the checkout on its branch during CAS and replaces a hard-linked record atomically', async () => {
  const f = await fixture({ initialRecord: true });
  unlinkSync(join(f.tree, file));
  linkSync(join(f.root, file), join(f.tree, file));
  const gitBefore = safeGit.hostGit;
  let checked = false;
  vi.spyOn(safeGit, 'hostGit').mockImplementation((cwd, args, options) => {
    if (args[0] === 'update-ref' && args.includes(`refs/heads/${branch}`)) {
      expect(() => git(f.tree, 'symbolic-ref', 'HEAD', `refs/heads/${otherBranch}`)).toThrow();
      expect(readFileSync(join(f.tree, file), 'utf8')).toBe('{"approvals":[]}\n');
      checked = true;
    }
    return gitBefore(cwd, args, options);
  });
  expect((await f.call((await f.facts())?.revision)).status).toBe(200);
  expect(checked).toBe(true);
  expect(readPlaces(f.tree).approvals).toHaveLength(3);
  f.untouched();
});
