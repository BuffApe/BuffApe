// What `ape server setup` writes on a server, decided here and nowhere else: the stack's compose
// file, the backup cron and the settings file only root reads (Caddy's configuration is
// `caddyfile.ts`). Pure functions of the plan, so a test reads exactly what a server gets. The
// product's containers' services are `../services/compose.ts`'s, the same as in development.
import {
  type ContainerProcess,
  type Hardening,
  type ProcessSize,
  refuseDebugImport,
} from '@buffcore/config';
import { containerServices } from '../services/compose.ts';

/** Where the API listens on the server, on 127.0.0.1 only: Caddy is the way in. */
export const API_PORT = 4300;
/** The web app's port at the server's address when the settings file names no `APE_APP_URL`. */
export const APP_PORT = 8443;
/** How long a deploy lets each of the product's processes finish before it is killed. */
export const STOP_GRACE = '30s';
/**
 * Caddy's image: 2.11.4, the newest release at least two weeks old when S31 was built, by its
 * digest, so the server runs exactly this one.
 */
export const CADDY_IMAGE =
  'caddy:2.11.4-alpine@sha256:6aeddd44c3078b0f9a35206472a11420648a79c184603ef95957d0a20044cb2b';

export interface ServerPlan {
  /** The product's name: its folder (`/srv/<name>`), compose project, image and cron file. */
  name: string;
  /** The address people use: a domain, or an address only the server's network reaches. */
  address: string;
  /** A domain's certificate comes from Let's Encrypt; a network-only address's from Caddy itself. */
  tls: 'letsencrypt' | 'internal';
  /** The images of the product's development services by digest, so production runs the same. */
  images: { postgres: string; redis: string };
  /** The API and each Node process the product declares, its entry from the product's root. */
  services: { name: string; entry: string; size?: ProcessSize; count?: number }[];
  /** The containers the product declares. */
  containers?: readonly ContainerProcess[];
  /** Whether the product turns push on: the console then loads Firebase for pages on this device. */
  push?: boolean;
  /** Whether the product has a web app (`app/` or `apps/app/`): Caddy serves it at `appOrigin`. */
  web?: boolean;
  /** The web app's origin when it isn't the console's: the console shows it in a preview frame. */
  appOrigin?: string;
  /** `hardening` from buffcore.config.ts: the debug guard, and core dumps (off unless `coreDumps`). */
  hardening?: Hardening;
  /** The page door's paths the packages declare (`/docs/*`): Caddy sends them to the API too. */
  pages?: readonly string[];
  /**
   * Set when a package answers the root (`/` and every path nothing else answers): Caddy sends
   * the admin console's first parts (`/app`, `/people`, the product's own screens) to its files
   * and everything else to the API.
   */
  root?: { console: readonly string[] };
  /** What the console reads when it starts (`/console.json`): its addresses and environment. */
  console?: { apiUrl: string; appUrl: string; environment: string };
}

/**
 * The `hardening` a compose file was written for, on its own comment line (`# ape.hardening: `):
 * deploy refuses a server whose file says otherwise, or nothing (one from before hardening).
 */
export const hardeningMark = (h: Hardening | undefined) =>
  `refuseDebugOptions=${h?.refuseDebugOptions === true} coreDumps=${h?.coreDumps === true}`;
export const HARDENING_LINE = '# ape.hardening: ';

/** The stack's folder on the server. */
export const stackDir = (name: string) => `/srv/${name}`;

/** Shell lines printing `other=<name>` for each other product's stack on the server. */
export const otherProducts = (name: string) =>
  `for f in /srv/*/compose.yml; do n=\${f%/compose.yml}; n=\${n#/srv/}; if [ -f "$f" ] && [ "$n" != '${name}' ]; then echo "other=$n"; fi; done\n`;

/**
 * One product per server: setup and deploy take its ports (80, 443, the API's, Postgres and
 * Redis) and setup its firewall and SSH settings, so a server with another product is refused.
 */
export function refuseOtherProduct(output: string, destination: string, name: string): void {
  const other = output.match(/^other=(.+)$/m)?.[1]?.trim();
  if (other)
    throw new Error(
      `${destination} already runs ${other} (${stackDir(other)}): a server runs one product, since setup and deploy take its ports (80, 443, the API's, Postgres, Redis) and setup its firewall and SSH settings. Use another server for ${name}. Nothing was changed.`,
    );
}
/** The database and its owner: the product's name as a plain Postgres name. */
export const dbName = (name: string) => name.replaceAll('-', '_');

