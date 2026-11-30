// The containers' volumes for `ape backup` (`@buffcore/modules/ops` streams them): each read as a
// tar, unpacked into a scratch volume for the restore test, or put back into an empty one, through
// Docker with tar from the product's own Postgres image, so nothing new is pulled. On a server the
// `ape` service reaches Docker's socket. Nothing is on a command line but volume names, and what
// tar says is never shown (it can name files).
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ProductConfig } from '@buffcore/config';
import type { VolumeTools } from '@buffcore/modules/ops';
import { containersOf, volumeName } from './compose.ts';

/** A scratch volume's mark: `_` is in no product's or process's name, so no real volume has it. */
const SCRATCH = '_restore_';

/** `docker run` with one volume at /data, no network and no log of what passes. */
const runArgs = (image: string, volume: string, readOnly = false) => [
  'run',
  '--rm',
  '-i',
  '--log-driver',
  'none',
  '--network',
  'none',
  '-v',
  `${volume}:/data${readOnly ? ':ro' : ''}`,
  image,
];

const DOCKER_MISSING = 'Docker is not installed, or not on the PATH.';

/** Feed `input` to a Docker command, read to its end; answers its exit code. */
async function feed(args: string[], input: AsyncIterable<Uint8Array>): Promise<number> {
  const child = spawn('docker', args, { stdio: ['pipe', 'ignore', 'ignore'] });
  const closed = new Promise<number | null>((resolve, reject) => {
    child.on('error', () => reject(new Error(DOCKER_MISSING)));
    child.on('close', resolve);
  });
  closed.catch(() => {});
  child.stdin.on('error', () => {});
  try {
    await pipeline(Readable.from(input), child.stdin);
  } catch (error) {
    if ((error as { code?: string }).code !== 'EPIPE') {
      child.kill();
      throw error;
    }
  }
  return (await closed) ?? 1;
}

/** A volume's files as a tar, as tar writes them; a failure names the volume, never a file. */
async function* tarOf(image: string, volume: string): AsyncGenerator<Buffer> {
  const args = [...runArgs(image, volume, true), 'tar', '-C', '/data', '-cf', '-', '.'];
  const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'ignore'] });
  const closed = new Promise<number | null>((resolve, reject) => {
    child.on('error', () => reject(new Error(DOCKER_MISSING)));
    child.on('close', resolve);
  });
  closed.catch(() => {});
  try {
    for await (const chunk of child.stdout) yield chunk as Buffer;
  } finally {
    if (child.exitCode === null) child.kill();
  }
  const code = await closed;
  if (code !== 0) throw new Error(`tar could not read the volume ${volume} (exit code ${code}).`);
}

const exists = (volume: string) =>
  spawnSync('docker', ['volume', 'inspect', volume], { stdio: 'ignore' }).status === 0;

/** Unpack all of the input into /data, then read what follows the archive, so all of it counts. */
const UNPACK = 'tar -C /data -xf - && cat >/dev/null';
/** Exit 3 without a change when the volume holds anything. */
const UNPACK_EMPTY = `if [ -n "$(ls -A /data)" ]; then cat >/dev/null; exit 3; fi; ${UNPACK}`;

/** Remove the scratch volumes a stopped restore test left for this product. */
function removeScratch(product: string): void {
  const listed = spawnSync('docker', ['volume', 'ls', '-q', '--filter', `name=${SCRATCH}`], {
    encoding: 'utf8',
  });
  const left = (listed.stdout ?? '')
    .split('\n')
    .filter((name) => name.startsWith(`${product}-`) && name.includes(SCRATCH));
  if (left.length) spawnSync('docker', ['volume', 'rm', '-f', ...left], { stdio: 'ignore' });
}

/** The volume tools for a product's declared containers, tar from `image` (its Postgres image). */
export function volumeTools(
  product: Pick<ProductConfig, 'name' | 'processes'>,
  image: () => string,
): VolumeTools {
  const named = (process: string) => volumeName(product.name, process);
  return {
    names: containersOf(product.processes)
      .filter((c) => c.volume)
      .map((c) => c.name),
    async read(name) {
      return exists(named(name)) ? tarOf(image(), named(name)) : null;
    },
    async check(name, tar) {
      removeScratch(product.name);
      const scratch = `${named(name)}${SCRATCH}${randomBytes(4).toString('hex')}`;
      try {
        const code = await feed([...runArgs(image(), scratch), 'sh', '-c', UNPACK], tar);
        if (code !== 0) {
          throw new Error(`The volume ${name} in the backup did not unpack (exit code ${code}).`);
        }
      } finally {
        spawnSync('docker', ['volume', 'rm', '-f', scratch], { stdio: 'ignore' });
      }
    },
    async putBack(name, tar) {
      // A missing volume is made as Compose would make it in the product's project, so Compose
      // takes it as its own (the playground's project is `buffcore`: there it only warns).
      if (!exists(named(name))) {
        const labels = { project: product.name, volume: name };
        const args = Object.entries(labels).flatMap(([k, v]) => [
          '--label',
          `com.docker.compose.${k}=${v}`,
        ]);
        spawnSync('docker', ['volume', 'create', ...args, named(name)], { stdio: 'ignore' });
      }
      const code = await feed([...runArgs(image(), named(name)), 'sh', '-c', UNPACK_EMPTY], tar);
      if (code === 3) return false;
      if (code !== 0) throw new Error(`The volume ${name} did not unpack (exit code ${code}).`);
      return true;
    },
  };
}
