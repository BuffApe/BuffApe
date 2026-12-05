// `ape server setup <ssh destination> (--domain <name> | --network-only <address>)`: a plain
// Ubuntu server made ready to run the product (ARCHITECTURE's environments and deployment):
// Docker, Caddy with HTTPS, a firewall open on 22, 80 and 443 (and the web app's port), the
// stack's Postgres and Redis, and the backup cron, once the bucket answers. What it writes is
// `files.ts`; the steps it runs are `script.ts`.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import {
  coreEnvSchema,
  defineEnv,
  isContainer,
  isEnabled,
  type NodeProcess,
} from '@buffcore/config';
import { backupKey } from '@buffcore/modules/ops';
import type { StorageEnv } from '@buffcore/storage';
import { findRoot, loadProduct } from '../../project.ts';
import { apiFolder, composeFile } from '../dev.ts';
import { refuseDebugStart } from '../hardening.ts';
import { surfaceDir } from '../prototype/export.ts';
import { containersOf } from '../services/compose.ts';
import { deployKey } from './approval.ts';
import { BUCKET, checkTheBucket, GET_A_BUCKET } from './bucket.ts';
import {
  APP_PORT,
  decidedEnv,
  envFile,
  otherProducts,
  refuseOtherProduct,
  type ServerPlan,
  stackDir,
} from './files.ts';
import { SCRIPT_COMMAND, setupScript, uploadEnvCommand } from './script.ts';
import { type RemoteRead, type RemoteRun, ssh, sshRead } from './ssh.ts';

export interface SetupOptions {
  domain?: string;
  networkOnly?: string;
  /** The production settings file; `.env.production` in the product by default. */
  env?: string;
  /** The SSH key, as `ssh -i`. */
  identity?: string;
}

/** The secrets setup makes when the settings file has none, each in the shape the server checks. */
const SECRETS: Record<string, () => string> = {
  APE_AUTH_SECRET: () => randomBytes(32).toString('base64url'),
  APE_ENCRYPTION_KEY: () => randomBytes(32).toString('base64'),
  APE_BACKUP_KEY: () => randomBytes(32).toString('base64'),
  APE_DB_PASSWORD: () => randomBytes(24).toString('hex'),
};
/** The stack's own services, which no process of the product may be named. */
const TAKEN = ['postgres', 'redis', 'caddy', 'ape'];

/** The address and how its certificate is made: exactly one of the two options. */
export function siteOf(options: SetupOptions): Pick<ServerPlan, 'address' | 'tls'> {
  if (Boolean(options.domain) === Boolean(options.networkOnly)) {
    throw new Error(
      "Name one address: --domain <name> for the product's domain (HTTPS from Let's Encrypt), or --network-only <address> for one only your network reaches (HTTPS from Caddy's own certificate authority).",
    );
  }
  const address = (options.domain ?? options.networkOnly ?? '').toLowerCase();
  if (!/^([a-z0-9-]+\.)*[a-z0-9-]+$|^\[[0-9a-f:]+\]$/.test(address)) {
    throw new Error(`${address} is not a domain or an address.`);
  }
  if (options.domain && (isIP(address.replace(/^\[|\]$/g, '')) || !address.includes('.'))) {
    throw new Error(
      `${address} is not a domain: an address only your network reaches takes --network-only.`,
    );
  }
  return { address, tls: options.domain ? 'letsencrypt' : 'internal' };
}

/** The digests Docker here has for an image (`docker image inspect`'s RepoDigests). */
function repoDigests(ref: string): string[] {
  const inspect = spawnSync(
    'docker',
    ['image', 'inspect', '--format', '{{json .RepoDigests}}', ref],
    {
      encoding: 'utf8',
    },
  );
  return inspect.status === 0 ? ((JSON.parse(inspect.stdout) as string[] | null) ?? []) : [];
}

/**
 * An image named by its digest as well, the one the developer's Docker runs, so the server pulls
 * exactly that: `postgres:18@sha256:…`. One named by digest already is kept.
 */
export function pinImage(ref: string, digests: (ref: string) => string[] = repoDigests): string {
  if (ref.includes('@sha256:')) return ref;
  const repository = ref.replace(/:[^/:]+$/, '');
  const digest = digests(ref)
    .find((d) => d.split('@')[0] === repository)
    ?.split('@')[1];
  if (!digest) {
    throw new Error(
      `Docker here has no ${ref} to pin: pull it (ape dev does), then run ape server setup again.`,
    );
  }
  return `${ref}@${digest}`;
}

