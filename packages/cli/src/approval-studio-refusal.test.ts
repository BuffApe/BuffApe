import { afterEach, describe, expect, it } from 'vitest';
import { createUiServer, listenLocal, type Runner, Stack } from './commands/ui/server.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';
import { studioState } from './commands/ui/studio-state.ts';
import { boundaryFixture, grant, viewer } from './test/approval-boundary-fixture.ts';
import { cleanup } from './test/milestone-fixture.ts';
import { header, headers, message } from './test/milestone-refusal-fixture.ts';

afterEach(cleanup);

describe.each(['local', 'hosted'])('Studio approval rows (%s)', (mode) => {
  it.each(headers)('returns the refusal for header %s', async (_label, field, refused) => {
    const f = boundaryFixture();
    header(f.root, field);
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
    try {
      const answer = await fetch(`http://127.0.0.1:${port}/api/studio`, {
        headers: { 'x-ape-token': 'fixture' },
      });
      if (!refused) {
        expect(answer.status).toBe(200);
        expect(await answer.json()).toMatchObject({ versions: [{ approved: { version: 1 } }] });
      } else {
        expect(answer.status).toBe(200);
        expect(await answer.json()).toMatchObject({
          versions: [{ change: 'C-001', versions: [], approvalRefusal: message }],
        });
      }
    } finally {
      await new Promise<void>((done) => server.close(() => done()));
    }
  });
});
