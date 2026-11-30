import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { prototypeMetro } from '../../../cli/src/test/prototype-metro-fixture.ts';
import { prototypeStudioOrigin } from './home-bridge.ts';

const configs = [
  '../../apps/playground/app/metro.config.js',
  './templates/product/apps/app/metro.config.cjs',
];
const accepted = [
  'http://localhost',
  'https://studio.example.test',
  'https://xn--bcher-kva.example',
  'http://127.0.0.1:8500',
  'https://0.0.0.0',
  'http://255.255.255.255:65535',
  'https://a-b.c0:1',
  'https://a',
  `https://${'a'.repeat(63)}.example`,
  'http://[::1]:8500',
  'https://[2001:db8::1]',
  'http://[::]',
  'https://[::ffff:c000:201]:8443',
];
const refused = [
  undefined,
  null,
  '',
  0,
  false,
  {},
  [],
  'http://*',
  'http://*.x',
  'http://x.*',
  'http://*.example.com',
  'http://%2a.example.com',
  'http://%2A.example.com',
  'http://%2a',
  'http://%2A',
  'http://＊',
  'http://＊.example.com',
  'http://x.＊',
  'http://％2a.example.com',
  ...['%', '%41', '%2e', '%25', '%00', '%7f', '%zz'].map((s) => `http://${s}.example`),
  'https://STUDIO.example',
  'HTTP://studio.example',
  'https://studio.example.',
  'http://127.0.0.1.',
  'http://0127.0.0.1',
  'http://127.000.0.1',
  'http://0x7f.1',
  'http://0177.0.0.1',
  'http://127.1',
  'http://2130706433',
  'http://256.1.1.1',
  'http://1.2.3.999',
  'https://[2001:DB8::1]',
  'http://[0:0:0:0:0:0:0:1]',
  'http://[::ffff:192.0.2.1]',
  'http://[::1%25eth0]',
  'http://[:::1]',
  'http://[gg::1]',
  'http://[1.2.3.4]',
  'http://::1',
  'http://[::1',
  'http://::1]',
  'http://studio.example:0',
  'http://studio.example:65536',
  'http://studio.example:999999',
  'http://studio.example:',
  'http://studio.example:08080',
  'http://studio.example:80',
  'https://studio.example:443',
  'http://studio.example:-1',
  'http://studio.example:+123',
  'https://-studio.example',
  'https://studio-.example',
  'https://studio..example',
  'https://.studio.example',
  'https://studio_example',
  'https://bücher.example',
  `https://${'a'.repeat(64)}.example`,
  `https://${'a.'.repeat(1024)}example`,
  'https://studio.example,https://other.example',
  'https://studio.example https://other.example',
  'null',
  'data:text/html,x',
  'javascript:alert(1)',
  'ftp://studio.example',
  '//studio.example',
  'https://u:p@studio.example',
  'https://u@studio.example',
  'https://studio.example/',
  'https://studio.example/private/path',
  'https://studio.example/./',
  'https://studio.example/private/../',
  'https://studio.example/%2e',
  'https://studio.example?',
  'https://studio.example?x=y',
  'https://studio.example#',
  'https://studio.example#x',
  ' https://studio.example',
  'https://studio.example ',
  'https://studio.example/ ',
  'https://studio\\.example',
  ...Array.from({ length: 33 }, (_, n) => `https://studio${String.fromCharCode(n)}.example`),
  ...[0, 9, 10, 13, 127, 160].map((n) => `https://studio.example${String.fromCharCode(n)}`),
];
afterEach(() => vi.unstubAllEnvs());

it('pins the allow-list function and decision table byte-for-byte in the three consumers', () => {
  // Metro is CJS loaded before TS/Expo; the runtime also works in a published/native app.
  // Pin copies instead of introducing a package export and build seam just for one function.
  const copies = [
    './home-bridge.ts',
    '../../../../apps/playground/app/metro.config.js',
    '../../../cli/templates/product/apps/app/metro.config.cjs',
  ].map((file) => {
    const source = readFileSync(resolve(import.meta.dirname, file), 'utf8');
    const start = source.indexOf('/* Launch value -> trust');
    const end = source.indexOf('\n}', start) + 2;
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    return source.slice(start, end);
  });
  expect(copies[1]).toBe(copies[0]);
  expect(copies[2]).toBe(copies[0]);
});

describe.each([
  ...accepted.map((value) => ({ value, allowed: true })),
  ...refused.map((value) => ({ value, allowed: false })),
])('origin table: $value -> $allowed', ({ value, allowed }) => {
  it('makes the same explicit decision for handshake, public launch context and both CSP grants', () => {
    vi.stubEnv('EXPO_PUBLIC_STUDIO_ORIGIN', '');
    const expected = allowed
      ? value === 'http://localhost'
        ? 'http://127.0.0.1'
        : value
      : undefined;
    expect(Reflect.apply(prototypeStudioOrigin, null, [value])).toBe(expected);
    for (const config of configs) {
      const metro = prototypeMetro(config, value as string | undefined);
      expect(metro.env.EXPO_PUBLIC_STUDIO_ORIGIN).toBe(expected ?? '');
      expect(metro.headers('/prototype?apeNav=fixture')).toEqual(
        allowed
          ? { 'Content-Security-Policy': `frame-ancestors ${expected}` }
          : { 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "frame-ancestors 'none'" },
      );
    }
  });
});

it.each([
  ['http://localhost:48270', 'http://127.0.0.1:48270'],
  ['https://localhost:48270', 'https://127.0.0.1:48270'],
  ['http://127.0.0.1:48270', 'http://127.0.0.1:48270'],
  ['https://studio.example.test:48270', 'https://studio.example.test:48270'],
  ['http://localhost.example:48270', 'http://localhost.example:48270'],
])('normalizes only the local studio spelling: %s -> %s', (input, expected) => {
  expect(prototypeStudioOrigin(input)).toBe(expected);
  for (const file of configs) {
    const metro = prototypeMetro(file, input);
    expect(metro.env.EXPO_PUBLIC_STUDIO_ORIGIN).toBe(expected);
    expect(metro.headers('/prototype?apeNav=x')['Content-Security-Policy']).toBe(
      `frame-ancestors ${expected}`,
    );
  }
});