/**
 * The images of the product's development Postgres and Redis, read from its Docker services file
 * and named by digest.
 */
export function serviceImages(root: string): ServerPlan['images'] {
  const file = composeFile(root);
  const config = spawnSync('docker', ['compose', '-f', file, 'config', '--format', 'json'], {
    encoding: 'utf8',
  });
  if (config.status !== 0)
    throw new Error(`docker compose could not read ${file}. Is Docker running?`);
  const services = JSON.parse(config.stdout).services ?? {};
  const image = (name: string) => {
    const value = services[name]?.image;
    if (typeof value !== 'string') throw new Error(`${file} has no ${name} service with an image.`);
    return pinImage(value);
  };
  return { postgres: image('postgres'), redis: image('redis') };
}

/** What the server runs: the product's name, its address, the images, its services and containers. */
export async function planFor(
  root: string,
  site: Pick<ServerPlan, 'address' | 'tls'>,
  images: (root: string) => ServerPlan['images'] = serviceImages,
): Promise<ServerPlan> {
  const product = await loadProduct(root);
  const { name, processes = [] } = product;
  if (!/^[a-z][a-z0-9-]*$/.test(name)) {
    throw new Error(`The product's name, ${name}, must be lowercase letters, digits and dashes.`);
  }
  const api = apiFolder(root);
  const taken = processes.find((p) => TAKEN.includes(p.name));
  if (taken) throw new Error(`A process can't be named ${taken.name}: the server's stack has one.`);
  const services = [
    { name: 'api', entry: `${api}src/server.ts` },
    ...processes
      .filter((p): p is NodeProcess => !isContainer(p))
      .map(({ name, entry, size, count }) => ({
        name,
        entry: `${api}${entry.replaceAll('\\', '/')}`,
        ...(size ? { size } : {}),
        ...(count ? { count } : {}),
      })),
  ];
  const containers = containersOf(processes);
  return {
    name,
    ...site,
    images: images(root),
    services,
    ...(containers.length ? { containers } : {}),
    push: isEnabled(product, 'push'),
    ...(product.hardening ? { hardening: product.hardening } : {}),
    ...(surfaceDir(root, 'app') ? { web: true } : {}),
  };
}

/**
 * The person's settings file with any missing secret made, and the server's settings: the file's,
 * then what setup decides. Checked as the server will check them; nothing is written yet.
 */
export function settingsFor(path: string, plan: ServerPlan) {
  if (!existsSync(path)) {
    throw new Error(
      `No ${path}: make it with the product's own settings and the bucket for uploads and backups, ${GET_A_BUCKET} Setup adds the secrets it can make.`,
    );
  }
  const file = parseEnv(readFileSync(path, 'utf8')) as Record<string, string | undefined>;
  // The services read NODE_OPTIONS from this file before any code runs: refused before it is written.
  refuseDebugStart(plan.hardening, { [path]: file.NODE_OPTIONS });
  const missing = BUCKET.filter((key) => !file[key]);
  if (missing.length)
    throw new Error(
      `${path} must name the bucket for uploads and backups (${missing.join(', ')} missing): ${GET_A_BUCKET}`,
    );
  const made = Object.fromEntries(
    Object.entries(SECRETS)
      .filter(([key]) => !file[key])
      .map(([key, make]) => [key, make()]),
  );
  // In name order, so the same settings always make the same file.
  const values = Object.fromEntries(
    Object.entries({ ...file, ...made }).sort(([a], [b]) => a.localeCompare(b)),
  ) as Record<string, string>;
  const server = { ...values, ...decidedEnv(plan, values, values.APE_DB_PASSWORD as string) };
  const bucket = defineEnv(coreEnvSchema, server);
  backupKey(server.APE_BACKUP_KEY, server.APE_ENCRYPTION_KEY as string);
  if (server.APE_DEPLOY_PUBLIC_KEY) deployKey(server.APE_DEPLOY_PUBLIC_KEY);
  // The web app at its own address, which Caddy serves; the console's preview frame shows it.
  const app = new URL(server.APE_APP_URL as string).origin;
  const appOrigin = app === new URL(server.APE_ADMIN_URL as string).origin ? undefined : app;
  if (plan.web && (!appOrigin || !/^https:\/\/[^/]+\/?$/.test(server.APE_APP_URL as string)))
    throw new Error(
      `APE_APP_URL (${server.APE_APP_URL}) must be the web app's own HTTPS address on this server, with no path, another host or port than the console's https://${plan.address}: leave it out for https://${plan.address}:${APP_PORT}.`,
    );
  // What the console reads when it starts, from the same settings.
  const shown = {
    apiUrl: server.APE_API_URL as string,
    appUrl: server.APE_APP_URL as string,
    environment: server.APE_ENV as string,
  };
  return {
    made,
    server: envFile(server),
    console: shown,
    bucket,
    ...(appOrigin ? { appOrigin } : {}),
  };
}

