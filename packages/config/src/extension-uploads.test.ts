import { expect, expectTypeOf, it } from 'vitest';
import { defineProduct, type ExtensionGrant, type ProductConfig } from './index.ts';

const product = {
  name: 'test',
  buffcore: '0.8.0',
  platforms: ['web'],
  locales: ['en'],
  features: [],
} as const;

it('allows optional readonly upload kinds in the public extension grant', () => {
  expectTypeOf<ExtensionGrant['uploads']>().toEqualTypeOf<readonly string[] | undefined>();
  const extensions = {
    box: { package: '@test/box', uploads: ['attachment'] },
    old: { package: '@test/old', hosts: [] },
  } as const satisfies ProductConfig['extensions'];
  expect(defineProduct({ ...product, extensions }).extensions).toEqual(extensions);
});

it.each(['attachment', null, [4], ['bad kind'], Array(1)].map((uploads) => ({ uploads })))(
  'refuses a malformed uploads grant %j without printing its value',
  ({ uploads }) => {
    const extensions = { box: { package: '@test/box', uploads } } as ProductConfig['extensions'];
    expect(() => defineProduct({ ...product, extensions })).toThrow(
      'extensions.box: uploads is a list of upload kind names',
    );
  },
);
