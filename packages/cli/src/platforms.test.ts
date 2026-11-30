import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CreateRefused } from './commands/create-block.ts';
import { disablePlatform, enablePlatform, platformCommand } from './commands/platforms.ts';
import { listedPlatforms, parsePlatforms } from './commands/platforms-list.ts';
import { setStoreId, storeIdOf } from './commands/store-id.ts';

const dirs: string[] = [];

const appJson = `{
  "expo": {
    "name": "demo",
    "ios": {
      "bundleIdentifier": "com.example.demo",
      "supportsTablet": true
    },
    "android": { "package": "com.example.demo" },
    "plugins": ["expo-router"]
  }
}
`;

/** A product folder: its config listing `web`, and (unless `app` is false) an app with app.json. */
async function productAt(list = "'web'", app = true): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'ape-platforms-'));
  dirs.push(dir);
  const config = `export default {\n  name: 'demo',\n  buffcore: '0.8.0',\n  platforms: [${list}],\n  locales: ['en'],\n  features: [],\n};\n`;
  await writeFile(join(dir, 'buffcore.config.ts'), config);
  if (app) {
    await mkdir(join(dir, 'apps', 'app'), { recursive: true });
    await writeFile(join(dir, 'apps', 'app', 'package.json'), '{}');
    await writeFile(join(dir, 'apps', 'app', 'app.json'), appJson);
  }
  return dir;
}

const files = async (dir: string) => ({
  config: await readFile(join(dir, 'buffcore.config.ts'), 'utf8'),
  app: await readFile(join(dir, 'apps', 'app', 'app.json'), 'utf8').catch(() => ''),
});

