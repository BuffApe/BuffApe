import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { parseEnv } from 'node:util';
import { StorageError } from '@buffcore/storage';
import { afterAll, describe, expect, it } from 'vitest';
import { postgresImage } from './commands/pg-tools.ts';
import { checkTheBucket } from './commands/server/bucket.ts';
import { caddyfile, consolePolicy } from './commands/server/caddyfile.ts';
import { composeFile, cronFile, envFile, type ServerPlan } from './commands/server/files.ts';
import {
  SCRIPT_COMMAND,
  SSH_RULE,
  SSH_STEP,
  SSHD_FILE,
  setupScript,
} from './commands/server/script.ts';
import {
  doneLines,
  pinImage,
  planFor,
  serverSetup,
  settingsFor,
  siteOf,
} from './commands/server/setup.ts';
import { sshArgs } from './commands/server/ssh.ts';
import { findRoot } from './project.ts';

const images = () => ({ postgres: 'pgvector/pgvector:0.8.7-pg18', redis: 'redis:8.8.3-alpine' });
/** The playground declares no pages; reading its composition is slow, so tests skip it. */
const noPages = async () => [];

const plan: ServerPlan = {
  name: 'shop',
  address: 'shop.example.test',
  tls: 'letsencrypt',
  images: images(),
  services: [
    { name: 'api', entry: 'apps/api/src/server.ts' },
    { name: 'worker', entry: 'apps/api/src/worker.ts' },
  ],
};
const dirs: string[] = [];
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'ape-server-'));
  dirs.push(dir);
  return dir;
};
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** A made-up bucket, made-up Turnstile keys and, unless left out, made-up secrets. */
function settingsFile(dir: string, extra = ''): string {
  const path = join(dir, 'production.env');
  writeFileSync(
    path,
    [
      'APE_S3_ENDPOINT=https://bucket.example.test',
      'APE_S3_BUCKET=backups',
      'APE_S3_ACCESS_KEY=made-up-access',
      'APE_S3_SECRET_KEY=made-up-secret',
      // Production needs sign-up's bot check (made up).
      'TURNSTILE_SITE_KEY=made-up-site-key',
      'TURNSTILE_SECRET_KEY=made-up-turnstile-secret',
      extra,
    ].join('\n'),
  );
  return path;
}

describe('the address', () => {
  it('is one domain (Let’s Encrypt) or one network-only address (Caddy’s own authority)', () => {
    expect(siteOf({ domain: 'Shop.Example.test' })).toEqual({
      address: 'shop.example.test',
      tls: 'letsencrypt',
    });
    expect(siteOf({ networkOnly: '192.0.2.10' })).toEqual({
      address: '192.0.2.10',
      tls: 'internal',
    });
    expect(() => siteOf({})).toThrow(/--domain .* or --network-only/);
    expect(() => siteOf({ domain: 'a.test', networkOnly: '192.0.2.1' })).toThrow(/Name one/);
  });

  it('refuses an IP address as a domain, and anything that is no address', () => {
    expect(() => siteOf({ domain: '192.0.2.10' })).toThrow(/takes --network-only/);
    expect(() => siteOf({ domain: 'localhost' })).toThrow(/not a domain/);
    expect(() => siteOf({ networkOnly: 'shop.test; rm -rf /' })).toThrow(/not a domain or/);
  });
});

