import type { LookupAddress } from 'node:dns';
import { lookup } from 'node:dns/promises';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WebhookRefused, webhookAddress } from './webhook-address.ts';

vi.mock('node:dns/promises', () => ({ lookup: vi.fn() }));
const dns = vi.mocked(lookup as (host: string, options: { all: true }) => Promise<LookupAddress[]>);
const target = new URL('https://receiver.example/private-path?secret=private-query');
const ip = (...octets: number[]) => octets.join('.');
const ipv4 = [
  '0.0.0.0',
  '0.1.2.3',
  ip(10, 0, 0, 1),
  ip(10, 255, 255, 255),
  '100.64.0.0',
  '100.127.255.255',
  '127.0.0.1',
  '127.255.255.255',
  '169.254.0.1',
  '169.254.169.254',
  ip(172, 16, 0, 0),
  ip(172, 31, 255, 255),
  ip(192, 168, 0, 1),
  ip(192, 168, 255, 255),
  '224.0.0.0',
  '239.255.255.255',
  '240.0.0.1',
  '255.255.255.255',
  '192.0.0.1',
  '192.0.2.1',
  '198.18.0.1',
  '198.19.255.255',
  '198.51.100.1',
  '203.0.113.1',
];
const ipv6 = [
  '::',
  '::1',
  'fc00::1',
  'fdff:ffff::1',
  'fd00:ec2::254',
  'fe80::1',
  'febf:ffff::1',
  'ff02::1',
  'ff0e::1',
  'fec0::1',
  `::${ip(10, 0, 0, 1)}`,
  '64:ff9b::a9fe:a9fe',
  '64:ff9b:1::a00:1',
  '2001::a00:1',
  '2001:2::1',
  '2001:10::1',
  '2001:20::1',
  '2001:db8::1',
  '2002:0a00:0001::1',
  '3fff::1',
];

describe('webhook resolved addresses', () => {
  beforeEach(() => vi.resetAllMocks());

  it.each([...ipv4, ...ipv4.map((ip) => `::ffff:${ip}`), ...ipv6])(
    'refuses a granted host resolving to %s',
    async (address) => {
      dns.mockResolvedValue([{ address, family: address.includes(':') ? 6 : 4 }]);
      await expect(webhookAddress(target, 'production')).rejects.toMatchObject({
        reason: 'publicAddressRequired',
      });
      expect(dns).toHaveBeenCalledWith('receiver.example', { all: true });
    },
  );

  it.each(['production', 'staging', 'test', 'development'])(
    'refuses non-local HTTP in %s before resolving',
    async (env) => {
      await expect(webhookAddress(new URL('http://receiver.example/'), env)).rejects.toMatchObject({
        reason: 'httpsRequired',
      });
      expect(dns).not.toHaveBeenCalled();
    },
  );

  it.each(['production', 'staging', 'test'])(
    'refuses localhost HTTP outside development (%s)',
    async (env) => {
      for (const host of ['localhost', '127.0.0.1']) {
        await expect(webhookAddress(new URL(`http://${host}/`), env)).rejects.toBeInstanceOf(
          WebhookRefused,
        );
      }
    },
  );

  it.each([
    '8.8.8.8',
    '100.63.255.255',
    '100.128.0.0',
    '172.15.255.255',
    '172.32.0.0',
    '2001:4860:4860::8888',
    '2606:4700:4700::1111',
    '::ffff:8.8.8.8',
    '::ffff:808:808',
  ])('allows public resolved address %s on any HTTPS port', async (address) => {
    dns.mockResolvedValue([{ address, family: address.includes(':') ? 6 : 4 }]);
    await expect(
      webhookAddress(new URL('https://receiver.example:9199/'), 'production'),
    ).resolves.toEqual([address]);
  });

  it('refuses mixed public/private answers and empty or malformed answers', async () => {
    for (const addresses of [
      [],
      [{ address: 'invalid', family: 4 }],
      [
        { address: '8.8.8.8', family: 4 },
        { address: ip(10, 0, 0, 1), family: 4 },
      ],
      [{ address: '::ffff:a9fe:a9fe', family: 6 }],
      [{ address: '2001:4860::1%lo', family: 6 }],
    ]) {
      dns.mockResolvedValue(addresses);
      await expect(webhookAddress(target, 'production')).rejects.toMatchObject({
        reason: 'publicAddressRequired',
      });
    }
  });

  it.each(['127.0.0.1', '::1'])(
    'allows localhost HTTP resolving to %s in development',
    async (address) => {
      dns.mockResolvedValue([{ address, family: address.includes(':') ? 6 : 4 }]);
      await expect(
        webhookAddress(new URL('http://localhost:9199/'), 'development'),
      ).resolves.toEqual([address]);
    },
  );

  it('allows literal 127.0.0.1 HTTP only in development without DNS', async () => {
    await expect(webhookAddress(new URL('http://127.0.0.1:9199/'), 'development')).resolves.toEqual(
      ['127.0.0.1'],
    );
    expect(dns).not.toHaveBeenCalled();
  });

  it('refuses development aliases, non-local localhost answers, and private HTTPS', async () => {
    for (const host of ['[::1]', '127.0.0.2', 'localhost.example']) {
      await expect(
        webhookAddress(new URL(`http://${host}/`), 'development'),
      ).rejects.toBeInstanceOf(WebhookRefused);
    }
    dns.mockResolvedValue([{ address: '8.8.8.8', family: 4 }]);
    await expect(webhookAddress(new URL('http://localhost/'), 'development')).rejects.toMatchObject(
      { reason: 'publicAddressRequired' },
    );
    await expect(
      webhookAddress(new URL('https://127.0.0.1/'), 'development'),
    ).rejects.toMatchObject({ reason: 'publicAddressRequired' });
  });

  it.each([
    'https://[::1]/',
    'https://[::ffff:a9fe:a9fe]/',
    'https://127.0.0.1/',
    'https://2130706433/',
    'https://0x7f.1/',
    'https://0177.0.0.1/',
    'https://0/',
  ])('refuses private literals without a lookup: %s', async (url) => {
    await expect(webhookAddress(new URL(url), 'production')).rejects.toBeInstanceOf(WebhookRefused);
    expect(dns).not.toHaveBeenCalled();
  });

  it('refuses a trailing-dot localhost resolving to loopback', async () => {
    dns.mockResolvedValue([{ address: '127.0.0.1', family: 4 }]);
    await expect(
      webhookAddress(new URL('https://localhost./'), 'production'),
    ).rejects.toMatchObject({
      reason: 'publicAddressRequired',
    });
    expect(dns).toHaveBeenCalledWith('localhost.', { all: true });
  });

  it('returns every checked DNS answer for connection fallback', async () => {
    dns.mockResolvedValue([
      { address: '2001:4860:4860::8888', family: 6 },
      { address: '8.8.8.8', family: 4 },
    ]);
    await expect(webhookAddress(target, 'production')).resolves.toEqual([
      '2001:4860:4860::8888',
      '8.8.8.8',
    ]);
  });

  it('refuses URL credentials on delivery, including legacy queued requests', async () => {
    await expect(
      webhookAddress(new URL('https://user:secret@receiver.example/'), 'production'),
    ).rejects.toMatchObject({ reason: 'urlCredentials' });
    expect(dns).not.toHaveBeenCalled();
  });
});
