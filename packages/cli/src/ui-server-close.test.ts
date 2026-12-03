// Closing the studio's server does not wait on a connection the browser opened and never used,
// so `ape ui` started again on the same port answers the tab's next load at once.
import { connect } from 'node:net';
import { describe, expect, it } from 'vitest';
import { localCode } from './commands/ui/code.ts';
import { newToken } from './commands/ui/guard.ts';
import { Runner } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';

describe('closing the studio server', () => {
  it('ends a connection that never sent a request, instead of waiting for it', async () => {
    const server = createUiServer({
      token: newToken(),
      code: localCode(() => {}),
      product: 'Close product',
      script: async () => '',
      runner: new Runner(process.cwd(), () => {
        throw new Error('no children');
      }),
      stack: new Stack(process.cwd(), { app: '', admin: '', api: '' }),
      plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    });
    const port = await listenLocal(server, 0);
    // A spare connection, as a browser opens ahead of the requests it may send.
    const spare = connect(port, '127.0.0.1');
    spare.on('error', () => {});
    await new Promise<void>((done) => spare.once('connect', () => done()));
    await new Promise((done) => setTimeout(done, 50));
    const started = Date.now();
    await new Promise<void>((done) => server.close(() => done()));
    expect(Date.now() - started).toBeLessThan(1000);
    spare.destroy();
  });
});
