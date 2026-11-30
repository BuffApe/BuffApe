import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parseEnv } from 'node:util';
import { type EntityManager, MikroORM } from '@mikro-orm/postgresql';

const defaults: Record<string, string> = {
  DATABASE_URL: 'postgres://buffcore:buffcore-dev@localhost:4332/buffcore',
  REDIS_URL: 'redis://localhost:4379',
  APE_S3_ENDPOINT: 'http://localhost:4390',
  APE_S3_ACCESS_KEY: 'buffcore-dev',
  APE_S3_SECRET_KEY: 'buffcore-dev-secret',
  APE_S3_BUCKET: 'buffcore',
};

/** Environment, repository files, then dev defaults only in BuffCore's own workspace. */
export function testService(key: string, from = process.cwd()): string {
  if (process.env[key]) return process.env[key];
  let root = resolve(from);
  while (!existsSync(join(root, 'pnpm-workspace.yaml')) && dirname(root) !== root) {
    root = dirname(root);
  }
  const workspace = existsSync(join(root, 'pnpm-workspace.yaml'));
  if (!workspace) root = resolve(from);
  const examples = process.env.APE_CODEX_EXAMPLES;
  let settings = [join(root, '.env'), join(root, '.env.example')];
  if (examples) {
    const offset = relative(process.env.APE_CODEX_EXAMPLES_ROOT || root, root);
    const inside = !isAbsolute(offset) && offset !== '..' && !offset.startsWith(`..${sep}`);
    settings = inside ? [join(examples, offset, '.env.example')] : [];
  }
  for (const file of settings) {
    if (!workspace || !existsSync(file)) continue;
    const value = parseEnv(readFileSync(file, 'utf8'))[key];
    if (value) return value;
  }
  const manifest = join(root, 'package.json');
  if (
    workspace &&
    existsSync(manifest) &&
    JSON.parse(readFileSync(manifest, 'utf8')).name === 'buffcore' &&
    defaults[key]
  )
    return defaults[key];
  // The prefix is optional; an absent prefix must not select another product's services.
  if (key === 'APE_REDIS_PREFIX') return '';
  throw new Error(`Set ${key} in the environment or ${join(root, '.env')}.`);
}

let swept = false;

/**
 * The real clock, read once when this module loads. Test databases are named and aged by it,
 * so a test that fakes `Date` afterwards neither renames its database nor ages another's.
 */
const realNow = Date.now.bind(Date);

/**
 * Only BuffCore's exact names qualify. Legacy names and, for databases, time-named ones too
 * must have no connections: a database in use is never dropped. A schema's `connected` only
 * says another connection exists in the shared database, so there age alone decides.
 */
function stale(name: string, connected: boolean, schema: boolean): boolean {
  const match = /^test_(?:([0-9a-z]{6})_)?[0-9a-f]{10}$/.exec(name);
  if (!match || match[0] !== name) return false;
  const time = match[1];
  if (!time) return !connected;
  const created = Number.parseInt(time, 36);
  const now = realNow() / 1000;
  return (
    created >= Date.UTC(2026, 0, 1) / 1000 &&
    created <= now &&
    now - created > 86_400 &&
    (schema || !connected)
  );
}

async function sweep(em: EntityManager, schema: boolean): Promise<void> {
  if (swept) return;
  swept = true;
  try {
    const rows = await em.execute<{ name: string; connected: boolean }[]>(
      schema
        ? `select nspname as name, exists (
            select 1 from pg_stat_activity where datname = current_database()
            and pid <> pg_backend_pid()) as connected
           from pg_namespace where starts_with(nspname, 'test_')`
        : `select datname as name, exists (
            select 1 from pg_stat_activity a where a.datname = d.datname) as connected
           from pg_database d where starts_with(datname, 'test_')
           and not datistemplate and datname <> current_database()`,
    );
    for (const { name, connected } of rows) {
      if (!stale(name, connected, schema)) continue;
      const quoted = `"${name.replaceAll('"', '""')}"`;
      await em
        .execute(
          `drop ${schema ? 'schema' : 'database'} if exists ${quoted}${schema ? ' cascade' : ''}`,
        )
        .catch(() => undefined);
    }
  } catch {
    // A restricted test role may not read the catalog; cleanup must not stop the test.
  }
}

/** Trusted core extensions belong to the database, not to a throwaway schema. */
async function prepareExtensions(em: EntityManager): Promise<void> {
  await em.transactional(async (tx) => {
    await tx.execute("select pg_advisory_xact_lock(hashtext('buffcore:test-extensions'))");
    for (const extension of ['citext', 'pg_trgm']) {
      const [installed] = await tx.execute<{ schema: string }[]>(
        'select n.nspname as schema from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = ?',
        [extension],
      );
      if (installed && installed.schema !== 'public') {
        throw new Error(
          `Extension "${extension}" is installed in schema "${installed.schema}"; shared-store tests require it in "public".`,
        );
      }
      await tx.execute(`create extension if not exists ${extension} with schema public`);
    }
  });
}

async function createStore(em: EntityManager, url: URL, name: string): Promise<boolean> {
  try {
    await em.execute(`create database ${name}`);
    url.pathname = `/${name}`;
    return false;
  } catch (error) {
    if ((error as { code?: string }).code !== '42501') throw error;
    await prepareExtensions(em.fork());
    await em.execute(`create schema ${name}`);
    url.searchParams.set('schema', name);
    // pg clients outside MikroORM (the sign-in library) read startup options instead.
    url.searchParams.set(
      'options',
      `${url.searchParams.get('options') ?? ''} -c search_path=${name},public`.trim(),
    );
    return true;
  }
}

/** Set up or drop a test store without holding an administration connection between them. */
async function withTestAdmin<T>(
  adminUrl: string,
  run: (em: EntityManager) => Promise<T>,
): Promise<T> {
  const admin = await MikroORM.init({
    clientUrl: adminUrl,
    entities: [],
    discovery: { warnWhenNoEntities: false },
    ensureDatabase: false,
    pool: { min: 0, max: 1 },
  });
  try {
    return await run(admin.em);
  } finally {
    await admin.close();
  }
}

/**
 * A throwaway database, or a schema in the supplied database when CREATEDB is refused.
 * Its name carries the real time from when this module loaded, not a clock a test has faked.
 * Callers close their connections before dropping it. Tests never touch real data.
 */
export async function createTestDatabase(
  adminUrl = testService('DATABASE_URL'),
): Promise<{ url: string; drop: () => Promise<void> }> {
  const name = `test_${Math.floor(realNow() / 1000).toString(36)}_${randomBytes(5).toString('hex')}`;
  const url = new URL(adminUrl);
  const schema = await withTestAdmin(adminUrl, async (em) => {
    const schema = await createStore(em, url, name);
    await sweep(em, schema);
    return schema;
  });
  return {
    url: url.toString(),
    drop: () =>
      withTestAdmin(adminUrl, async (em) => {
        await em.execute(
          schema
            ? `drop schema if exists ${name} cascade`
            : `drop database if exists ${name} with (force)`,
        );
      }),
  };
}
