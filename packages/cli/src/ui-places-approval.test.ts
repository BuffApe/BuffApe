import { existsSync } from 'node:fs';
import type { Server } from 'node:http';
import { join } from 'node:path';
import type { Approval } from '@buffcore/contracts/approvals';
import type { Viewer } from '@buffcore/contracts/workbench';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readPlaces } from './commands/extension/places-approval.ts';
import type { HostApproval } from './commands/ui/approval-authority.ts';
import { brandApprovalRoute } from './commands/ui/approve.ts';
import type { Runner } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import { cleanup, commit, config, git, grant, product, put } from './test/places-fixture.ts';

const servers: Server[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
  cleanup();
  vi.unstubAllEnvs();
});
const pair = { kind: 'places', extension: 'a', host: 'x.example' };
const person: Viewer = {
  name: 'Host Person',
  email: 'host@example.test',
  role: 'owner',
  rights: ['approve:data'],
};
async function fixture(viewer = person, approval?: HostApproval) {
  const root = product();
  git(root, 'branch', '-m', 'main');
  const server = createUiServer({
    product: 'Fixture',
    script: async () => '',
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    runner: { cwd: root, all: () => ({}) } as unknown as Runner,
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    signIn: async () => ({ viewer }),
    approval,
    routes: [brandApprovalRoute(root)],
  });
  servers.push(server);
  const port = await listenLocal(server, 0);
  const call = (body: unknown = pair) =>
    fetch(`http://127.0.0.1:${port}/api/approve`, {
      method: 'POST',
      headers: { origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  return { root, call };
}
const projection: HostApproval = async ({ artifact, viewer }) => ({
  allowed: true,
  approval: {
    kind: artifact.kind,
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

describe('POST /api/approve places', () => {
  it('requires approve:data; brand approval rights cannot sign places', async () => {
    const authority = vi.fn(projection);
    const { root, call } = await fixture({ ...person, rights: ['approve:brand'] }, authority);
    const response = await call();
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ right: 'approve:data' });
    expect(authority).not.toHaveBeenCalled();
    expect(existsSync(join(root, 'plan/places.json'))).toBe(false);
  });

  it('uses the common action with the signed-in person, and a second call is idempotent', async () => {
    const { root, call } = await fixture();
    put(root, 'plan/approvals.md', '---\nplaces: { kind: one, of: ["role:owner"] }\n---\n');
    const signedAt = commit(root);
    expect((await call()).status).toBe(200);
    const first = readPlaces(root);
    expect(first.approvals[0]?.signatures).toEqual([
      {
        by: person.email,
        role: person.role,
        at: expect.any(String),
        commit: signedAt,
        fingerprint: 'a@x.example',
      },
    ]);
    expect((await call()).status).toBe(200);
    expect(readPlaces(root)).toEqual(first);
  });

  it('ignores body claims of identity and role, and refuses undeclared pairs', async () => {
    const { root, call } = await fixture();
    expect((await call({ ...pair, by: 'other', role: 'owner' })).status).toBe(400);
    expect((await call({ ...pair, extension: 'b' })).status).toBe(409);
    const response = await call({ ...pair, host: 'y.example' });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: expect.stringContaining('No grant declares'),
    });
    expect(existsSync(join(root, 'plan/places.json'))).toBe(false);
  });

  it('reports a partial rule as waiting, keeps repeated signatures idempotent, and holds only with quorum', async () => {
    const viewer = { ...person };
    const { root, call } = await fixture(viewer);
    put(
      root,
      'plan/approvals.md',
      '---\nplaces: { kind: two, of: [host@example.test, other@example.test] }\n---\n',
    );
    commit(root);
    expect((await call()).status).toBe(409);
    expect((await call()).status).toBe(409);
    expect(readPlaces(root).approvals[0]?.signatures).toHaveLength(1);
    viewer.email = 'other@example.test';
    expect((await call()).status).toBe(200);
    expect(readPlaces(root).approvals[0]?.signatures).toHaveLength(2);
  });

  it.each(['approval_elsewhere', 'host_refused'])(
    'honours the host authority refusal %s with no local fallback',
    async (code) => {
      const authority = vi.fn<HostApproval>(async () => ({ allowed: false, code }));
      const { root, call } = await fixture(person, authority);
      const response = await call();
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code });
      expect(authority).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'approve',
          artifact: {
            kind: 'places',
            version: null,
            commit: git(root, 'rev-parse', 'HEAD'),
            fingerprint: 'a@x.example',
          },
        }),
      );
      expect(existsSync(join(root, 'plan/places.json'))).toBe(false);
    },
  );

  it('records the host’s answer in the single places history', async () => {
    const authority = vi.fn(projection);
    const { root, call } = await fixture(person, authority);
    const response = await call();
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      kind: 'places',
      signatures: [{ by: person.email, fingerprint: 'a@x.example' }],
    });
    expect(readPlaces(root).approvals).toMatchObject([
      {
        kind: 'places',
        signatures: [{ by: person.email, fingerprint: 'a@x.example' }],
      },
    ]);
    expect((await call({ ...pair, extension: 'b' })).status).toBe(409);
    expect(authority).toHaveBeenCalledTimes(1);
  });

  it('honours pending host approvals and refuses wrong-pair, wrong-commit, wrong-person and agent answers', async () => {
    const authority = vi.fn<HostApproval>(async () => ({ allowed: true, approval: null }));
    const { root, call } = await fixture(person, authority);
    expect((await call()).status).toBe(202);
    for (const changed of [
      { fingerprint: 'b@x.example' },
      { commit: 'a'.repeat(40) },
      { by: 'agent@example.test' },
      { agent: 'codex' },
    ]) {
      authority.mockImplementation(async (input) => {
        const answer = await projection(input);
        if (!answer.allowed || !answer.approval) throw new Error('fixture');
        const approval: Approval = answer.approval;
        const signature = approval.signatures[0];
        if (!signature) throw new Error('fixture');
        Object.assign(signature, changed);
        return { allowed: true, approval };
      });
      const response = await call();
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: 'approval_authority_invalid' });
    }
    expect(existsSync(join(root, 'plan/places.json'))).toBe(false);
  });

  it('refuses a grant changed while the authority is deciding', async () => {
    let root: string;
    const authority: HostApproval = async (input) => {
      config(root, { a: grant('y.example') });
      return projection(input);
    };
    const f = await fixture(person, authority);
    root = f.root;
    const response = await f.call();
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'approval_artifact_changed' });
    expect(existsSync(join(root, 'plan/places.json'))).toBe(false);
  });
});
