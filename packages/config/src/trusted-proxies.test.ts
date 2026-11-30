import { describe, expect, it } from 'vitest';
import { defineProduct, ProductConfigError } from './product.ts';

const base = {
  name: 'demo',
  buffcore: '0.8.1',
  platforms: ['web'],
  locales: ['en'],
  features: [],
} as const;
const product = (trustedProxies: unknown) =>
  defineProduct({ ...base, trustedProxies: trustedProxies as never });

describe('trusted proxy configuration', () => {
  it('leaves the default unset and accepts an empty list', () => {
    expect(defineProduct(base).trustedProxies).toBeUndefined();
    expect(product([]).trustedProxies).toEqual([]);
  });

  it.each([
    '192.0.2.50',
    '192.0.2.50/32',
    '192.0.2.0/24',
    '2001:db8::50',
    '2001:db8::/64',
    '::1/128',
    '::ffff:192.0.2.50',
    '::ffff:192.0.2.0/120',
  ])('accepts the IP address or CIDR %s', (entry) => {
    expect(product([entry]).trustedProxies).toEqual([entry]);
  });

  it.each([`${[10, 0, 0, 0].join('.')}/8`, '2001:db8::/32'])(
    'accepts the minimum prefix %s',
    (entry) => expect(product([entry]).trustedProxies).toEqual([entry]),
  );

  it.each([
    ['::/1', 'IPv6', 32],
    ['2000::/3', 'IPv6', 32],
    ['0.0.0.0/1', 'IPv4', 8],
    ['128.0.0.0/7', 'IPv4', 8],
  ])('refuses an overly wide range %s', (entry, family, minimum) => {
    expect(() => product(['192.0.2.50', entry])).toThrow(
      `trustedProxies[1] (${entry}): ${family} CIDR prefix must be at least /${minimum}`,
    );
  });

  it('refuses both halves of IPv4 instead of trusting their combined range', () => {
    expect(() => product(['0.0.0.0/1', '128.0.0.0/1'])).toThrow(
      /trustedProxies\[0\].*at least \/8[\s\S]*trustedProxies\[1\].*at least \/8/,
    );
  });

  it.each([null, false, 1, '192.0.2.50', {}])('refuses a non-array: %j', (value) => {
    expect(() => product(value)).toThrow('trustedProxies: must be a list of IP addresses or CIDRs');
  });

  it('refuses true because it trusts everyone', () => {
    expect(() => product(true)).toThrow(
      'trustedProxies: true trusts everyone; name IP addresses or CIDRs',
    );
  });

  it.each(['0.0.0.0/0', '::/0', '192.0.2.50/0', '2001:db8::50/00'])('refuses %s', (entry) => {
    expect(() => product([entry])).toThrow(
      `trustedProxies[0] (${entry}): prefix 0 trusts everyone`,
    );
  });

  it.each(['::ffff:0:0/97', '::ffff:8000:0/97', '::ffff:0.0.0.0/103'])(
    'refuses a mapped range wider than IPv4 /8: %s',
    (entry) => {
      expect(() => product([entry])).toThrow(
        `trustedProxies[0] (${entry}): a mapped IPv4 range must be at least /104 (IPv4 /8)`,
      );
    },
  );

  it.each(['::ffff:192.0.2.0/120', '::ffff:198.51.100.7/128'])(
    'accepts a narrow mapped range: %s',
    (entry) => {
      expect(() => product([entry])).not.toThrow();
    },
  );

  it.each(['::ffff:0.0.0.0/96', '::ffff:c000:232/96', '0:0:0:0:0:ffff:0:0/96'])(
    'refuses a mapped range trusting every IPv4 address: %s',
    (entry) => {
      expect(() => product([entry])).toThrow(
        `trustedProxies[0] (${entry}): mapped /96 trusts every IPv4 address`,
      );
    },
  );

  it.each([
    '',
    'loopback',
    'uniquelocal',
    'proxy.example',
    '999.1.2.3',
    '0192.0.2.50',
    '192.0.2.50:443',
    '2001:db8:::50',
    '::ffff:999.0.0.1',
    '192.0.2.50/24/8',
  ])('names a malformed address %s', (entry) => {
    expect(() => product(['192.0.2.50', entry])).toThrow(
      `trustedProxies[1] (${entry}): must be an IPv4 or IPv6 address or CIDR`,
    );
  });

  it.each([
    ['192.0.2.50/33', 32],
    ['::1/129', 128],
    ['192.0.2.50/', 32],
    ['192.0.2.50/-1', 32],
    ['::1/1.5', 128],
    ['192.0.2.50/255.255.255.0', 32],
  ])('names an invalid CIDR prefix %s', (entry, bits) => {
    expect(() => product([entry])).toThrow(
      `trustedProxies[0] (${entry}): CIDR prefix must be between 1 and ${bits}`,
    );
  });

  it.each([true, 42, null, undefined, {}, Object.create(null)])(
    'refuses a non-string entry: %j',
    (entry) => {
      expect(() => product([entry])).toThrow('trustedProxies[0]: must be an IP address or CIDR');
    },
  );

  it('reports sparse entries and collects problems with the other configuration errors', () => {
    expect(() => product(Array(1))).toThrow('trustedProxies[0]: must be an IP address or CIDR');
    expect(() => defineProduct({ ...base, locales: [], trustedProxies: ['bad', '::/0'] })).toThrow(
      /list at least one locale[\s\S]*trustedProxies\[0\].*IPv4 or IPv6[\s\S]*trustedProxies\[1\].*trusts everyone/,
    );
    expect(() => product(['bad'])).toThrow(ProductConfigError);
  });
});
