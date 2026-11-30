import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { enable } from './commands/features.ts';

const dirs: string[] = [];

/** A product folder with only its buffcore.config.ts, pinned to `buffcore`. */
async function productAt(buffcore: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'ape-enable-'));
  dirs.push(dir);
  const config = `export default {\n  name: 'demo',\n  buffcore: '${buffcore}',\n  platforms: ['web'],\n  locales: ['en'],\n  features: [],\n};\n`;
  await writeFile(join(dir, 'buffcore.config.ts'), config);
  return dir;
}

const features = async (dir: string) =>
  (await readFile(join(dir, 'buffcore.config.ts'), 'utf8')).match(/features: \[.*\]/)?.[0];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('ape enable', () => {
  it('turns assistant on with AI and automation, and no machine door', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const dir = await productAt('0.8.0');
    await enable('assistant', dir);
    expect(await features(dir)).toBe("features: ['assistant', 'ai', 'automation']");
  });
  it('turns devices on with profiles, which it needs', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const dir = await productAt('0.5.0');
    await enable('devices', dir);
    expect(await features(dir)).toBe("features: ['devices', 'profiles']");
  });

  it('turns mailboxes on without listing the always-on notifications module as a flag', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const dir = await productAt('0.8.20');
    await enable('mailboxes', dir);
    expect(await features(dir)).toBe("features: ['mailboxes']");
  });

  it('refuses a feature newer than the pinned BuffCore, and leaves the file as it was', async () => {
    const dir = await productAt('0.4.0');
    await expect(enable('devices', dir)).rejects.toThrow(/"devices" arrives in BuffCore 0.5/);
    expect(await features(dir)).toBe('features: []');
  });
});
