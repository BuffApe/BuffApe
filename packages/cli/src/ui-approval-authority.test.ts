import assert from 'node:assert/strict';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { join } from 'node:path';
import type { Approval } from '@buffcore/contracts/approvals';
import type { Viewer } from '@buffcore/contracts/workbench';
import { themes } from '@buffcore/tokens';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { readVersions, recordVersion } from './commands/prototype/versions.ts';
import { brandFingerprint, signBrand } from './commands/ui/brand-approval.ts';
import { brandApproval, prototypeApproval } from './commands/ui/loop-approve.ts';
import { releaseApproval, releaseHolds } from './commands/ui/release-approval.ts';
import {
  createUiServer,
  type HostApproval,
  listenLocal,
  Runner,
  Stack,
  studioRoutes,
  studioState,
  type UiServerOptions,
} from './commands/ui/server.ts';
import { writeSnapshotEvidence } from './commands/ui/snapshot-evidence.ts';
import { clearProducts, commit, git, product, put } from './test/autopilot-fixture.ts';
import { brandDesign, writeBrand } from './test/brand-fixture.ts';

const servers: Server[] = [];
const viewer = {
  name: 'Person',
  email: 'person@example.test',
  role: 'owner',
  rights: 'all',
  own: true,
} satisfies Viewer;
const projection: HostApproval = async ({ artifact, viewer: who, agent }) => ({
  allowed: true,
  approval: {
    kind: artifact.kind,
    signatures: [
      {
        by: who.email ?? who.name,
        at: '2026-11-07T12:00:00.000Z',
        commit: artifact.commit,
        fingerprint: artifact.fingerprint,
        ...(agent ? { agent } : {}),
      },
    ],
  },
});

