import { ok, route } from '@buffcore/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defineModule, handle } from './module.ts';
import { actAs, createTestApp, type TestApp } from './testing.ts';

const open = route({
  name: 'get_open',
  method: 'GET',
  path: '/v1/open',
  access: 'public',
  response: ok,
});
const knock = route({
  name: 'post_knock',
  method: 'POST',
  path: '/v1/knock',
  access: 'public',
  response: ok,
  // Its own limit, declared on the route (`routeLimit`, which builds on `clientLimit`).
  limit: { tries: 3, seconds: 60 },
});
const closed = route({ name: 'get_closed', method: 'GET', path: '/v1/closed', response: ok });

const doors = defineModule({
  key: 'doors',
  description: 'Two public routes, one with a limit of its own, and one for the signed in.',
  routes: [
    handle(open, async () => ({ ok: true })),
    handle(knock, async () => ({ ok: true })),
    handle(closed, async () => ({ ok: true })),
  ],
});

/** A request as Caddy passes it on: from 127.0.0.1, naming the client it came from. */
const from = (client: string) => ({
  remoteAddress: '127.0.0.1',
  headers: { 'x-forwarded-for': client },
});

describe('limits keyed on the client behind the proxy', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [doors] });
  });
  afterAll(async () => t?.close());

  it('gives two clients behind Caddy their own bucket: a flood from one leaves the other alone', async () => {
    const flood = await Promise.all(
      Array.from({ length: 301 }, () =>
        t.server.inject({ url: '/v1/open', ...from('198.51.100.7') }),
      ),
    );
    expect(flood.filter((r) => r.statusCode === 200)).toHaveLength(300);
    const refused = flood.find((r) => r.statusCode === 429);
    expect(refused?.json()).toMatchObject({ code: 'rate_limited' });
    expect(refused?.headers['retry-after']).toBeTruthy();
    // Another client through the same proxy passes, and so does the proxy's own address.
    expect((await t.server.inject({ url: '/v1/open', ...from('203.0.113.9') })).statusCode).toBe(
      200,
    );
    expect(
      (await t.server.inject({ url: '/v1/open', remoteAddress: '127.0.0.1' })).statusCode,
    ).toBe(200);
  });

  it('counts the requests a route refuses too: a flood of them is limited', async () => {
    const flood = await Promise.all(
      Array.from({ length: 301 }, () =>
        t.server.inject({ url: '/v1/closed', ...from('198.51.100.8') }),
      ),
    );
    expect(flood.filter((r) => r.statusCode === 401)).toHaveLength(300);
    expect(flood.filter((r) => r.statusCode === 429)).toHaveLength(1);
  });

  it('trusts only the proxy on this host: an address a client wrote itself is not its key', async () => {
    const knock = (remoteAddress: string, forwarded: string) =>
      t.server.inject({
        method: 'POST',
        url: '/v1/knock',
        remoteAddress,
        headers: { 'x-forwarded-for': forwarded },
      });
    // Through Caddy: what the client sent before the address Caddy saw is not trusted.
    const proxied = [];
    for (let n = 1; n <= 4; n++)
      proxied.push((await knock('127.0.0.1', `10.0.0.${n}, 192.0.2.44`)).statusCode);
    expect(proxied).toEqual([200, 200, 200, 429]);
    // Straight to the API from elsewhere: its own address, whatever it says it forwards.
    const direct = [];
    for (let n = 1; n <= 4; n++) direct.push((await knock('192.0.2.60', `10.0.1.${n}`)).statusCode);
    expect(direct).toEqual([200, 200, 200, 429]);
  });

  it("refuses a route's own limit past its tries, per client, saying when to try again", async () => {
    const knockFrom = (client: string) =>
      t.server.inject({ method: 'POST', url: '/v1/knock', ...from(client) });
    const answers = [];
    for (let n = 0; n < 4; n++) answers.push(await knockFrom('198.51.100.20'));
    expect(answers.map((r) => r.statusCode)).toEqual([200, 200, 200, 429]);
    const retry = Number(answers[3]?.headers['retry-after']);
    expect(retry).toBeGreaterThan(0);
    expect(retry).toBeLessThanOrEqual(60);
    expect((await knockFrom('198.51.100.21')).statusCode).toBe(200);
  });

  it("does not count a request straight from this host, with no proxy between, against a route's own limit", async () => {
    // The server's own processes, in-process calls and tests: everything from outside comes through Caddy.
    const local = [];
    for (let n = 0; n < 5; n++)
      local.push(
        (await t.server.inject({ method: 'POST', url: '/v1/knock', remoteAddress: '127.0.0.1' }))
          .statusCode,
      );
    expect(local).toEqual([200, 200, 200, 200, 200]);
    const ipv6 = await t.server.inject({ method: 'POST', url: '/v1/knock', remoteAddress: '::1' });
    expect(ipv6.statusCode).toBe(200);
  });

  it("limits a shared MCP client per person it acts for: one member's flood leaves another's alone", async () => {
    const client = '01928c6e-0000-7000-8000-00000000c11e';
    const member = (id: string) =>
      actAs({ kind: 'member', id, accountIds: [], via: 'mcp', credentialId: client });
    const flooding = member('01928c6e-0000-7000-8000-0000000000a1');
    const flood = await Promise.all(
      Array.from({ length: 301 }, () => t.server.inject({ url: '/v1/open', headers: flooding })),
    );
    expect(flood.filter((r) => r.statusCode === 429)).toHaveLength(1);
    // The route isn't offered to machines, so the door refuses it (403) after the limit lets it by.
    const other = member('01928c6e-0000-7000-8000-0000000000a2');
    const next = await t.server.inject({ url: '/v1/open', headers: other });
    expect(next.statusCode).toBe(403);
    expect((await t.server.inject({ url: '/v1/open', headers: flooding })).statusCode).toBe(429);
  });
});
