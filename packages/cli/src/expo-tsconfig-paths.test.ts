import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const repo = resolve(import.meta.dirname, '../../..');

// The app's tsconfig extends the root one, outside the folders Metro watches. Expo's tsconfig
// `paths` resolver then looks it up under `node_modules/../..`, which Metro's file map cannot
// collapse on Linux or macOS: the first bundle request answered 500 ("Failed to collapse").
// No BuffCore tsconfig declares `paths`; packages are imported by name.
it.each(['apps/playground/app/app.json', 'packages/cli/templates/product/apps/app/app.json'])(
  '%s turns off Expo’s tsconfig paths',
  (file) => {
    const config = JSON.parse(readFileSync(resolve(repo, file), 'utf8')) as {
      expo: { experiments?: { tsconfigPaths?: boolean } };
    };
    expect(config.expo.experiments?.tsconfigPaths).toBe(false);
  },
);