afterEach(async () => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('parsePlatforms', () => {
  it('keeps known names, with web, once each, in the order web, ios, android', () => {
    expect(parsePlatforms('web')).toEqual(['web']);
    expect(parsePlatforms('android, web,ios,web')).toEqual(['web', 'ios', 'android']);
  });
  it('refuses a list without web, an unknown name and an empty list', () => {
    expect(() => parsePlatforms('ios')).toThrow(/must list "web"/);
    expect(() => parsePlatforms('web,windows')).toThrow(/Unknown platform "windows"/);
    expect(() => parsePlatforms('')).toThrow(/Unknown platform/);
  });
  it('is a refusal create reports with exit code 1', () => {
    expect(() => parsePlatforms('ios')).toThrow(CreateRefused);
  });
});

describe('ape enable ios|android', () => {
  it('lists the platform and sets only its own store ID, leaving the rest of both files', async () => {
    const dir = await productAt();
    const before = await files(dir);
    const result = await enablePlatform('ios', { root: dir, id: 'com.acme.shop' });
    expect(result).toEqual({
      ok: true,
      platform: 'ios',
      enabled: true,
      changed: true,
      platforms: ['web', 'ios'],
      id: 'com.acme.shop',
    });
    const after = await files(dir);
    expect(after.config).toBe(before.config.replace("['web']", "['web', 'ios']"));
    expect(after.app).toBe(before.app.replace('"com.example.demo",\n', '"com.acme.shop",\n'));
    expect(await storeIdOf(dir, 'android')).toBe('com.example.demo');
  });

  it('writes the android package to the android key alone, after ios, in order', async () => {
    const dir = await productAt("'web', 'ios'");
    await enablePlatform('android', { root: dir, id: 'com.acme.shop' });
    expect(await listedPlatforms(dir)).toEqual(['web', 'ios', 'android']);
    expect(await storeIdOf(dir, 'android')).toBe('com.acme.shop');
    expect(await storeIdOf(dir, 'ios')).toBe('com.example.demo');
  });

  it('changes nothing the second time', async () => {
    const dir = await productAt();
    await enablePlatform('ios', { root: dir, id: 'com.acme.shop' });
    const before = await files(dir);
    const again = await enablePlatform('ios', { root: dir, id: 'com.acme.shop' });
    expect(again).toMatchObject({ enabled: true, changed: false, id: 'com.acme.shop' });
    expect(await files(dir)).toEqual(before);
  });

  it('sets the ID of a platform that is already listed (a product made with all three)', async () => {
    const dir = await productAt("'web', 'ios', 'android'");
    const before = await files(dir);
    const result = await enablePlatform('ios', { root: dir, id: 'com.acme.shop' });
    expect(result).toMatchObject({ changed: true, platforms: ['web', 'ios', 'android'] });
    expect((await files(dir)).config).toBe(before.config);
    expect(await storeIdOf(dir, 'ios')).toBe('com.acme.shop');
  });

  it('keeps a real ID unless --force: a store ID cannot change after the first release', async () => {
    const dir = await productAt("'web', 'ios'");
    await setStoreId(dir, 'ios', 'com.acme.shop');
    const before = await files(dir);
    await expect(enablePlatform('ios', { root: dir, id: 'com.acme.other' })).rejects.toThrow(
      /already com\.acme\.shop.*--force/,
    );
    expect(await files(dir)).toEqual(before);
    const forced = await enablePlatform('ios', { root: dir, id: 'com.acme.other', force: true });
    expect(forced).toMatchObject({ changed: true, id: 'com.acme.other' });
  });

  it('refuses a bad ID, a placeholder, web, an unknown platform, and leaves both files', async () => {
    const dir = await productAt();
    const before = await files(dir);
    const refuse = (name: string, id?: string) =>
      enablePlatform(name, { root: dir, id, json: true });
    await expect(refuse('ios', 'shop')).rejects.toThrow(/not a store ID/);
    await expect(refuse('ios', '1.acme.shop')).rejects.toThrow(/not a store ID/);
    await expect(refuse('ios', 'com.acme.my-shop')).rejects.toThrow(/not a store ID/);
    await expect(refuse('ios', 'com.example.shop')).rejects.toThrow(/placeholder/);
    await expect(refuse('web', 'com.acme.shop')).rejects.toThrow(/"web" is always on/);
    await expect(refuse('windows')).rejects.toThrow(/Unknown platform "windows"/);
    expect(await files(dir)).toEqual(before);
  });

  it('refuses to guess the ID: no --id with --json, or without a terminal', async () => {
    const dir = await productAt();
    const before = await files(dir);
    const ask = vi.fn(async () => 'com.acme.shop');
    await expect(enablePlatform('ios', { root: dir, json: true, ask })).rejects.toThrow(
      /pass --id <reverse\.domain\.id>/,
    );
    expect(ask).not.toHaveBeenCalled();
    const tty = Object.getOwnPropertyDescriptor(process.stdin, 'isTTY');
    Object.defineProperty(process.stdin, 'isTTY', { value: false, configurable: true });
    try {
      await expect(enablePlatform('ios', { root: dir })).rejects.toThrow(/pass --id/);
    } finally {
      if (tty) Object.defineProperty(process.stdin, 'isTTY', tty);
      else Reflect.deleteProperty(process.stdin, 'isTTY');
    }
    expect(await files(dir)).toEqual(before);
  });

  it('asks while the ID is the placeholder, and checks the answer', async () => {
    const dir = await productAt();
    const ask = vi.fn(async () => ' com.acme.shop ');
    await enablePlatform('ios', { root: dir, ask });
    expect(ask).toHaveBeenCalledOnce();
    expect(await storeIdOf(dir, 'ios')).toBe('com.acme.shop');
    const before = await files(dir);
    await expect(enablePlatform('android', { root: dir, ask: async () => 'nope' })).rejects.toThrow(
      /not a store ID/,
    );
    expect(await files(dir)).toEqual(before);
  });

  it('does not ask when the ID is already a real one', async () => {
    const dir = await productAt("'web'");
    await setStoreId(dir, 'ios', 'com.acme.shop');
    const ask = vi.fn(async () => 'com.acme.other');
    const result = await enablePlatform('ios', { root: dir, ask });
    expect(ask).not.toHaveBeenCalled();
    expect(result).toMatchObject({ changed: true, id: 'com.acme.shop', platforms: ['web', 'ios'] });
  });

  it('lists the platform without an ID when the product has no app', async () => {
    const dir = await productAt("'web'", false);
    const result = await enablePlatform('ios', { root: dir, json: true });
    expect(result).toMatchObject({ changed: true, platforms: ['web', 'ios'], id: null });
  });

  it('names app.json when its key is missing, and leaves the config as it was', async () => {
    const dir = await productAt();
    await writeFile(join(dir, 'apps', 'app', 'app.json'), '{ "expo": { "ios": {} } }');
    const before = await files(dir);
    await expect(enablePlatform('ios', { root: dir, id: 'com.acme.shop' })).rejects.toThrow(
      /bundleIdentifier.*app\.json/,
    );
    expect(await files(dir)).toEqual(before);
  });
});

describe('a config that fails its own check', () => {
  it('is refused before app.json is written', async () => {
    const dir = await productAt();
    const file = join(dir, 'buffcore.config.ts');
    await writeFile(
      file,
      (await readFile(file, 'utf8')).replace('features: []', "features: ['generation']"),
    );
    const before = await files(dir);
    await expect(enablePlatform('ios', { root: dir, id: 'com.acme.shop' })).rejects.toThrow(
      /needs "ai"/,
    );
    expect(await files(dir)).toEqual(before);
  });
});

describe('ape disable ios|android', () => {
  it('unlists the platform and leaves app.json and every other line of the config', async () => {
    const dir = await productAt("'web', 'ios', 'android'");
    const before = await files(dir);
    const result = await disablePlatform('ios', { root: dir });
    expect(result).toEqual({
      ok: true,
      platform: 'ios',
      enabled: false,
      changed: true,
      platforms: ['web', 'android'],
      id: 'com.example.demo',
    });
    const after = await files(dir);
    expect(after.config).toBe(before.config.replace("'web', 'ios', 'android'", "'web', 'android'"));
    expect(after.app).toBe(before.app);
    expect(await disablePlatform('ios', { root: dir })).toMatchObject({ changed: false });
  });

  it('never turns web off', async () => {
    const dir = await productAt("'web', 'ios'");
    const before = await files(dir);
    await expect(disablePlatform('web', { root: dir })).rejects.toThrow(/"web" is always on/);
    expect(await files(dir)).toEqual(before);
  });
});

describe('the command', () => {
  const output = () => {
    const out: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation(
      (chunk: string | Uint8Array) => out.push(String(chunk)) > 0,
    );
    return () => JSON.parse(out.join(''));
  };

  it('prints one JSON result with --json, exit 0', async () => {
    const dir = await productAt();
    const printed = output();
    await platformCommand('enable', 'android', { root: dir, id: 'com.acme.shop', json: true });
    expect(printed()).toEqual({
      ok: true,
      platform: 'android',
      enabled: true,
      changed: true,
      platforms: ['web', 'android'],
      id: 'com.acme.shop',
    });
    expect(process.exitCode).toBe(0);
  });

  it('prints { ok: false, error } and exits 2 when refused with --json', async () => {
    const dir = await productAt();
    const printed = output();
    await platformCommand('enable', 'ios', { root: dir, json: true });
    expect(printed()).toEqual({ ok: false, error: expect.stringMatching(/pass --id/) });
    expect(process.exitCode).toBe(2);
  });

  it('says what it did in words, and exits 2 with the sentence when refused', async () => {
    const dir = await productAt();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await platformCommand('enable', 'ios', { root: dir, id: 'com.acme.shop' });
    expect(log).toHaveBeenLastCalledWith('Turned on ios with ID com.acme.shop.');
    await platformCommand('disable', 'ios', { root: dir });
    expect(log).toHaveBeenLastCalledWith(expect.stringMatching(/^Turned off ios\./));
    expect(process.exitCode).toBeUndefined();
    await platformCommand('disable', 'web', { root: dir });
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/"web" is always on/));
    expect(process.exitCode).toBe(2);
  });
});

