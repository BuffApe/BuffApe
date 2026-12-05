import { describe, expect, it } from 'vitest';
import { defineProduct, type ProductConfig } from './product.ts';
import { serverProblems } from './server.ts';

const base = {
  name: 'demo',
  buffcore: '0.6.0',
  platforms: ['web'],
  locales: ['en'],
  features: [],
} as const;

describe('server.systemPackages', () => {
  it('keeps Debian package names, and no list at all', () => {
    const server = {
      systemPackages: ['openssh-client', 'poppler-utils', 'libc++1', 'g++-12', 'g++'],
    };
    expect(defineProduct({ ...base, server }).server).toEqual(server);
    expect(defineProduct({ ...base, server: {} }).server).toEqual({});
    expect(defineProduct({ ...base }).server).toBeUndefined();
  });

  it.each([
    '../x',
    'a b',
    'x;rm',
    'OpenSSH',
    '-o',
    'x',
    '',
    'ca-certificates-',
    'x.',
    'a$(id)',
    'a\nb',
    'p'.repeat(64),
  ])('refuses %j with a plain sentence', (name) => {
    expect(() => defineProduct({ ...base, server: { systemPackages: [name] } })).toThrow(
      /server\.systemPackages\[0\] .*not a Debian package name/,
    );
  });

  it('refuses a list that is not one, a name that is not text, and a name twice', () => {
    expect(serverProblems({ systemPackages: 'openssh-client' })).toEqual([
      'server.systemPackages: must be a list of Debian package names',
    ]);
    expect(serverProblems({ systemPackages: [7] })[0]).toMatch(/\[0\] \(7\): not a Debian/);
    expect(serverProblems({ systemPackages: ['git', 'git'] })).toEqual([
      'server.systemPackages lists git twice',
    ]);
    expect(serverProblems('git')).toEqual([
      'server: must be an object, e.g. { systemPackages: [] }',
    ]);
    const config = { ...base, server: { systemPackages: ['git', 'x;rm'] } } as ProductConfig;
    expect(() => defineProduct(config)).toThrow(/systemPackages\[1\] \("x;rm"\)/);
  });
});
