// The containers' volumes for backups, against Docker for real: a volume read as a tar, unpacked
// into a scratch volume that is removed, and put back only into an empty or missing one.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import type { ProductProcess } from '@buffcore/config';
import { afterAll, describe, expect, it } from 'vitest';
import { postgresImage } from './commands/pg-tools.ts';
import { volumeTools } from './commands/services/volumes.ts';
import { findRoot } from './project.ts';

const product = `w6-${randomBytes(4).toString('hex')}`;
const processes: ProductProcess[] = [
  { name: 'worker', entry: 'src/worker.ts' },
  {
    name: 'counter',
    build: 'services/counter',
    health: ['true'],
    volume: '/data',
    size: { cpus: 0.25, memoryMb: 64 },
  },
  { name: 'stateless', build: 'services/x', health: ['true'], size: { cpus: 0.25, memoryMb: 64 } },
];
const image = postgresImage(findRoot());
const volume = `${product}-counter`;
const tools = volumeTools({ name: product, processes }, () => image);

const docker = (...args: string[]) => spawnSync('docker', args, { encoding: 'utf8' });
/** Run a shell command in the Postgres image with the volume at /data. */
const inVolume = (command: string) =>
  docker('run', '--rm', '-v', `${volume}:/data`, image, 'sh', '-c', command);
const volumes = () =>
  docker('volume', 'ls', '-q')
    .stdout.split('\n')
    .filter((name) => name.startsWith(product));
const whole = async (body: AsyncIterable<Uint8Array>) => {
  const chunks: Uint8Array[] = [];
  for await (const chunk of body) chunks.push(chunk);
  return Buffer.concat(chunks);
};
async function* stream(bytes: Buffer) {
  yield bytes.subarray(0, 700);
  yield bytes.subarray(700);
}

afterAll(() => {
  const left = volumes();
  if (left.length) docker('volume', 'rm', '-f', ...left);
});

describe("the containers' volumes, through Docker", { timeout: 120_000 }, () => {
  let tar: Buffer;

  it('backs up only the containers that keep data, and nothing from a volume not made yet', async () => {
    expect(tools.names).toEqual(['counter']);
    expect(await tools.read('counter')).toBeNull();
    expect(volumes()).toEqual([]);
  });

  it('reads a volume as a tar, its files and folders as they are', async () => {
    expect(
      inVolume('echo 7 > /data/count && mkdir /data/sub && echo kept > /data/sub/note').status,
    ).toBe(0);
    tar = await whole((await tools.read('counter')) as AsyncIterable<Uint8Array>);
    expect(tar.length % 512).toBe(0);
    expect(tar.includes('./count')).toBe(true);
    expect(tar.includes('./sub/note')).toBe(true);
  });

  it('unpacks it into a scratch volume and removes it, a stopped test’s scratch too', async () => {
    docker('volume', 'create', `${volume}_restore_left`);
    await tools.check('counter', stream(tar));
    expect(volumes()).toEqual([volume]);
    // tar refuses what is no archive (a cut one shows in its size, which the backup checks).
    const garbage = Buffer.from('not a tar at all; '.repeat(100));
    await expect(tools.check('counter', stream(garbage))).rejects.toThrow(
      /The volume counter in the backup did not unpack/,
    );
    expect(volumes()).toEqual([volume]);
  });

  it('puts it back into an empty or missing volume, never over one that holds data', async () => {
    expect(inVolume('echo 8 > /data/count').status).toBe(0);
    expect(await tools.putBack('counter', stream(tar))).toBe(false);
    expect(inVolume('cat /data/count').stdout.trim()).toBe('8');
    docker('volume', 'rm', '-f', volume);
    expect(await tools.putBack('counter', stream(tar))).toBe(true);
    expect(inVolume('cat /data/count /data/sub/note').stdout.trim()).toBe('7\nkept');
  });
});
