import { request, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newToken } from './commands/ui/guard.ts';
import { matchRoute, type UiRoute } from './commands/ui/routes.ts';
import type { Runner } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import type { Stack } from './commands/ui/stack.ts';

const echo: UiRoute = {
  method: 'POST',
  path: '/api/chats/:id/send',
  handle: async ({ params, body }) => ({ status: 202, body: { id: params.id, got: await body() } }),
};
const list: UiRoute = {
  method: 'GET',
  path: '/api/chats',
  handle: () => ({ status: 200, body: { chats: [] } }),
};

describe('the route table', () => {
  it('matches a method and a path, and takes each :name segment, decoded', () => {
    expect(matchRoute([list, echo], 'GET', '/api/chats')?.route).toBe(list);
    expect(matchRoute([list, echo], 'POST', '/api/chats/a%20b/send')?.params).toEqual({
      id: 'a b',
    });
  });

  it('matches nothing for another method, another length or an empty segment', () => {
    expect(matchRoute([list, echo], 'POST', '/api/chats')).toBeUndefined();
    expect(matchRoute([list, echo], 'POST', '/api/chats/x/send/more')).toBeUndefined();
    expect(matchRoute([list, echo], 'POST', '/api/chats//send')).toBeUndefined();
  });
});

describe('a route a part of the workbench adds', () => {
  const token = newToken();
  let server: Server;
  let port: number;

  beforeAll(async () => {
    server = createUiServer({
      token,
      product: 'play',
      script: async () => '',
      stack: { info: () => ({ state: 'stopped' }), begin() {}, end() {} } as unknown as Stack,
      runner: { run: () => true, all: () => ({}) } as unknown as Runner,
      plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
      routes: [echo],
    });
    port = await listenLocal(server, 0);
  });
  afterAll(() => server.close());

  const call = (path: string, auth?: string, body?: string) =>
    new Promise<{ status: number; text: string }>((done, failed) => {
      const req = request(
        {
          host: '127.0.0.1',
          port,
          path,
          method: 'POST',
          headers: {
            host: `127.0.0.1:${port}`,
            ...(auth ? { 'x-ape-token': auth } : {}),
            'content-type': 'application/json',
          },
        },
        (res) => {
          let text = '';
          res.on('data', (d) => {
            text += d;
          });
          res.on('end', () => done({ status: res.statusCode ?? 0, text }));
        },
      );
      req.on('error', failed);
      req.end(body);
    });

  it('answers through the same guard and token as the rest of the API', async () => {
    expect((await call('/api/chats/c1/send', undefined, '{}')).status).toBe(403);
    const ok = await call('/api/chats/c1/send', token, '{"text":"hi"}');
    expect(ok.status).toBe(202);
    expect(JSON.parse(ok.text)).toEqual({ id: 'c1', got: { text: 'hi' } });
  });

  it('refuses a body past its limit and a path it doesn’t know', async () => {
    expect(
      (await call('/api/chats/c1/send', token, JSON.stringify({ t: 'x'.repeat(20_000) }))).status,
    ).toBe(400);
    expect((await call('/api/nothing', token, '{}')).status).toBe(404);
  });
});
