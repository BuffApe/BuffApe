import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defineModule } from './module.ts';
import { createTestApp, type TestApp } from './testing.ts';

const address = defineModule({
  key: 'address',
  description: 'Expose the resolved client address for proxy tests.',
  plugin: async (server) => {
    server.get('/v1/address', async (request) => ({ ip: request.ip }));
  },
});

describe('trusted proxy client addresses', () => {
  let local: TestApp;
  let named: TestApp;
  beforeAll(async () => {
    local = await createTestApp({ modules: [address] });
    named = await createTestApp({
      modules: [address],
      product: { trustedProxies: ['192.0.2.50/32', '2001:db8:ffff::/64', '192.0.2.52'] },
    });
  });
  afterAll(async () => {
    await named?.close();
    await local?.close();
  });

  const ip = async (t: TestApp, remoteAddress: string, forwarded?: string) => {
    const res = await t.server.inject({
      url: '/v1/address',
      remoteAddress,
      ...(forwarded ? { headers: { 'x-forwarded-for': forwarded } } : {}),
    });
    expect(res.statusCode).toBe(200);
    return res.json().ip;
  };

  it('ignores forwarded addresses from a non-loopback peer by default', async () => {
    expect(await ip(local, '192.0.2.50', '203.0.113.7')).toBe('192.0.2.50');
  });

  it('trusts a named proxy and ignores the same header from an unnamed peer', async () => {
    expect(await ip(named, '192.0.2.50', '203.0.113.7')).toBe('203.0.113.7');
    expect(await ip(named, '192.0.2.51', '203.0.113.7')).toBe('192.0.2.51');
    expect(await ip(named, '192.0.2.50')).toBe('192.0.2.50');
    expect(await ip(named, '192.0.2.52', '203.0.113.7')).toBe('203.0.113.7');
  });

  it('stops at the first untrusted hop, ignoring a spoofed leftmost address', async () => {
    expect(await ip(named, '192.0.2.50', '1.2.3.4, 203.0.113.7')).toBe('203.0.113.7');
    expect(await ip(named, '192.0.2.50', '1.2.3.4, 203.0.113.7, 192.0.2.52')).toBe('203.0.113.7');
    expect(await ip(named, '192.0.2.50', '1.2.3.4, 192.0.2.51')).toBe('192.0.2.51');
  });

  it.each(['127.0.0.1', '::1', '::ffff:127.0.0.1'])('always trusts loopback %s', async (peer) => {
    expect(await ip(local, peer, '203.0.113.7')).toBe('203.0.113.7');
    expect(await ip(named, peer, '203.0.113.7')).toBe('203.0.113.7');
  });

  it('supports IPv6 CIDRs and IPv4-mapped peers', async () => {
    expect(await ip(named, '2001:db8:ffff::50', '2001:db8::7')).toBe('2001:db8::7');
    expect(await ip(named, '2001:db8:fffe::50', '2001:db8::7')).toBe('2001:db8:fffe::50');
    expect(await ip(named, '::ffff:192.0.2.50', '203.0.113.7')).toBe('203.0.113.7');
    expect(await ip(named, '::ffff:192.0.2.51', '203.0.113.7')).toBe('::ffff:192.0.2.51');
  });

  it('counts the global limit separately for two clients behind a named proxy', async () => {
    const get = (client: string) =>
      named.server.inject({
        url: '/v1/address',
        remoteAddress: '192.0.2.50',
        headers: { 'x-forwarded-for': client },
      });
    const flood = await Promise.all(Array.from({ length: 301 }, () => get('198.51.100.9')));
    expect(flood.filter((res) => res.statusCode === 200)).toHaveLength(300);
    expect(flood.filter((res) => res.statusCode === 429)).toHaveLength(1);
    expect((await get('198.51.100.10')).statusCode).toBe(200);
  });
});