/** Add the secrets setup made to the person's file, said by name only. */
function keep(path: string, made: Record<string, string>): void {
  const text = readFileSync(path, 'utf8');
  const lines = Object.entries(made).map(([key, value]) => `${key}=${value}\n`);
  appendFileSync(
    path,
    `${text === '' || text.endsWith('\n') ? '' : '\n'}# Made by ape server setup. Keep a copy of this file offline (APE_BACKUP_KEY above all: without it no backup can be read).\n${lines.join('')}`,
  );
}

export interface SetupDeps {
  root?: string;
  images?: (root: string) => ServerPlan['images'];
  remote?: (destination: string, identity?: string) => RemoteRun;
  read?: (destination: string, identity?: string) => RemoteRead;
  log?: (line: string) => void;
  /** Whether the bucket answers to its key (`checkBucket`). */
  bucket?: (env: StorageEnv) => Promise<void>;
}

/** `ape server setup`. Two SSH steps: the settings into a file only root reads, then the script. */
export async function serverSetup(
  destination: string,
  options: SetupOptions,
  deps: SetupDeps = {},
): Promise<void> {
  const { root = findRoot(), images, remote = ssh, read = sshRead, log = console.log } = deps;
  if (destination.startsWith('-')) throw new Error(`${destination} is not an SSH destination.`);
  const plan = await planFor(root, siteOf(options), images);
  const path = options.env ? resolve(options.env) : join(root, '.env.production');
  const { made, server, console: settings, appOrigin, bucket } = settingsFor(path, plan);
  await checkTheBucket(bucket, path, log, deps.bucket);
  const identity = options.identity?.replace(/^~(?=$|[\\/])/, homedir());
  const others = await read(destination, identity)(SCRIPT_COMMAND, otherProducts(plan.name));
  refuseOtherProduct(others, destination, plan.name);
  const run = remote(destination, identity);
  log(`Setting up ${destination} to run ${plan.name} at https://${plan.address}.`);
  if (Object.keys(made).length) keep(path, made);
  await run(uploadEnvCommand(plan.name), server);
  const site = { ...plan, console: settings, ...(appOrigin ? { appOrigin } : {}) };
  await run(SCRIPT_COMMAND, setupScript(site));
  for (const line of doneLines(destination, site, Object.keys(made), path, identity)) log(line);
}

/** What setup says when it's done: what it made, the backups, what comes next. */
export function doneLines(
  destination: string,
  plan: ServerPlan,
  made: string[],
  path: string,
  identity?: string,
): string[] {
  const url = `https://${plan.address}`;
  const sshTo = `ssh ${identity ? `-i ${identity} ` : ''}${destination}`;
  const ca = `${plan.name}-ca.crt`;
  const app = plan.web ? plan.appOrigin : undefined;
  const appHost = app && new URL(app).hostname;
  return [
    `${destination} is ready to run ${plan.name}: the API and the console at ${url}${app ? `, the web app at ${app}` : ''}.`,
    ...(made.length
      ? [
          `Added ${made.join(', ')} to ${path}. Keep a copy of the file offline, APE_BACKUP_KEY above all: without it no backup can be read.`,
        ]
      : []),
    `Backups: every night at 08:30 and a restore test on Sundays at 09:30, server time; on the server, journalctl -t ${plan.name}-backup shows what they said.`,
    `Next: ape deploy ships the product (before its first deploy, ${url} answers 502 Bad Gateway).`,
    ...(plan.tls === 'internal'
      ? [
          `${url}${app ? ` and ${app} use` : ' uses'} Caddy's own certificate authority: a browser or another client trusts it once it trusts ${ca}, saved with`,
          `  ${sshTo} sudo docker compose -f ${stackDir(plan.name)}/compose.yml exec -T caddy cat /data/caddy/pki/authorities/local/root.crt > ${ca}`,
        ]
      : [
          `Point ${plan.address}'s DNS${appHost && appHost !== plan.address ? ` and ${appHost}'s` : ''} at the server: Caddy gets the certificates from Let's Encrypt once it does.`,
        ]),
  ];
}
