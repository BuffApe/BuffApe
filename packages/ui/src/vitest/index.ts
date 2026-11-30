import { createRequire } from 'node:module';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type ViteUserConfig } from 'vitest/config';

type TestOptions = NonNullable<ViteUserConfig['test']>;

const self = fileURLToPath(import.meta.url);
/** A stand-in beside this file: `.ts` in BuffCore's source, `.js` once published. */
const here = (name: string) => join(dirname(self), `${name}${extname(self)}`);

/**
 * Vitest for views (docs/TESTING.md), the app's and the admin's: React Native Web in jsdom, so
 * components render to the DOM that @testing-library/react queries by role and name. Native modules
 * use the stand-ins beside this file, jsdom gets `matchMedia`, and every import shares the React of
 * the package running the tests. `test` adds to it (coverage, setup).
 */
export function viewTests(test: TestOptions = {}): ViteUserConfig {
  const own = createRequire(join(process.cwd(), 'package.json'));
  const react = dirname(own.resolve('react/package.json'));
  // The admin has no React Native Web: nothing it imports asks for react-native.
  let web = 'react-native-web';
  try {
    web = `${dirname(own.resolve('react-native-web/package.json'))}/dist/index.js`;
  } catch {}
  return defineConfig({
    // A linked BuffCore (`ape link`) is outside the product's folder; tests serve nothing.
    server: { fs: { strict: false } },
    resolve: {
      alias: [
        { find: /^react-native$/, replacement: web },
        { find: /^react-native-unistyles$/, replacement: here('unistyles') },
        { find: /^react-native-svg$/, replacement: here('svg') },
        // The polyfill's CommonJS require would bypass the React Native Web alias.
        { find: /^react-native-get-random-values$/, replacement: here('native-random') },
        { find: /^expo-font$/, replacement: here('expo-font') },
        { find: /^expo-localization$/, replacement: here('expo-localization') },
        { find: /^expo-secure-store$/, replacement: here('expo-secure-store') },
        // One React: shared packages reach it through their own copies of its libraries.
        { find: /^react$/, replacement: `${react}/index.js` },
        { find: /^react\/(.*)$/, replacement: `${react}/$1` },
        {
          find: /^use-sync-external-store\/shim$/,
          replacement: here('use-sync-external-store'),
        },
      ],
    },
    test: {
      environment: 'jsdom',
      // Globals on, so Testing Library cleans the page up after each test by itself.
      globals: true,
      // Published BuffCore is JavaScript in node_modules, which Vitest would load as it is; inlined,
      // it goes through the aliases above (react-native becomes React Native Web).
      server: {
        deps: {
          inline: [
            /@buffcore[\\/]/,
            /react-native-web/,
            /react-i18next/,
            /@tanstack[\\/]react-query/,
          ],
        },
      },
      ...test,
      setupFiles: [here('media'), ...[test.setupFiles ?? []].flat()],
    },
  });
}