/** A YAML list of quoted strings. */
const list = (items: string[]) => `[${items.map((item) => JSON.stringify(item)).join(', ')}]`;

/**
 * A product's service: the API, a worker or another declared process, all from its image. Node runs
 * the product's TypeScript as it is (its built-in type stripping); BuffCore's packages are JavaScript
 * (in BuffCore's own repository, TypeScript the image runs through tsx: `image.ts`).
 */
function appService(
  { name, entry, size, count = 1 }: ServerPlan['services'][number],
  refuseDebug: boolean,
): string {
  const health = `fetch('http://127.0.0.1:${API_PORT}/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))`;
  return [
    `  ${name}:`,
    '    <<: *app',
    // With hardening.refuseDebugOptions, a module that needs no file refuses Node's debugging
    // and dump options before the entry loads (`debug-options.ts` in @buffcore/config).
    // --disable-sigusr1: no signal turns the inspector on in a running process either.
    `    command: ${list(['node', ...(refuseDebug ? ['--disable-sigusr1', `--import=${refuseDebugImport()}`] : []), entry])}`,
    // A declared size is its limit; without one it runs unlimited, as before sizes.
    ...(size ? [`    cpus: ${size.cpus}`, `    mem_limit: ${size.memoryMb}m`] : []),
    ...(count > 1 ? [`    scale: ${count}`] : []),
    ...(name === 'api'
      ? [
          '    healthcheck:',
          `      test: ${list(['CMD', 'node', '-e', health])}`,
          '      interval: 10s',
          '      start_period: 60s',
          '      retries: 3',
        ]
      : []),
  ].join('\n');
}

/** `/srv/<name>/compose.yml`: Postgres, Redis, Caddy, the product's services and `ape`. */
export function composeFile(plan: ServerPlan): string {
  const { name, images } = plan;
  const db = dbName(name);
  const coreDumps = plan.hardening?.coreDumps === true;
  const containers = containerServices(name, plan.containers, 'server', coreDumps);
  const refuseDebug = plan.hardening?.refuseDebugOptions === true;
  return `# ${name}'s production stack, from ape server setup (run it again to change this file).
# Every service shares the host's network and listens on 127.0.0.1 only, except Caddy on 80 and
# 443, so the firewall alone decides what reaches the server; the product's containers have a
# network of their own and publish their port on 127.0.0.1 only. The settings and secrets are in
# .env beside this file, which only root reads; the containers get none of them.
${HARDENING_LINE}${hardeningMark(plan.hardening)}
name: ${name}

x-logs: &logs
  logging:
    driver: local # rotated: at most 100 MB a container

# A deploy stops each of the product's processes gracefully: an init passes the stop signal on,
# and a process has this long to finish what it's doing (a request, a job) before it is killed.
x-stop: &stop
  init: true
  stop_grace_period: ${STOP_GRACE}

x-app: &app
  <<: [*logs, *stop]
  image: ${name} # the product's image, which ape deploy loads
  pull_policy: never # never from a registry: an image there with the same name must not run here
  network_mode: host
  env_file: .env
  restart: unless-stopped
${
  coreDumps
    ? ''
    : `  ulimits: { core: 0 } # a crash writes no core dump of the process's memory (hardening.coreDumps)
`
}  depends_on:
    postgres: { condition: service_healthy }
    redis: { condition: service_healthy }

services:
  postgres:
    <<: *logs
    image: ${images.postgres}
    network_mode: host
    command: [postgres, -c, listen_addresses=127.0.0.1]
    environment:
      POSTGRES_USER: ${db}
      POSTGRES_DB: ${db}
      POSTGRES_PASSWORD: \${APE_DB_PASSWORD:?run ape server setup}
    volumes: [postgres:/var/lib/postgresql]
    healthcheck:
      test: [CMD-SHELL, pg_isready -h 127.0.0.1 -U ${db} -d ${db}]
      interval: 2s
      retries: 30
    restart: unless-stopped

  redis:
    <<: *logs
    image: ${images.redis}
    network_mode: host
    command: [redis-server, --bind, 127.0.0.1]
    volumes: [redis:/data]
    healthcheck:
      test: [CMD, redis-cli, ping]
      interval: 2s
      retries: 30
    restart: unless-stopped

  caddy:
    <<: *logs
    image: ${CADDY_IMAGE}
    network_mode: host
    volumes: [./Caddyfile:/etc/caddy/Caddyfile:ro, ./admin:/srv/admin:ro, ./app:/srv/app:ro, caddy:/data]
    restart: unless-stopped

${[...plan.services.map((s) => appService(s, refuseDebug)), ...containers.services].join('\n\n')}

  # One-off commands, run by root only: docker compose run --rm ape <command> (the backup cron,
  # ape deploy's migrations). Backups run pg_dump in the Postgres image above, so that versions
  # match: this service may start containers, which the long-running ones never can.
  ape:
    <<: *app
    profiles: [tools]
    user: root # the image runs as node; only this service reaches Docker's socket
    entrypoint: [ape]
    restart: 'no'
    environment:
      APE_PG_IMAGE: ${images.postgres}
    volumes: [/var/run/docker.sock:/var/run/docker.sock]

volumes:
  postgres:
  redis:
  caddy:
${containers.volumes.map((volume) => `${volume}\n`).join('')}`;
}