describe('the plan', () => {
  it("runs the playground's API and worker from its root, with its development images", async () => {
    const got = await planFor(findRoot(), siteOf({ networkOnly: '192.0.2.10' }), images, noPages);
    expect(got).toMatchObject({ name: 'playground', images: images() });
    expect(got.services).toEqual([
      { name: 'api', entry: 'src/server.ts' },
      { name: 'worker', entry: 'src/worker.ts' },
    ]);
  });

  it("takes a product's processes from apps/api, and refuses one named like the stack's", async () => {
    const root = tempDir();
    // A folder each: a config once imported stays as it was.
    const product = (folder: string, processes: string) => {
      mkdirSync(join(root, folder), { recursive: true });
      writeFileSync(
        join(root, folder, 'buffcore.config.ts'),
        `export default { name: 'shop', buffcore: '0.6.0', platforms: ['web'], locales: ['en'], features: [], processes: ${processes} };`,
      );
      return join(root, folder);
    };
    const got = await planFor(
      product('.', "[{ name: 'speech', entry: 'src/speech.ts' }]"),
      siteOf({ domain: 'shop.example.test' }),
      images,
    );
    expect(got.services).toEqual([
      { name: 'api', entry: 'apps/api/src/server.ts' },
      { name: 'speech', entry: 'apps/api/src/speech.ts' },
    ]);
    expect(got.containers).toBeUndefined();
    const counter = `{ name: 'counter', image: 'c:1@sha256:${'e'.repeat(64)}', health: ['true'], size: { cpus: 1, memoryMb: 64 } }`;
    const speech = `{ name: 'speech', entry: 'src/speech.ts', size: { cpus: 2, memoryMb: 2048 }, count: 1 }`;
    const sized = await planFor(
      product('sized', `[${speech}, ${counter}]`),
      siteOf({ domain: 'shop.example.test' }),
      images,
    );
    expect(sized.services[1]).toEqual({
      name: 'speech',
      entry: 'apps/api/src/speech.ts',
      size: { cpus: 2, memoryMb: 2048 },
      count: 1,
    });
    expect(sized.containers?.map((c) => c.name)).toEqual(['counter']);
    mkdirSync(join(root, 'again'));
    writeFileSync(
      join(root, 'again', 'buffcore.config.ts'),
      "export default { name: 'shop', buffcore: '0.6.0', platforms: ['web'], locales: ['en'], features: [], processes: [{ name: 'redis', entry: 'src/r.ts' }] };",
    );
    await expect(
      planFor(join(root, 'again'), siteOf({ domain: 'a.test' }), images),
    ).rejects.toThrow(/can't be named redis/);
  });
});

describe('the settings', () => {
  it('makes the missing secrets, and the server gets the file plus what setup decides', () => {
    const path = settingsFile(
      tempDir(),
      'APE_ENV=development\nDATABASE_URL=postgres://elsewhere.test/db\nSHOP_FLAG=on',
    );
    const { made, server } = settingsFor(path, plan);
    expect(Object.keys(made)).toEqual([
      'APE_AUTH_SECRET',
      'APE_ENCRYPTION_KEY',
      'APE_BACKUP_KEY',
      'APE_DB_PASSWORD',
    ]);
    const env = parseEnv(server) as Record<string, string>;
    expect(env).toMatchObject({
      APE_ENV: 'production',
      APE_HOST: '127.0.0.1',
      APE_API_PORT: '4300',
      APE_API_URL: 'https://shop.example.test',
      APE_ADMIN_URL: 'https://shop.example.test',
      APE_APP_URL: 'https://shop.example.test',
      DATABASE_URL: `postgres://shop:${made.APE_DB_PASSWORD}@127.0.0.1:5432/shop`,
      REDIS_URL: 'redis://127.0.0.1:6379',
      APE_S3_SECRET_KEY: 'made-up-secret',
      APE_BACKUP_KEY: made.APE_BACKUP_KEY,
      SHOP_FLAG: 'on',
    });
    expect(server).toContain("APE_S3_SECRET_KEY='made-up-secret'\n");
    // Nothing is written to the person's file until setup goes ahead.
    expect(readFileSync(path, 'utf8')).not.toContain('APE_BACKUP_KEY');
  });

  it('keeps the secrets the file has, and a web app served elsewhere', () => {
    const key = randomBytes(32).toString('base64');
    const path = settingsFile(
      tempDir(),
      `APE_BACKUP_KEY=${key}\nAPE_DB_PASSWORD=made-up-db\nAPE_APP_URL=https://app.example.test`,
    );
    const { made, server, appOrigin } = settingsFor(path, plan);
    expect(Object.keys(made)).toEqual(['APE_AUTH_SECRET', 'APE_ENCRYPTION_KEY']);
    expect(parseEnv(server)).toMatchObject({
      APE_BACKUP_KEY: key,
      APE_APP_URL: 'https://app.example.test',
      DATABASE_URL: 'postgres://shop:made-up-db@127.0.0.1:5432/shop',
    });
    // The console shows that web app in its preview frame.
    expect(appOrigin).toBe('https://app.example.test');
    expect(settingsFor(settingsFile(tempDir()), plan).appOrigin).toBeUndefined();
  });

  it('runs staging when the file says so, production otherwise, and tells the console which', () => {
    const staging = settingsFor(settingsFile(tempDir(), 'APE_ENV=staging'), plan);
    expect(parseEnv(staging.server)).toMatchObject({ APE_ENV: 'staging' });
    expect(staging.console).toEqual({
      apiUrl: 'https://shop.example.test',
      appUrl: 'https://shop.example.test',
      environment: 'staging',
    });
    for (const asked of ['development', 'test', 'production']) {
      const decided = settingsFor(settingsFile(tempDir(), `APE_ENV=${asked}`), plan);
      expect(parseEnv(decided.server)).toMatchObject({ APE_ENV: 'production' });
    }
    // Caddy answers /console.json itself, from those settings: one image's console runs in both.
    const file = caddyfile({ ...plan, console: staging.console });
    expect(file).toContain(
      '\thandle /console.json {\n\t\theader Content-Type application/json\n\t\theader Cache-Control no-store\n\t\trespond `{"apiUrl":"https://shop.example.test","appUrl":"https://shop.example.test","environment":"staging"}` 200\n\t}\n\thandle {',
    );
    expect(caddyfile(plan)).not.toContain('console.json');
  });

  it('takes a deploy key for --local, and refuses one that is not an Ed25519 public key', () => {
    const key = randomBytes(32).toString('base64');
    const path = settingsFile(tempDir(), `APE_DEPLOY_PUBLIC_KEY=${key}`);
    expect(parseEnv(settingsFor(path, plan).server)).toMatchObject({ APE_DEPLOY_PUBLIC_KEY: key });
    const bad = settingsFile(tempDir(), 'APE_DEPLOY_PUBLIC_KEY=c2hvcnQ=');
    expect(() => settingsFor(bad, plan)).toThrow(
      /APE_DEPLOY_PUBLIC_KEY must be an Ed25519 public key/,
    );
  });

  it("refuses BuffCore's example secrets, which production never runs with", () => {
    const example = settingsFile(
      tempDir(),
      'APE_AUTH_SECRET=development-only-auth-secret-change-me-0123456789',
    );
    expect(() => settingsFor(example, plan)).toThrow(/APE_AUTH_SECRET: is an example value/);
  });

  it('refuses no file, no bucket, a bad key or a value .env cannot keep, naming keys only', () => {
    const dir = tempDir();
    expect(() => settingsFor(join(dir, 'none.env'), plan)).toThrow(
      /No .*none\.env: make it .* Make the bucket first: nothing makes it for you\./,
    );
    const bare = join(dir, 'bare.env');
    writeFileSync(bare, 'APE_S3_ENDPOINT=https://bucket.example.test\n');
    expect(() => settingsFor(bare, plan)).toThrow(
      'must name the bucket for uploads and backups (APE_S3_BUCKET, APE_S3_ACCESS_KEY, APE_S3_SECRET_KEY missing): an S3-compatible bucket at another provider',
    );
    const same = randomBytes(32).toString('base64');
    const twice = settingsFile(dir, `APE_ENCRYPTION_KEY=${same}\nAPE_BACKUP_KEY=${same}`);
    expect(() => settingsFor(twice, plan)).toThrow(/must not be APE_ENCRYPTION_KEY/);
    const quoted = settingsFile(dir, 'SHOP_NOTE="it\'s here"');
    expect(() => settingsFor(quoted, plan)).toThrow("SHOP_NOTE holds a ' or a line break");
    expect(() => settingsFor(quoted, plan)).not.toThrow(/it's here/);
    expect(envFile({ A_B: 'x$y' })).toBe("A_B='x$y'\n");
  });
});

describe('what the server gets', () => {
  it('runs everything on 127.0.0.1 in the host network, publishing no port', () => {
    const compose = composeFile(plan);
    expect(compose).not.toMatch(/^\s+ports:/m);
    expect(compose.match(/network_mode: host/g)).toHaveLength(4); // postgres, redis, caddy, x-app
    expect(compose).toContain('command: [postgres, -c, listen_addresses=127.0.0.1]');
    expect(compose).toContain('command: [redis-server, --bind, 127.0.0.1]');
    expect(compose).toContain('image: pgvector/pgvector:0.8.7-pg18');
    // biome-ignore lint/suspicious/noTemplateCurlyInString: Compose's own interpolation, from .env
    expect(compose).toContain('POSTGRES_PASSWORD: ${APE_DB_PASSWORD:?run ape server setup}');
  });

  it("runs the product's image, never one pulled from a registry, and ape for one-off commands", () => {
    const compose = composeFile(plan);
    expect(compose).toContain('  image: shop # ');
    expect(compose).toContain('  pull_policy: never');
    expect(compose).toContain('    command: ["node", "apps/api/src/server.ts"]');
    expect(compose).toContain('    command: ["node", "apps/api/src/worker.ts"]');
    expect(compose).not.toContain('tsx');
    const ape = compose.slice(compose.indexOf('  ape:'));
    expect(ape).toContain('profiles: [tools]');
    expect(ape).toContain('APE_PG_IMAGE: pgvector/pgvector:0.8.7-pg18');
    expect(ape).toContain('/var/run/docker.sock:/var/run/docker.sock');
    // Only the one-off service may start containers.
    expect(compose.split('\n').filter((line) => line.includes('docker.sock'))).toHaveLength(1);
  });

  it('runs the containers on a network of their own, each port on 127.0.0.1, with sizes, counts and volumes', () => {
    const withContainers: ServerPlan = {
      ...plan,
      services: [
        { name: 'api', entry: 'apps/api/src/server.ts' },
        {
          name: 'worker',
          entry: 'apps/api/src/worker.ts',
          size: { cpus: 1, memoryMb: 768 },
          count: 2,
        },
      ],
      containers: [
        {
          name: 'counter',
          build: 'services/counter',
          port: 4410,
          health: ['python', 'health.py'],
          volume: '/data',
          size: { cpus: 0.25, memoryMb: 128 },
        },
      ],
    };
    const compose = composeFile(withContainers);
    const worker = compose.slice(compose.indexOf('  worker:'), compose.indexOf('  counter:'));
    expect(worker).toContain('    cpus: 1\n    mem_limit: 768m\n    scale: 2\n');
    // The API declares no size: it runs unlimited, as before sizes.
    const api = compose.slice(compose.indexOf('  api:'), compose.indexOf('  worker:'));
    expect(api).not.toMatch(/cpus|mem_limit|scale/);
    const counter = compose.slice(compose.indexOf('  counter:'), compose.indexOf('  ape:'));
    expect(counter).toContain('    image: shop-counter\n    pull_policy: never\n');
    expect(counter).toContain('    ports: ["127.0.0.1:4410:4410"]\n');
    expect(counter).not.toContain('network_mode');
    expect(counter).not.toContain('env_file');
    expect(compose.endsWith('  caddy:\n  counter:\n    name: shop-counter\n')).toBe(true);
    // Setup starts the product's services only once every image deploy loads is here, and
    // removes a process's container once it is no longer declared.
    expect(setupScript(withContainers)).toContain(
      'if docker image inspect shop shop-counter >/dev/null 2>&1; then\n  docker compose up -d --wait --quiet-pull --remove-orphans\nelse',
    );
  });

  it("serves the API's paths and the console's files over HTTPS", () => {
    const domain = caddyfile(plan);
    expect(domain).toContain('shop.example.test {');
    expect(domain).not.toContain('tls internal');
    expect(domain).toContain('@api path /v1/* /health /mcp /mcp/* /.well-known/*');
    expect(domain).toContain('reverse_proxy 127.0.0.1:4300');
    expect(domain).toContain('try_files {path} /index.html');
    const network = caddyfile({ ...plan, address: '192.0.2.10', tls: 'internal' });
    expect(network).toContain('192.0.2.10 {\n\ttls internal');
  });

  it('backs up every night and tests a restore every week, into the journal', () => {
    const lines = cronFile(plan).split('\n');
    const runs = lines.filter((l) => /^\d/.test(l));
    expect(runs).toEqual([
      '30 8 * * * root cd /srv/shop && docker compose run --rm -T ape backup 2>&1 | logger -t shop-backup',
      '30 9 * * 0 root cd /srv/shop && docker compose run --rm -T ape backup test 2>&1 | logger -t shop-backup',
    ]);
    expect(cronFile(plan).endsWith('\n')).toBe(true);
  });

  it('keeps a rule already letting SSH in, and lets SSH in before the firewall turns on', () => {
    const rule = new RegExp(SSH_RULE);
    for (const kept of [
      'ufw allow from 192.0.2.0/24 to any port 22 proto tcp',
      'ufw allow 22/tcp',
      'ufw allow 22',
      'ufw limit 22/tcp',
      'ufw allow OpenSSH',
    ])
      expect(kept).toMatch(rule);
    for (const other of ['ufw deny 22/tcp', 'ufw allow 2222/tcp', 'ufw allow 80/tcp'])
      expect(other).not.toMatch(rule);
    const script = setupScript(plan);
    expect(script.indexOf('ufw allow 22/tcp')).toBeLessThan(script.indexOf('ufw --force enable'));
    expect(script).toContain('ufw allow 80/tcp');
    expect(script).toContain('ufw allow 443 ');
    expect(script).toContain("cat > /etc/cron.d/shop <<'APE_FILE'");
    expect(script).not.toMatch(/set -[a-z]*x/);
  });

  it('turns SSH to keys only and root login off, checked before reloading, never locking out a root session', () => {
    const script = setupScript(plan);
    expect(script).toContain(SSH_STEP);
    const order = [
      `> ${SSHD_FILE}`,
      'if ! sshd -t; then',
      `  rm -f ${SSHD_FILE}`,
      'systemctl reload ssh',
    ].map((step) => script.indexOf(step));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(order.every((at) => at > 0)).toBe(true);
    for (const line of [
      'PasswordAuthentication no',
      'KbdInteractiveAuthentication no',
      'PermitRootLogin $root_login',
    ])
      expect(SSH_STEP).toContain(line);
    // Setup that came in as root keeps root's key login: the next setup or deploy gets in.
    expect(SSH_STEP).toContain(
      'if [ "$login" = root ]; then root_login=prohibit-password; else root_login=no; fi',
    );
    expect(SSH_STEP).not.toContain('systemctl restart');
  });

  it('installs security updates every day', () => {
    const script = setupScript(plan);
    expect(script).toContain('dpkg -s unattended-upgrades');
    expect(script).toContain(`'APT::Periodic::Unattended-Upgrade "1";'`);
  });

  it('sends the console its security headers, with a policy for what it loads', () => {
    const file = caddyfile(plan);
    const console = file.slice(file.indexOf('\thandle {'));
    for (const header of [
      'Strict-Transport-Security "max-age=31536000"',
      'X-Content-Type-Options "nosniff"',
      'X-Frame-Options "DENY"',
      'Referrer-Policy "same-origin"',
    ])
      expect(console).toContain(header);
    // The API's paths get the API's own headers, never a second set.
    expect(file.slice(file.indexOf('handle @api'), file.indexOf('\thandle {'))).not.toContain(
      'header',
    );
    const policy = consolePolicy(plan);
    expect(console).toContain(`Content-Security-Policy "${policy}"`);
    expect(policy).toBe(
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    );
    // Push on: Firebase's worker scripts and token registration. A web app elsewhere: its frame.
    const more = consolePolicy({ ...plan, push: true, appOrigin: 'https://app.example.test' });
    expect(more).toContain("script-src 'self' https://www.gstatic.com;");
    expect(more).toContain(
      "connect-src 'self' https://firebaseinstallations.googleapis.com https://fcmregistrations.googleapis.com;",
    );
    expect(more).toContain("frame-src 'self' https://app.example.test;");
  });

  it('runs every image of the stack by its digest', () => {
    const compose = composeFile({
      ...plan,
      images: {
        postgres: `pg:18@sha256:${'a'.repeat(64)}`,
        redis: `redis:8@sha256:${'b'.repeat(64)}`,
      },
    });
    const images = [...compose.matchAll(/^\s+image: (\S+)/gm)].map((m) => m[1]);
    expect(images).toHaveLength(4);
    for (const image of images.filter((i) => i !== 'shop'))
      expect(image).toMatch(/@sha256:[0-9a-f]{64}$/);
    expect(pinImage('redis:8.8.3-alpine', () => ['redis@sha256:abc', 'other@sha256:x'])).toBe(
      'redis:8.8.3-alpine@sha256:abc',
    );
    expect(pinImage('pgvector/pgvector:0.8.7-pg18', () => ['pgvector/pgvector@sha256:def'])).toBe(
      'pgvector/pgvector:0.8.7-pg18@sha256:def',
    );
    expect(pinImage('pg:18@sha256:kept', () => [])).toBe('pg:18@sha256:kept');
    expect(() => pinImage('pg:18', () => [])).toThrow(/Docker here has no pg:18 to pin/);
  });
});

describe('ape server setup', () => {
  it('sends the settings on their own into a root-only file, then the script; again, the same', async () => {
    const root = findRoot();
    const path = settingsFile(tempDir());
    const calls: { command: string; input: string }[] = [];
    // What the server says of other products' stacks: another product's at first.
    let others = 'other=blog\n';
    const log: string[] = [];
    const deps = {
      root,
      images,
      pages: noPages,
      remote: (destination: string, identity?: string) => {
        expect([destination, identity]).toEqual(['ape@192.0.2.10', 'made-up-key']);
        return async (command: string, input: string | Readable) => {
          calls.push({ command, input: String(input) });
        };
      },
      read: () => async () => others,
      log: (line: string) => log.push(line),
      bucket: async () => {},
    };
    const options = { networkOnly: '192.0.2.10', env: path, identity: 'made-up-key' };
    // Another product's stack there: refused before anything is sent or made.
    await expect(serverSetup('ape@192.0.2.10', options, deps)).rejects.toThrow(
      /^ape@192\.0\.2\.10 already runs blog \(\/srv\/blog\): a server runs one product.*for playground\. Nothing was changed\.$/,
    );
    expect(calls).toEqual([]);
    expect(readFileSync(path, 'utf8')).not.toContain('APE_BACKUP_KEY');
    others = '';
    await serverSetup('ape@192.0.2.10', options, deps);
    const kept = parseEnv(readFileSync(path, 'utf8')) as Record<string, string>;
    const secrets = ['APE_AUTH_SECRET', 'APE_ENCRYPTION_KEY', 'APE_BACKUP_KEY', 'APE_DB_PASSWORD']
      .map((key) => kept[key] as string)
      .concat('made-up-secret', 'made-up-access');
    expect(secrets.every(Boolean)).toBe(true);

    const [upload, script] = calls;
    expect(upload?.command).toBe(
      "sudo install -d -m 755 /srv/playground && sudo sh -c 'umask 077 && cat > /srv/playground/.env.new'",
    );
    expect(parseEnv(upload?.input ?? '')).toMatchObject({ APE_BACKUP_KEY: kept.APE_BACKUP_KEY });
    expect(script?.command).toBe(SCRIPT_COMMAND);
    expect(script?.input).toContain('mv -f "$dir/.env.new" "$dir/.env"');
    for (const secret of secrets) {
      expect(upload?.command).not.toContain(secret);
      expect(script?.input).not.toContain(secret);
      expect(log.join('\n')).not.toContain(secret);
    }
    expect(log.join('\n')).toContain('Added APE_AUTH_SECRET, APE_ENCRYPTION_KEY, APE_BACKUP_KEY');
    expect(log.join('\n')).toContain('ssh -i made-up-key ape@192.0.2.10 sudo docker compose');

    await serverSetup('ape@192.0.2.10', options, deps);
    expect(calls[2]?.input).toBe(upload?.input);
    expect(calls[3]?.input).toBe(script?.input);
    expect(log.join('\n').match(/Added /g)).toHaveLength(1);
  });

  it('refuses a destination that ssh would read as an option', async () => {
    await expect(serverSetup('-oProxyCommand=x', { domain: 'a.test' })).rejects.toThrow(
      /not an SSH destination/,
    );
  });
});

describe('the web app', () => {
  const web: ServerPlan = { ...plan, web: true };

  it('is served beside the console on 8443 unless the file names its own HTTPS address', () => {
    const decided = settingsFor(settingsFile(tempDir()), web);
    expect(parseEnv(decided.server)).toMatchObject({
      APE_API_URL: 'https://shop.example.test',
      APE_APP_URL: 'https://shop.example.test:8443',
    });
    expect(decided.appOrigin).toBe('https://shop.example.test:8443');
    expect(decided.console.appUrl).toBe('https://shop.example.test:8443');
    const own = settingsFor(settingsFile(tempDir(), 'APE_APP_URL=https://app.example.test'), web);
    expect(own.appOrigin).toBe('https://app.example.test');
    for (const bad of [
      'https://shop.example.test',
      'http://shop.example.test:8443',
      'https://app.example.test/path',
    ])
      expect(() => settingsFor(settingsFile(tempDir(), `APE_APP_URL=${bad}`), web)).toThrow(
        /must be the web app's own HTTPS address on this server.*leave it out for https:\/\/shop\.example\.test:8443/,
      );
    // A product without a web app keeps the console's address, as before.
    expect(parseEnv(settingsFor(settingsFile(tempDir()), plan).server).APE_APP_URL).toBe(
      'https://shop.example.test',
    );
  });

  it("is its own site in the Caddyfile: the app's files over HTTPS, framed only by the console", () => {
    const site = { ...web, appOrigin: 'https://shop.example.test:8443' };
    const file = caddyfile(site);
    const app = file.slice(file.indexOf('https://shop.example.test:8443 {'));
    expect(app).toContain(
      '\troot * /srv/app\n\ttry_files {path} {path}.html /index.html\n\tfile_server\n}',
    );
    expect(app).toContain(
      `Content-Security-Policy "frame-ancestors 'self' https://shop.example.test"`,
    );
    expect(app).toContain('Strict-Transport-Security "max-age=31536000"');
    // The console frames it, so never DENY; the API stays at the console's address.
    expect(app).not.toContain('X-Frame-Options');
    expect(app).not.toContain('reverse_proxy');
    expect(app).not.toContain('tls internal');
    expect(consolePolicy(site)).toContain("frame-src 'self' https://shop.example.test:8443;");
    const network = caddyfile({ ...site, tls: 'internal', appOrigin: 'https://192.0.2.10:8443' });
    expect(network).toContain('https://192.0.2.10:8443 {\n\ttls internal\n');
    expect(caddyfile(plan)).not.toContain('/srv/app');
    expect(composeFile(plan)).toContain('./admin:/srv/admin:ro, ./app:/srv/app:ro');
  });

  it("opens the firewall on the web app's port, and says where each part lives", () => {
    const site = { ...web, appOrigin: 'https://shop.example.test:8443' };
    const script = setupScript(site);
    expect(script).toContain('ufw allow 443 >/dev/null\nufw allow 8443 >/dev/null\n');
    expect(script).toContain('install -d -m 755 "$dir" "$dir/admin" "$dir/app"');
    expect(setupScript({ ...web, appOrigin: 'https://app.example.test' })).not.toMatch(
      /ufw allow \d{4}/,
    );
    const said = doneLines('ape@192.0.2.10', site, [], 'production.env').join('\n');
    expect(said).toContain(
      'ready to run shop: the API and the console at https://shop.example.test, the web app at https://shop.example.test:8443.',
    );
    const elsewhere = { ...web, appOrigin: 'https://app.example.test' };
    expect(doneLines('ape@192.0.2.10', elsewhere, [], 'production.env').join('\n')).toContain(
      "Point shop.example.test's DNS and app.example.test's at the server",
    );
  });
});

describe('the bucket', () => {
  const bucket = {
    APE_S3_ENDPOINT: 'https://bucket.example.test',
    APE_S3_REGION: 'us-east-1',
    APE_S3_BUCKET: 'backups',
    APE_S3_ACCESS_KEY: 'made-up-access',
    APE_S3_SECRET_KEY: 'made-up-secret',
  };

  it('is checked before anything changes: refused when it answers no, said when unreachable', async () => {
    const log: string[] = [];
    const say = (line: string) => log.push(line);
    await checkTheBucket(bucket, 'production.env', say, async () => {});
    expect(log).toEqual([]);
    const missing = async () => {
      throw new StorageError('check bucket', 404, 'NoSuchBucket');
    };
    await expect(checkTheBucket(bucket, 'production.env', say, missing)).rejects.toThrow(
      /^The bucket backups at https:\/\/bucket\.example\.test refused production\.env's key \(Storage check bucket failed: NoSuchBucket \(404\)\): make the bucket.*Nothing was changed\.$/,
    );
    const offline = async () => {
      throw new TypeError('fetch failed');
    };
    await checkTheBucket(bucket, 'production.env', say, offline);
    expect(log).toEqual([
      "Warning: this computer can't reach the bucket backups at https://bucket.example.test (fetch failed). The server must, or the API's /health says storage is down.",
    ]);
    expect(log.join('\n')).not.toContain('made-up');
  });

  it('stops setup before anything is sent or written when it answers no', async () => {
    const path = settingsFile(tempDir());
    const calls: string[] = [];
    const refused = serverSetup(
      'ape@192.0.2.10',
      { networkOnly: '192.0.2.10', env: path },
      {
        root: findRoot(),
        images,
        pages: noPages,
        remote: () => async (command) => void calls.push(command),
        read: () => async () => '',
        log: () => {},
        bucket: async () => {
          throw new StorageError('check bucket', 403, 'AccessDenied');
        },
      },
    );
    await expect(refused).rejects.toThrow(/refused .*AccessDenied/);
    expect(calls).toEqual([]);
    expect(readFileSync(path, 'utf8')).not.toContain('APE_BACKUP_KEY');
  });
});

describe('ssh and the Postgres tools on the server', () => {
  it('never prompts, remembers a new server and refuses a changed one', () => {
    expect(sshArgs('ape@192.0.2.10', 'key', 'sudo bash -s')).toEqual([
      '-o',
      'BatchMode=yes',
      '-o',
      'StrictHostKeyChecking=accept-new',
      '-i',
      'key',
      'ape@192.0.2.10',
      'sudo bash -s',
    ]);
  });

  it('takes the Postgres image from APE_PG_IMAGE where no services file exists', () => {
    expect(postgresImage(join(tmpdir(), 'nowhere'), { APE_PG_IMAGE: 'pg:18' })).toBe('pg:18');
  });
});
