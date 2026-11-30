import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createServer, type Server } from 'node:http';
import { expect, it, vi } from 'vitest';
import { localStudioOrigin } from './commands/ui/prototype-origin.ts';
import { Runner, type Start } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import { prototypeMetro } from './test/prototype-metro-fixture.ts';

const close = async (server: Server) => {
  server.closeAllConnections();
  if (server.listening) await new Promise<void>((done) => server.close(() => done()));
};

it('opens the same Studio origin when the page is requested through localhost', async () => {
  const studio = createUiServer({
    token: 'fixture-token',
    product: 'Listener fixture',
    script: async () => '',
    stack: new Stack('.', { app: '', admin: '', api: '' }),
    runner: new Runner('.'),
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  });
  try {
    const port = await listenLocal(studio, 0);
    const search = '?token=fixture-token&view=prototype';
    const response = await fetch(`http://localhost:${port}/${search}`, { redirect: 'manual' });
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(`${localStudioOrigin(port)}/${search}`);
  } finally {
    await close(studio);
  }
});

it('every listening event replaces the trusted origin and the next dev child launch context', async () => {
  const children: ChildProcess[] = [];
  const start = vi.fn<Start>(() => {
    const child = Object.assign(new EventEmitter(), { exitCode: null }) as ChildProcess;
    children.push(child);
    return child;
  });
  const stack = new Stack('.', { app: '', admin: '', api: '' }, start, async () => false);
  const handoff = vi.spyOn(stack, 'prototypeOrigin');
  const server = createUiServer({
    token: 'fixture-token',
    product: 'Listener fixture',
    script: async () => '',
    stack,
    runner: new Runner('.'),
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  });
  const reserve = createServer();
  try {
    const first = await listenLocal(server, 0);
    const second = await listenLocal(reserve, 0); // Reserve a different port while the first is held.
    await close(reserve);
    const oldOrigin = localStudioOrigin(first);
    for (const [index, port] of [first, second].entries()) {
      if (index) {
        await close(server);
        await listenLocal(server, port);
      }
      const printedOrigin = localStudioOrigin(port);
      expect(handoff).toHaveBeenLastCalledWith(printedOrigin);
      stack.begin();
      await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(index + 1));
      const origin = start.mock.calls[index]?.[0].environment?.EXPO_PUBLIC_STUDIO_ORIGIN;
      expect(origin).toBe(printedOrigin);
      for (const file of [
        '../../apps/playground/app/metro.config.js',
        './templates/product/apps/app/metro.config.cjs',
      ]) {
        const grant = prototypeMetro(file, origin).headers('/prototype?apeNav=fixture')[
          'Content-Security-Policy'
        ];
        expect(grant).toBe(`frame-ancestors ${printedOrigin}`);
        if (index) expect(grant).not.toContain(oldOrigin);
      }
      if (index) {
        expect(
          (await fetch(`${printedOrigin}/`, { headers: { Origin: oldOrigin ?? '' } })).status,
        ).toBe(403);
        expect(
          (await fetch(`${printedOrigin}/`, { headers: { Origin: printedOrigin ?? '' } })).status,
        ).toBe(200);
      }
      const child = children[index];
      if (!child) throw new Error('No dev child');
      Object.assign(child, { exitCode: 0 });
      child.emit('close', 0);
    }
    expect(handoff).toHaveBeenCalledTimes(2);
  } finally {
    stack.release();
    await close(reserve);
    await close(server);
  }
});