/** Backups: every night at 08:30, a restore test on Sundays at 09:30 (the server's time). */
export const BACKUP_TIMES = { backup: '30 8 * * *', test: '30 9 * * 0' } as const;

/** `/etc/cron.d/<name>`: `ape backup` nightly and `ape backup test` weekly, into the journal. */
export function cronFile(plan: ServerPlan): string {
  const run = (command: string) =>
    `root cd ${stackDir(plan.name)} && docker compose run --rm -T ape ${command} 2>&1 | logger -t ${plan.name}-backup`;
  return `${[
    `# ${plan.name}'s backups, from ape server setup: one every night and a restore test every`,
    "# Sunday, in the server's time (UTC on cloud images). Each run is a row Operations > Status",
    `# shows; what they say is in the journal: journalctl -t ${plan.name}-backup`,
    'SHELL=/bin/sh',
    'PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
    `${BACKUP_TIMES.backup} ${run('backup')}`,
    `${BACKUP_TIMES.test} ${run('backup test')}`,
  ].join('\n')}\n`;
}

/**
 * The settings setup decides, over any the person's file sets: production (or staging), the API
 * on 127.0.0.1 behind Caddy, one address for the API and the console, the stack's Postgres and
 * Redis. The web app's address is the file's when it names one, else beside the console's on
 * `APP_PORT` (the console's own when the product has no web app).
 */
export function decidedEnv(
  plan: ServerPlan,
  file: Record<string, string | undefined>,
  dbPassword: string,
): Record<string, string> {
  const url = `https://${plan.address}`;
  const db = dbName(plan.name);
  return {
    // Production, or staging when the file says so: production's setup with sample data allowed.
    APE_ENV: file.APE_ENV === 'staging' ? 'staging' : 'production',
    APE_HOST: '127.0.0.1',
    APE_API_PORT: String(API_PORT),
    APE_API_URL: url,
    APE_ADMIN_URL: url,
    APE_APP_URL: file.APE_APP_URL ?? (plan.web ? `${url}:${APP_PORT}` : url),
    DATABASE_URL: `postgres://${db}:${encodeURIComponent(dbPassword)}@127.0.0.1:5432/${db}`,
    REDIS_URL: 'redis://127.0.0.1:6379',
  };
}

/**
 * `/srv/<name>/.env`: one `KEY='value'` a line. Single quotes keep a value as it is (Compose
 * reads `$` in any other); a value holding one, or a line break, is refused, naming only the key.
 */
export function envFile(values: Record<string, string>): string {
  return Object.entries(values)
    .map(([key, value]) => {
      if (!/^[A-Z_][A-Z0-9_]*$/.test(key)) throw new Error(`${key} is not a setting's name.`);
      if (/['\r\n]/.test(value)) {
        throw new Error(`${key} holds a ' or a line break, which the server's .env can't keep.`);
      }
      return `${key}='${value}'\n`;
    })
    .join('');
}