async function fixture(approval?: HostApproval, root = product('guide'), afterState?: () => void) {
  const runner = new Runner(root, () => {
    throw new Error('unexpected child');
  });
  const run = vi.spyOn(runner, 'run').mockReturnValue(true);
  const options = {
    product: 'Fixture',
    script: async () => '',
    runner,
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  };
  const signIn = vi.fn(async (req) =>
    req.headers.authorization === 'denied'
      ? null
      : {
          viewer:
            req.headers.authorization === 'reader'
              ? { ...viewer, rights: [] }
              : { ...viewer, name: req.headers.authorization ?? viewer.name },
        },
  );
  const read = studioState(root, options, async () => []);
  const state: typeof read = afterState
    ? async (request) => {
        const result = await read(request);
        afterState();
        return result;
      }
    : read;
  const server = createUiServer({
    ...options,
    signIn,
    ...(approval ? { approval } : {}),
    routes: studioRoutes(root, state),
  });
  servers.push(server);
  const url = `http://127.0.0.1:${await listenLocal(server, 0)}`;
  const call = async (path: string, body?: unknown, authorization = 'Person') => {
    if (
      body &&
      typeof body === 'object' &&
      'kind' in body &&
      body.kind === 'brand' &&
      !('fingerprint' in body)
    ) {
      const direction = 'direction' in body && body.direction === 'soft' ? 'soft' : 'neutral';
      body = {
        ...body,
        fingerprint: await brandFingerprint(root, direction).catch(() => 'unavailable'),
      };
    }
    const response = await fetch(`${url}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { origin: url, authorization, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() };
  };
  return { root, options, call, run };
}

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
  vi.useRealTimers();
  vi.restoreAllMocks();
});
afterAll(clearProducts);

describe('host approval authority at real studio routes', () => {
  it('keeps a stored H1 brand at H2, then refuses a changed fingerprint', async () => {
    let stored: Approval | null = null;
    const authority = vi.fn<HostApproval>(async (input) => {
      if (input.action === 'check') return { allowed: true, approval: stored };
      const answer = await projection(input);
      stored = answer.allowed ? answer.approval : null;
      return answer;
    });
    const f = await fixture(authority);
    const h1 = git(f.root, 'rev-parse', 'HEAD');
    expect((await f.call('/api/approve', { kind: 'brand', direction: 'neutral' })).status).toBe(
      201,
    );
    expect((await f.call('/api/studio')).body.plan.brand).toEqual(stored);
    put(f.root, 'notes.txt', 'Unrelated work.');
    const h2 = commit(f.root);
    expect(h2).not.toBe(h1);
    const checked = (await f.call('/api/studio')).body.plan.brand;
    expect(checked).toEqual(stored);
    expect(checked?.signatures[0]?.commit).toBe(h1);
    expect(authority.mock.calls.at(-1)?.[0].artifact.commit).toBe(h2);
    const theme = structuredClone(themes.neutral);
    theme.color.light['brand-solid'] = '#145da0';
    writeBrand(f.root, 'neutral', theme);
    commit(f.root);
    expect((await f.call('/api/studio')).body.plan.brand).toBeNull();
    expect(existsSync(join(f.root, 'design/approval.json'))).toBe(false);
  }, 30_000);

  it.each(['non-ancestor', 'agent', 'rule', 'fingerprint'] as const)(
    'refuses a historical brand projection with %s',
    async (invalid) => {
      const root = product('guide');
      const h1 = git(root, 'rev-parse', 'HEAD');
      let stored: Approval | null = null;
      const authority: HostApproval = async (input) => {
        if (input.action === 'check') return { allowed: true, approval: stored };
        const answer = await projection(input);
        stored = answer.allowed ? answer.approval : null;
        return answer;
      };
      const f = await fixture(authority, root);
      expect((await f.call('/api/approve', { kind: 'brand', direction: 'neutral' })).status).toBe(
        201,
      );
      put(root, 'notes.txt', 'Unrelated work.');
      commit(root);
      assert(stored);
      const [signature] = (stored as Approval).signatures;
      assert(signature);
      if (invalid === 'non-ancestor')
        signature.commit = git(root, 'commit-tree', `${h1}^{tree}`, '-m', 'unrelated root');
      if (invalid === 'agent') signature.agent = 'claude';
      if (invalid === 'rule') (stored as Approval).rule = { kind: 'one', of: [viewer.email] };
      if (invalid === 'fingerprint') signature.fingerprint = 'neutral:other';
      expect((await f.call('/api/studio')).body.plan.brand).toBeNull();
    },
    30_000,
  );

  it.each(['agent', 'rule'] as const)(
    'preserves an exact-HEAD host brand with %s',
    async (variant) => {
      const authority: HostApproval = async (input) => {
        const answer = await projection(input);
        assert(answer.allowed && answer.approval);
        const [signature] = answer.approval.signatures;
        assert(signature);
        if (variant === 'agent') signature.agent = 'claude';
        else
          answer.approval.rule = { kind: 'two', of: ['first@example.test', 'second@example.test'] };
        return answer;
      };
      const f = await fixture(authority);
      const brand = (await f.call('/api/studio')).body.plan.brand;
      expect(brand?.kind).toBe('brand');
      if (variant === 'agent') expect(brand.signatures[0].agent).toBe('claude');
      else expect(brand.rule?.kind).toBe('two');
    },
  );

  it.each([64, 65])('bounds a host refusal code of %i characters', async (length) => {
    const code = 'r'.repeat(length);
    const f = await fixture(async () => ({ allowed: false, code }));
    const response = await f.call('/api/approve', { kind: 'release' });
    expect(response.status).toBe(409);
    expect(response.body.code).toBe(length === 64 ? code : 'approval_authority_invalid');
  });

  it('omits palette B approval when the response still shows palette A', async () => {
    const root = product('guide');
    const theme = structuredClone(themes.neutral);
    theme.color.light['brand-solid'] = '#a64b36';
    writeBrand(root, 'neutral', theme);
    commit(root);
    const shownFingerprint = await brandFingerprint(root, 'neutral');
    const authority = vi.fn(projection);
    const f = await fixture(authority, root, () => {
      theme.color.light['brand-solid'] = '#145da0';
      writeBrand(root, 'neutral', theme);
      commit(root);
    });
    const state = (await f.call('/api/studio')).body;
    expect(state.plan.themeFingerprint).toBe(shownFingerprint);
    expect(state.plan.themeColors['brand-solid']).toBe('#a64b36');
    expect(authority.mock.calls[0]?.[0].artifact.fingerprint).toBe(
      await brandFingerprint(root, 'neutral'),
    );
    expect(state.plan.brand).toBeNull();
  }, 30_000);

  it('revokes a hosted custom brand after a palette-only edit', async () => {
    const root = product('guide');
    const theme = structuredClone(themes.neutral);
    theme.color.light['brand-solid'] = '#a64b36';
    put(
      root,
      'design/theme.ts',
      "import { themes } from './palette.ts';\nexport const theme = themes.neutral;\n",
    );
    put(
      root,
      'design/palette.ts',
      `export const themes = { neutral: ${JSON.stringify(theme)} };\n`,
    );
    commit(root);
    let stored: Approval | null = null;
    const authority = vi.fn<HostApproval>(async (input) => {
      if (input.action === 'check') return { allowed: true, approval: stored };
      const answer = await projection(input);
      stored = answer.allowed ? answer.approval : null;
      return answer;
    });
    const f = await fixture(authority, root);
    expect((await f.call('/api/approve', { kind: 'brand', direction: 'neutral' })).status).toBe(
      201,
    );
    expect(authority.mock.calls[0]?.[0].artifact.fingerprint).toBe(
      await brandFingerprint(root, 'neutral'),
    );
    expect((await f.call('/api/studio')).body.plan.brand).toEqual(stored);
    expect(existsSync(join(root, 'design/approval.json'))).toBe(false);
    const head = git(root, 'rev-parse', 'HEAD');
    theme.color.light['brand-solid'] = '#145da0';
    put(
      root,
      'design/palette.ts',
      `export const themes = { neutral: ${JSON.stringify(theme)} };\n`,
    );
    expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
    expect((await f.call('/api/studio')).body.plan.brand).toBeNull();
  }, 30_000);

  it('refuses a host deploy despite a valid local release approval', async () => {
    const authority = vi.fn<HostApproval>(async () => ({ allowed: false, code: 'revoked' }));
    const f = await fixture(authority);
    expect(releaseApproval(f.root, viewer.email, viewer.role).status).toBe(201);
    expect(releaseHolds(f.root)).toBe(true);
    const file = join(f.root, '.git/ape-release-approval.json');
    const before = readFileSync(file);
    const response = await f.call('/api/run', {
      id: 'deploy:live',
      server: {
        destination: 'deploy@example.test',
        addressKind: 'domain',
        address: 'example.test',
      },
    });
    expect(response.status).toBe(409);
    expect(response.body.code).toBe('revoked');
    expect(authority).toHaveBeenCalledOnce();
    expect(authority.mock.calls[0]?.[0]).toMatchObject({
      action: 'check',
      artifact: { kind: 'release' },
    });
    expect(f.run).not.toHaveBeenCalled();
    expect(readFileSync(file)).toEqual(before);
  });

  it('starts a host-approved deploy without a local release signature', async () => {
    const authority = vi.fn(projection);
    const f = await fixture(authority);
    const file = join(f.root, '.git/ape-release-approval.json');
    expect(existsSync(file)).toBe(false);
    expect(releaseHolds(f.root)).toBe(false);
    const response = await f.call('/api/run', {
      id: 'deploy:live',
      server: {
        destination: 'deploy@example.test',
        addressKind: 'domain',
        address: 'example.test',
      },
    });
    expect(response.status).toBe(202);
    expect(authority).toHaveBeenCalledOnce();
    expect(f.run).toHaveBeenCalledOnce();
    expect(existsSync(file)).toBe(false);
  });

  it.each(['missing', 'failed', 'stale'] as const)(
    'keeps the Snapshot prerequisite for hosted release approval and deploy: %s',
    async (problem) => {
      const root = product('guide');
      put(root, 'prototype/scenes.ts', 'export default { scenes: [] };');
      const head = commit(root);
      if (problem !== 'missing')
        await writeSnapshotEvidence(root, {
          commit: problem === 'stale' ? 'a'.repeat(40) : head,
          result: problem === 'failed' ? 'failed' : 'passed',
          at: new Date().toISOString(),
        });
      const authority = vi.fn(projection);
      const f = await fixture(authority, root);
      expect((await f.call('/api/approve', { kind: 'release' })).status).toBe(409);
      expect(
        (
          await f.call('/api/run', {
            id: 'deploy:live',
            server: {
              destination: 'deploy@example.test',
              addressKind: 'domain',
              address: 'example.test',
            },
          })
        ).status,
      ).toBe(409);
      expect(authority).not.toHaveBeenCalled();
      expect(f.run).not.toHaveBeenCalled();
      expect(existsSync(join(root, '.git/ape-release-approval.json'))).toBe(false);
    },
    30_000,
  );

  it.each(['snapshot', 'head'] as const)(
    'refuses deploy when %s changes during the host release check',
    async (changed) => {
      const root = product('guide');
      put(root, 'prototype/scenes.ts', 'export default { scenes: [] };');
      const head = commit(root);
      await writeSnapshotEvidence(root, {
        commit: head,
        result: 'passed',
        at: new Date().toISOString(),
      });
      const authority = vi.fn<HostApproval>(async (input) => {
        if (changed === 'head') {
          put(root, 'feature.txt', 'new source');
          commit(root);
        } else {
          await writeSnapshotEvidence(root, {
            commit: head,
            result: 'failed',
            at: new Date().toISOString(),
          });
        }
        return projection(input);
      });
      const f = await fixture(authority, root);
      expect(
        (
          await f.call('/api/run', {
            id: 'deploy:live',
            server: {
              destination: 'deploy@example.test',
              addressKind: 'domain',
              address: 'example.test',
            },
          })
        ).status,
      ).toBe(409);
      expect(authority).toHaveBeenCalledOnce();
      expect(f.run).not.toHaveBeenCalled();
      expect(existsSync(join(root, '.git/ape-merge.lock'))).toBe(false);
    },
    30_000,
  );

  it('checks and deploys main from a change checkout with only host approval', async () => {
    const root = product('guide');
    put(root, 'prototype/scenes.ts', 'export default { scenes: [] };');
    const head = commit(root);
    await writeSnapshotEvidence(root, {
      commit: head,
      result: 'passed',
      at: new Date().toISOString(),
    });
    const tree = join(root, '.ape/change');
    git(root, 'worktree', 'add', '-qb', 'change/C-001-notes', tree);
    put(tree, 'feature.txt', 'change source');
    commit(tree);
    const authority = vi.fn(projection);
    const f = await fixture(authority, tree);
    expect(
      (
        await f.call('/api/run', {
          id: 'deploy:live',
          server: {
            destination: 'deploy@example.test',
            addressKind: 'domain',
            address: 'example.test',
          },
        })
      ).status,
    ).toBe(202);
    expect(authority).toHaveBeenCalledOnce();
    expect(authority.mock.calls[0]?.[0]).toMatchObject({
      artifact: { kind: 'release', commit: head, fingerprint: head },
    });
    expect(f.run).toHaveBeenCalledWith(
      'deploy:live',
      expect.objectContaining({ cwd: root }),
      expect.any(Function),
    );
    expect(existsSync(join(root, '.git/ape-release-approval.json'))).toBe(false);
  }, 30_000);

  it('keeps merge and deploy rights ahead of a permissive host authority', async () => {
    const authority = vi.fn(projection);
    const f = await fixture(authority);
    const head = git(f.root, 'rev-parse', 'main');
    expect((await f.call('/api/merge', { change: 'C-001' }, 'reader')).status).toBe(403);
    expect(
      (
        await f.call(
          '/api/run',
          {
            id: 'deploy:live',
            server: {
              destination: 'deploy@example.test',
              addressKind: 'domain',
              address: 'example.test',
            },
          },
          'reader',
        )
      ).status,
    ).toBe(403);
    expect(authority).not.toHaveBeenCalled();
    expect(f.run).not.toHaveBeenCalled();
    expect(git(f.root, 'rev-parse', 'main')).toBe(head);
  });

  it('requires hosted sign-in before accepting an authority', async () => {
    const f = await fixture();
    expect(() =>
      createUiServer({ ...f.options, approval: projection } as UiServerOptions),
    ).toThrow();
  });

  it('ignores local signatures and rules, never writes, and checks every display', async () => {
    const authority = vi.fn(projection);
    const f = await fixture(authority);
    await signBrand(f.root, 'neutral', viewer.email, git(f.root, 'rev-parse', 'HEAD'));
    const file = join(f.root, 'design/approval.json');
    const before = readFileSync(file);
    put(
      f.root,
      'plan/approvals.md',
      '---\nbrand: {kind: two, of: [other@example.test, third@example.test]}\n---\n',
    );
    commit(f.root);
    expect((await f.call('/api/approve', { kind: 'brand', direction: 'neutral' })).status).toBe(
      201,
    );
    expect(readFileSync(file)).toEqual(before);
    expect((await f.call('/api/studio')).body.plan.brand.signatures[0].by).toBe(viewer.email);
    authority.mockImplementation(async () => ({ allowed: false, code: 'revoked' }));
    expect((await f.call('/api/studio')).body.plan.brand).toBeNull();
    expect((await f.call('/api/approve', { kind: 'brand', direction: 'neutral' })).body.code).toBe(
      'revoked',
    );
    expect(readFileSync(file)).toEqual(before);
  }, 30_000);

  it('uses host records without local files and leaves pending unapproved', async () => {
    const authority = vi.fn(projection);
    const f = await fixture(authority);
    expect((await f.call('/api/studio')).body.plan.brand).toMatchObject({ kind: 'brand' });
    expect(existsSync(join(f.root, 'design/approval.json'))).toBe(false);
    authority.mockImplementation(async () => ({ allowed: true, approval: null }));
    expect((await f.call('/api/approve', { kind: 'brand', direction: 'neutral' })).status).toBe(
      202,
    );
    expect((await f.call('/api/studio')).body.plan.brand).toBeNull();
  }, 30_000);

  it('keeps server rights, sign-in and strict selectors ahead of the adapter', async () => {
    const authority = vi.fn(projection);
    const f = await fixture(authority);
    expect((await f.call('/api/approve', { kind: 'release' }, 'denied')).status).toBe(401);
    expect((await f.call('/api/approve', { kind: 'release' }, 'reader')).status).toBe(403);
    for (const field of ['viewer', 'by', 'role', 'agent', 'commit', 'fingerprint'])
      expect((await f.call('/api/approve', { kind: 'release', [field]: 'forged' })).status).toBe(
        400,
      );
    expect(authority).not.toHaveBeenCalled();
  });

  it.each([
    undefined,
    { allowed: 'true', approval: null },
    { allowed: true },
    { allowed: false },
    { allowed: false, code: '' },
    { allowed: true, approval: { kind: 'brand', signatures: [] } },
  ])('refuses malformed verdict %j', async (answer) => {
    const f = await fixture((async () => answer) as HostApproval);
    expect((await f.call('/api/approve', { kind: 'release' })).body.code).toBe(
      'approval_authority_invalid',
    );
    expect(existsSync(join(f.root, '.git/ape-release-approval.json'))).toBe(false);
  });

  it.each(['throw', 'reject', 'wrong-kind', 'wrong-commit', 'wrong-fingerprint', 'agent-release'])(
    'fails closed on %s',
    async (failure) => {
      const f = await fixture((input) => {
        if (failure === 'throw') throw new Error('private host message');
        if (failure === 'reject') return Promise.reject(new Error('private host message'));
        return projection(input).then((answer) => {
          const approval = (answer as { approval: Approval }).approval;
          const signature = approval.signatures[0];
          assert(signature);
          if (failure === 'wrong-kind') approval.kind = 'brand';
          if (failure === 'wrong-commit') signature.commit = 'a'.repeat(40);
          if (failure === 'wrong-fingerprint') signature.fingerprint = 'other';
          if (failure === 'agent-release') signature.agent = 'claude';
          return answer;
        });
      });
      const answer = await f.call('/api/approve', { kind: 'release' });
      expect(answer.status).toBe(409);
      expect(JSON.stringify(answer)).not.toContain('private host message');
      expect(
        (
          await f.call('/api/run', {
            id: 'deploy:live',
            server: {
              destination: 'deploy@example.test',
              addressKind: 'domain',
              address: 'example.test',
            },
          })
        ).status,
      ).toBe(409);
      expect(f.run).not.toHaveBeenCalled();
    },
  );

  it('rechecks HEAD after a deferred judgment before a deploy child', async () => {
    let entered!: () => void;
    const ready = new Promise<void>((done) => {
      entered = done;
    });
    let release!: () => void;
    const wait = new Promise<void>((done) => {
      release = done;
    });
    const f = await fixture(async (input) => {
      entered();
      await wait;
      return projection(input);
    });
    const pending = f.call('/api/run', {
      id: 'deploy:live',
      server: {
        destination: 'deploy@example.test',
        addressKind: 'domain',
        address: 'example.test',
      },
    });
    await ready;
    put(f.root, 'changed.txt', 'changed');
    commit(f.root);
    release();
    expect((await pending).body.code).toBe('approval_artifact_changed');
    expect(f.run).not.toHaveBeenCalled();
  });
});

async function prototype(root: string) {
  put(
    root,
    'plan/changes/C-001-notes.md',
    '---\nid: C-001\ntitle: Notes\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nNotes.\n',
  );
  const source = commit(root);
  put(
    root,
    `prototype/snapshots/${source}/report.json`,
    JSON.stringify({
      commit: source,
      createdAt: '2026-11-07T12:00:00.000Z',
      dirty: false,
      design: brandDesign,
      scenes: [{ key: 'home', screenshots: { light: 'home.png' } }],
      problems: [],
    }),
  );
  put(root, `prototype/snapshots/${source}/data.json`, '{"records":[],"relationships":[]}');
  commit(root);
  await recordVersion(root, 'C-001', 'Fixture version');
  commit(root);
}

describe('local compatibility and exact prototype identity', () => {
  it.each([
    'const unused = themes.neutral;\nexport const theme: Theme = themes.soft;\n',
    "const note = 'themes.neutral';\nexport const theme = themes.soft;\n",
    '// themes.neutral\nexport const theme = themes.soft;\n',
    'export const theme = customTheme;\nconst unused = themes.neutral;\n',
    'export const theme = themes.neutral\n && themes.soft;\n',
    'export default themes.neutral;\nexport const theme = chooseOtherTheme();\n',
    "import { themes } from '@buffcore/tokens'\nexport const theme = themes.soft;\nexport default themes.neutral;\n",
  ])('refuses a decoy brand reference: %s', async (text) => {
    const authority = vi.fn(projection);
    const root = product('guide');
    put(root, 'design/theme.ts', text);
    commit(root);
    const f = await fixture(authority, root);
    expect((await f.call('/api/approve', { kind: 'brand', direction: 'neutral' })).status).toBe(
      409,
    );
    expect(authority).not.toHaveBeenCalled();
  });

  it.each([';', ''])(
    'reads the typed starter export with imports ending in %j',
    async (ending) => {
      const root = product('guide');
      put(
        root,
        'design/theme.ts',
        `import { themes } from './palette.ts'${ending}\n// themes.neutral\nexport const theme: Theme = themes.soft;\n`,
      );
      put(
        root,
        'design/palette.ts',
        `export const themes = { soft: ${JSON.stringify(themes.soft)} };\n`,
      );
      commit(root);
      const authority = vi.fn(projection);
      const f = await fixture(authority, root);
      expect((await f.call('/api/approve', { kind: 'brand', direction: 'soft' })).status).toBe(201);
      expect(authority.mock.calls[0]?.[0].artifact.fingerprint).toMatch(/^soft:/);
    },
    30_000,
  );

  it.each(['two', 'role', 'expired'] as const)(
    'preserves local %s rules, partial signatures and studio JSON',
    async (rule) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-07T12:00:00.000Z'));
      const f = await fixture();
      const policy =
        rule === 'two'
          ? { kind: 'two', of: [viewer.email, 'other@example.test'] }
          : rule === 'role'
            ? { kind: 'one', of: ['role:reviewer'] }
            : { kind: 'majority', of: [viewer.email], by: '2026-11-06' };
      put(f.root, 'plan/approvals.md', `---\nbrand: ${JSON.stringify(policy)}\n---\n`);
      commit(f.root);
      const actual = await f.call('/api/approve', { kind: 'brand', direction: 'neutral' });
      const file = join(f.root, 'design/approval.json');
      const bytes = existsSync(file) ? readFileSync(file) : undefined;
      const shown = await f.call('/api/studio');
      if (bytes) unlinkSync(file);
      const expected = await brandApproval(f.root, 'neutral', viewer.email, viewer.role);
      expect(actual).toEqual(expected);
      expect(existsSync(file) ? readFileSync(file) : undefined).toEqual(bytes);
      expect((await f.call('/api/studio')).body.plan.brand).toEqual(shown.body.plan.brand);
      expect(shown.body.plan.brand).toBeNull();
    },
    30_000,
  );

  it('preserves a stale local prototype refusal byte for byte', async () => {
    const f = await fixture();
    await prototype(f.root);
    put(
      f.root,
      `prototype/snapshots/${git(f.root, 'ls-tree', '--name-only', 'HEAD:prototype/snapshots/').split('\n')[0]}/data.json`,
      '{"records":["changed"],"relationships":[]}',
    );
    const before = readFileSync(join(f.root, 'prototype/versions/C-001.json'));
    const expected = await prototypeApproval(
      f.root,
      { change: 'C-001', version: 1 },
      viewer.email,
      viewer.role,
    );
    const actual = await f.call('/api/approve', { kind: 'prototype', change: 'C-001', version: 1 });
    expect(actual).toEqual(expected);
    expect(actual.status).toBe(409);
    expect(readFileSync(join(f.root, 'prototype/versions/C-001.json'))).toEqual(before);
  }, 30_000);
  it.each(['brand', 'prototype', 'release'] as const)(
    'preserves %s response JSON and signature bytes without an adapter',
    async (kind) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-07T12:00:00.000Z'));
      const f = await fixture();
      if (kind === 'prototype') await prototype(f.root);
      const file = join(
        f.root,
        kind === 'brand'
          ? 'design/approval.json'
          : kind === 'release'
            ? '.git/ape-release-approval.json'
            : 'prototype/versions/C-001.json',
      );
      const before = existsSync(file) ? readFileSync(file) : undefined;
      const head = git(f.root, 'rev-parse', 'HEAD');
      const request =
        kind === 'brand'
          ? { kind, direction: 'neutral' }
          : kind === 'prototype'
            ? { kind, change: 'C-001', version: 1 }
            : { kind };
      const actual = await f.call('/api/approve', request);
      const bytes = readFileSync(file);
      if (before) writeFileSync(file, before);
      else unlinkSync(file);
      if (kind === 'prototype') {
        // Main now commits a local prototype approval; replay the same starting Git state.
        git(f.root, 'update-ref', 'refs/heads/main', head, git(f.root, 'rev-parse', 'HEAD'));
        git(f.root, 'read-tree', head);
      }
      const expected =
        kind === 'brand'
          ? await brandApproval(f.root, 'neutral', viewer.email, viewer.role)
          : kind === 'prototype'
            ? await prototypeApproval(
                f.root,
                { change: 'C-001', version: 1 },
                viewer.email,
                viewer.role,
              )
            : releaseApproval(f.root, viewer.email, viewer.role);
      expect(actual.status).toBe(expected.status);
      expect(JSON.stringify(actual.body)).toBe(JSON.stringify(expected.body));
      expect(readFileSync(file)).toEqual(bytes);
      expect(JSON.stringify(actual)).not.toContain('authority');
      expect((await f.call('/api/approve', request)).status).toBe(kind === 'release' ? 200 : 409);
    },
    30_000,
  );

  it.each(['commit', 'report', 'data', 'design', 'version'] as const)(
    'refuses a prototype %s mutation during approval without writing a signature',
    async (field) => {
      let enter!: () => void;
      const ready = new Promise<void>((done) => {
        enter = done;
      });
      let release!: () => void;
      const wait = new Promise<void>((done) => {
        release = done;
      });
      const f = await fixture(async (input) => {
        enter();
        await wait;
        return projection(input);
      });
      await prototype(f.root);
      const pending = f.call('/api/approve', { kind: 'prototype', change: 'C-001', version: 1 });
      await ready;
      const record = readVersions(f.root, 'C-001');
      Object.assign(record.versions[0] as object, {
        [field]: field === 'version' ? 2 : 'b'.repeat(40),
      });
      put(f.root, 'prototype/versions/C-001.json', JSON.stringify(record));
      release();
      expect((await pending).body.code).toBe('approval_artifact_changed');
      expect(readVersions(f.root, 'C-001').approved).toBeUndefined();
    },
    30_000,
  );

  it('refuses a changed brand direction during approval', async () => {
    let enter!: () => void;
    const ready = new Promise<void>((done) => {
      enter = done;
    });
    let release!: () => void;
    const wait = new Promise<void>((done) => {
      release = done;
    });
    const f = await fixture(async (input) => {
      enter();
      await wait;
      return projection(input);
    });
    const pending = f.call('/api/approve', { kind: 'brand', direction: 'neutral' });
    await ready;
    put(f.root, 'design/theme.ts', 'export default themes.bold;\n');
    commit(f.root);
    release();
    expect((await pending).body.code).toBe('approval_artifact_changed');
    expect(existsSync(join(f.root, 'design/approval.json'))).toBe(false);
  }, 30_000);
});
