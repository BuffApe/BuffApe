import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const require = createRequire(import.meta.url);

it.each([
  'apps/playground/app/babel.config.js',
  'packages/cli/templates/product/apps/app/babel.config.cjs',
])('processes linked and installed Unistyles components in %s', (config) => {
  const babel = require(fileURLToPath(new URL(`../../../${config}`, import.meta.url)));
  expect(babel({ cache() {} }).plugins).toContainEqual([
    'react-native-unistyles/plugin',
    expect.objectContaining({
      autoProcessPaths: expect.arrayContaining([
        '@buffcore/',
        'packages/ui/',
        'packages/app-shell/',
      ]),
    }),
  ]);
});
