import { unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { requireCodingApproval } from './commands/ui/chat/coding-approval.ts';
import { prototypeApproval } from './commands/ui/loop-approve.ts';
import { createUiServer, listenLocal, type Runner, Stack } from './commands/ui/server.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';
import { studioState } from './commands/ui/studio-state.ts';
import {
  boundaryFixture,
  coding,
  grant,
  person,
  viewer,
} from './test/approval-boundary-fixture.ts';
import { brief, cleanup, commit, put } from './test/milestone-fixture.ts';
import { message } from './test/milestone-refusal-fixture.ts';

afterEach(cleanup);
function mixed() {
  const f = boundaryFixture(['C-001', 'C-002']);
  put(f.root, 'plan/changes/C-002-notes.md', brief('C-002', 'M-001'));
  commit(f.root);
  return f;
}

it('hosted coding reads only its requested legacy change in a mixed plan', async () => {
  const f = mixed();
  await expect(requireCodingApproval(f.root, coding, person(grant))).resolves.toBeUndefined();
  await expect(
    requireCodingApproval(f.root, { ...coding, change: 'C-002' }, person(grant)),
  ).rejects.toThrow(message);
});

it('loop approval preserves a legacy change beside a keyed main change', async () => {
  const f = mixed();
  const legacy = await prototypeApproval(f.root, { change: 'C-001', version: 1 }, viewer.email);
  expect(legacy.body).toMatchObject({ error: expect.stringContaining('already approved') });
  expect(await prototypeApproval(f.root, { change: 'C-002', version: 1 }, viewer.email)).toEqual({
    status: 409,
    body: { error: message },
  });
});

it.each(['local', 'hosted'])(
  'mixed %s Studio preserves legacy rows and shows refusal on first load',
  async (mode) => {
    const f = mixed();
    const options = {
      product: 'Fixture',
      token: 'fixture',
      script: async () => '',
      stack: new Stack(f.root, { app: '', admin: '', api: '' }),
      runner: { all: () => ({}) } as unknown as Runner,
      plan: () => ({ seeds: [], changes: [], prototypeHome: false }),
    };
    const server = createUiServer({
      ...options,
      routes: studioRoutes(
        f.root,
        studioState(f.root, options, async () => []),
      ),
      ...(mode === 'hosted' ? { signIn: async () => ({ viewer }), approval: grant } : {}),
    });
    const port = await listenLocal(server, 0);
    const call = (path: string, body?: unknown) =>
      fetch(`http://127.0.0.1:${port}${path}`, {
        method: body ? 'POST' : 'GET',
        headers: {
          'x-ape-token': 'fixture',
          'content-type': 'application/json',
          origin: `http://127.0.0.1:${port}`,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    try {
      for (const saved of [true, false]) {
        if (!saved) unlinkSync(join(f.root, 'prototype/versions/C-002.json'));
        const state = await call('/api/studio');
        expect(state.status).toBe(200);
        expect(await state.json()).toMatchObject({
          versions: [
            { change: 'C-001', approved: { version: 1 } },
            { change: 'C-002', versions: [], approvalRefusal: message },
          ],
        });
      }
      const legacy = await call('/api/approve', { kind: 'prototype', change: 'C-001', version: 1 });
      expect(legacy.status).toBe(mode === 'hosted' ? 201 : 409);
      if (mode === 'hosted') expect(await legacy.json()).toMatchObject({ kind: 'prototype' });
      else
        expect(await legacy.json()).toMatchObject({
          error: expect.stringContaining('already approved'),
        });
      const pending = await call('/api/approve', {
        kind: 'prototype',
        change: 'C-002',
        version: 1,
      });
      expect(pending.status).toBe(409);
      expect(await pending.json()).toEqual({ error: message });
    } finally {
      await new Promise<void>((done) => server.close(() => done()));
    }
  },
);
