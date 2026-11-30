// The Postgres tools `ape backup` runs: pg_dump, pg_restore and psql from the product's own
// Postgres image, in Docker, so their version matches the server's. Their input and output stream
// through, never whole in memory; what they say on stderr is never shown or kept (it can quote a
// row), and no credential is on a command line.
import { spawn, spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { PgTools } from '@buffcore/modules/ops';
import { composeFile } from './dev.ts';

/**
 * The image of the product's `postgres` service, read from its Docker services file; on a server
 * from `ape server setup`, which has no such file, `APE_PG_IMAGE` names it.
 */
export function postgresImage(root: string, env: NodeJS.ProcessEnv = process.env): string {
  if (env.APE_PG_IMAGE) return env.APE_PG_IMAGE;
  const file = composeFile(root);
  const config = spawnSync('docker', ['compose', '-f', file, 'config', '--format', 'json'], {
    encoding: 'utf8',
  });
  if (config.status !== 0) {
    throw new Error(`docker compose could not read ${file}. Is Docker running?`);
  }
  const image = JSON.parse(config.stdout).services?.postgres?.image;
  if (typeof image !== 'string') throw new Error(`${file} has no postgres service with an image.`);
  return image;
}

/**
 * libpq's variables for a database URL, so no credential is on a command line. On Docker Desktop
 * a container reaches this computer as `host.docker.internal`; on Linux it shares the host's
 * network (`dockerArgs`), so the address stays.
 */
export function pgEnv(url: string, platform = process.platform): Record<string, string> {
  const u = new URL(url);
  const host = u.hostname.replace(/^\[(.*)\]$/, '$1');
  const local = ['localhost', '127.0.0.1', '::1'].includes(host);
  const sslmode = u.searchParams.get('sslmode');
  return {
    PGHOST: local && platform !== 'linux' ? 'host.docker.internal' : host,
    PGPORT: u.port || '5432',
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: decodeURIComponent(u.pathname.slice(1)),
    ...(sslmode ? { PGSSLMODE: sslmode } : {}),
  };
}

/** `docker run` for one tool: values come from the environment by name, and nothing is logged. */
export function dockerArgs(
  image: string,
  env: Record<string, string>,
  command: string[],
  platform = process.platform,
): string[] {
  return [
    'run',
    '--rm',
    '-i',
    // The container's output is the plain dump: Docker must not keep a copy in a log file.
    '--log-driver',
    'none',
    ...(platform === 'linux' ? ['--network', 'host'] : []),
    ...Object.keys(env).flatMap((name) => ['-e', name]),
    image,
    ...command,
  ];
}

/**
 * Run a Postgres tool in the image, streaming `input` into it and its output out as it comes.
 * When the input fails (a download cut off, a backup that doesn't open), the tool is stopped and
 * that failure is the answer; otherwise its exit code is.
 */
export async function* toolStream(
  image: string,
  url: string,
  command: string[],
  input?: AsyncIterable<Uint8Array>,
): AsyncGenerator<Buffer> {
  const env = pgEnv(url);
  const where = `${env.PGHOST}:${env.PGPORT}/${env.PGDATABASE}`;
  const child = spawn('docker', dockerArgs(image, env, command), {
    env: { ...process.env, ...env },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const closed = new Promise<number | null>((resolve, reject) => {
    child.on('error', () => reject(new Error('Docker is not installed, or not on the PATH.')));
    child.on('close', resolve);
  });
  // Awaited below, once the output is read; until then a failure to start waits for it.
  closed.catch(() => {});
  // A tool that stops early closes its input; its exit code says why.
  child.stdin.on('error', () => {});
  let failed: unknown;
  const feeding = input
    ? pipeline(Readable.from(input), child.stdin).catch((error: unknown) => {
        if ((error as { code?: string }).code === 'EPIPE') return;
        failed = error;
        child.kill();
      })
    : Promise.resolve(void child.stdin.end());
  try {
    for await (const chunk of child.stdout) yield chunk as Buffer;
  } finally {
    if (child.exitCode === null) child.kill();
  }
  await feeding;
  const code = await closed;
  if (failed) throw failed;
  if (code !== 0) {
    throw new Error(
      code === 125
        ? `Docker could not run ${image}. Is Docker running?`
        : `${command[0]} failed (exit code ${code}) on ${where}. What it said is not shown: it can quote a row.`,
    );
  }
}

/** A Postgres tool's whole output, for short ones (`psql`). */
export async function runTool(image: string, url: string, command: string[]): Promise<Buffer> {
  const out: Buffer[] = [];
  for await (const chunk of toolStream(image, url, command)) out.push(chunk);
  return Buffer.concat(out);
}

/** pg_dump and pg_restore from the product's Postgres image, streaming. */
export function pgTools(root: string): PgTools {
  let image: string | undefined;
  const tool = () => {
    image ??= postgresImage(root);
    return image;
  };
  return {
    dump: (url, snapshot) => toolStream(tool(), url, ['pg_dump', '-Fc', `--snapshot=${snapshot}`]),
    // Without a database to connect to, pg_restore would print the dump as SQL: name it.
    restore: async (url, dump) => {
      const database = pgEnv(url).PGDATABASE as string;
      const restore = ['pg_restore', '--exit-on-error', '--no-owner', '--no-privileges'];
      for await (const _ of toolStream(tool(), url, [...restore, '--dbname', database], dump));
    },
  };
}
