// How ape enable rewrites buffcore.config.ts and app.json: only the real list, only the real key.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { enablePlatform } from './commands/platforms.ts';
import { listedPlatforms } from './commands/platforms-list.ts';

const dirs: string[] = [];

/** A product folder with the given config text, and an app whose app.json is `app` (or none). */
async function productWith(config: string, app?: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'ape-platforms-text-'));
  dirs.push(dir);
  await writeFile(join(dir, 'buffcore.config.ts'), config);
  if (app !== undefined) {
    await mkdir(join(dir, 'apps', 'app'), { recursive: true });
    await writeFile(join(dir, 'apps', 'app', 'package.json'), '{}');
    await writeFile(join(dir, 'apps', 'app', 'app.json'), app);
  }
  return dir;
}

const config = (list: string, before = '') =>
  `${before}export default {\n  name: 'demo',\n  buffcore: '0.8.0',\n  ${list},\n  locales: ['en'],\n  features: [],\n};\n`;
const read = (dir: string, ...path: string[]) => readFile(join(dir, ...path), 'utf8');

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('a product without an app', () => {
  it('lists the platform once, and --id again changes nothing and reports no ID', async () => {
    const dir = await productWith(config("platforms: ['web']"));
    const first = await enablePlatform('ios', { root: dir, id: 'com.acme.shop' });
    expect(first).toMatchObject({ changed: true, id: null, platforms: ['web', 'ios'] });
    const written = await read(dir, 'buffcore.config.ts');
    const again = await enablePlatform('ios', { root: dir, id: 'com.acme.shop' });
    expect(again).toMatchObject({ changed: false, id: null, platforms: ['web', 'ios'] });
    expect(await read(dir, 'buffcore.config.ts')).toBe(written);
  });
});

describe('the platforms list in buffcore.config.ts', () => {
  it('is the one in code, not one named in a line or block comment above it', async () => {
    const decoys = "// platforms: ['web']\n/* platforms: ['web', 'android'] */\n";
    const dir = await productWith(config("platforms: ['web', 'android']", decoys));
    expect(await listedPlatforms(dir)).toEqual(['web', 'android']);
    await enablePlatform('ios', { root: dir, json: true, id: 'com.acme.shop' });
    expect(await read(dir, 'buffcore.config.ts')).toBe(
      config("platforms: ['web', 'ios', 'android']", decoys),
    );
  });

  it('keeps a list written on several lines on several lines', async () => {
    const dir = await productWith(config("platforms: [\n    'web',\n    'android',\n  ]"));
    await enablePlatform('ios', { root: dir, json: true, id: 'com.acme.shop' });
    expect(await read(dir, 'buffcore.config.ts')).toBe(
      config("platforms: [\n    'web',\n    'ios',\n    'android',\n  ]"),
    );
    expect(await listedPlatforms(dir)).toEqual(['web', 'ios', 'android']);
  });

  it('keeps the line endings of a file written with CRLF', async () => {
    const crlf = (text: string) => text.replaceAll('\n', '\r\n');
    const dir = await productWith(crlf(config("platforms: [\n    'web',\n    'android',\n  ]")));
    await enablePlatform('ios', { root: dir, json: true, id: 'com.acme.shop' });
    expect(await read(dir, 'buffcore.config.ts')).toBe(
      crlf(config("platforms: [\n    'web',\n    'ios',\n    'android',\n  ]")),
    );
    const single = await productWith(crlf(config("platforms: ['web']")));
    await enablePlatform('android', { root: single, json: true, id: 'com.acme.shop' });
    expect(await read(single, 'buffcore.config.ts')).toBe(
      crlf(config("platforms: ['web', 'android']")),
    );
  });
});

describe('app.json with the same key elsewhere', () => {
  it('changes only expo.ios.bundleIdentifier and expo.android.package', async () => {
    const app = (ios: string, android: string) => `{
  "expo": {
    "plugins": [["some-plugin", { "package": "com.decoy.one", "bundleIdentifier": "com.decoy.two" }]],
    "ios": { "bundleIdentifier": "${ios}" },
    "android": { "package": "${android}" }
  }
}
`;
    const dir = await productWith(
      config("platforms: ['web']"),
      app('com.example.demo', 'com.example.demo'),
    );
    await enablePlatform('ios', { root: dir, json: true, id: 'com.acme.shop' });
    expect(await read(dir, 'apps', 'app', 'app.json')).toBe(
      app('com.acme.shop', 'com.example.demo'),
    );
    await enablePlatform('android', { root: dir, json: true, id: 'com.acme.shop' });
    expect(await read(dir, 'apps', 'app', 'app.json')).toBe(app('com.acme.shop', 'com.acme.shop'));
  });
});