describe('ape enable and disable, as the program runs them', () => {
  const bin = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'ape.mjs');
  const ape = (cwd: string, ...args: string[]) =>
    spawnSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8', timeout: 60_000 });

  it('sends ios, android and web to the platforms, and any other name to the features', async () => {
    const dir = await productAt();
    const on = ape(dir, 'enable', 'ios', '--id', 'com.acme.shop', '--json');
    expect(on.status).toBe(0);
    expect(JSON.parse(on.stdout)).toMatchObject({ ok: true, platforms: ['web', 'ios'] });
    const noId = ape(dir, 'enable', 'android', '--json');
    expect(noId.status).toBe(2);
    expect(JSON.parse(noId.stdout)).toEqual({ ok: false, error: expect.stringMatching(/--id/) });
    const web = ape(dir, 'disable', 'web');
    expect(web.status).toBe(2);
    expect(web.stderr).toMatch(/"web" is always on/);
    const off = ape(dir, 'disable', 'ios', '--json');
    expect(JSON.parse(off.stdout)).toMatchObject({ enabled: false, platforms: ['web'] });
    const feature = ape(dir, 'enable', 'assistant');
    expect(feature.status).toBe(0);
    expect((await files(dir)).config).toContain("features: ['assistant', 'ai', 'automation']");
  }, 120_000);
});
