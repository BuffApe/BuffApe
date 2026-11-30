import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';

it('loads a published app dependency without running native startup code', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ape-view-tests-'));
  const entry = join(root, 'node_modules', '@buffcore', 'view-fixture', 'dist', 'index.js');
  const write = (path: string, body: string) => {
    const file = join(root, 'node_modules', path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, body);
  };
  try {
    write('@buffcore/view-fixture/package.json', '{"type":"module"}');
    write(
      '@buffcore/view-fixture/dist/index.js',
      `import 'react-native-get-random-values';
       import { useFonts } from 'expo-font';
       import { getLocales } from 'expo-localization';
       import { getItemAsync } from 'expo-secure-store';
       export { useFonts, getLocales, getItemAsync };`,
    );
    write('react-native-get-random-values/index.js', "require('react-native');");
    write('react-native/index.js', "import typeof View from './View.js';");
    for (const name of ['expo-font', 'expo-localization', 'expo-secure-store']) {
      write(`${name}/index.js`, "throw new Error('Expo native module loaded');");
    }

    const {
      useFonts: fontsState,
      getLocales,
      getItemAsync,
    } = await import(/* @vite-ignore */ entry);
    expect(fontsState()).toEqual([true, null]);
    expect(getLocales()).toEqual([{ languageTag: 'en-US' }]);
    await expect(getItemAsync('unused')).resolves.toBeNull();
    expect(globalThis.crypto.getRandomValues(new Uint8Array(1))).toHaveLength(1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
