import { createOrm, type MikroORM, migrateUp } from '@buffcore/db';
import { type BackupOptions, restoreBackup, testBackup } from '@buffcore/modules/ops';
import type { App } from '@buffcore/server';
import { createStorage } from '@buffcore/storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backupRestore, backupTest } from './commands/backup.ts';
import {
  backupMigrations,
  migrationLines,
  rehearseMigrations,
} from './commands/backup-migrations.ts';
import { pgTools } from './commands/pg-tools.ts';
import { volumeTools } from './commands/services/volumes.ts';
import { loadEnv, openApp } from './project.ts';

vi.mock('@buffcore/db', async (original) => ({
  ...(await original<typeof import('@buffcore/db')>()),
  createOrm: vi.fn(),
  migrateUp: vi.fn(),
}));
vi.mock('@buffcore/modules/ops', async (original) => ({
  ...(await original<typeof import('@buffcore/modules/ops')>()),
  restoreBackup: vi.fn(),
  testBackup: vi.fn(),
}));
vi.mock('@buffcore/storage', () => ({ createStorage: vi.fn(), ensureBucket: vi.fn() }));
vi.mock('./project.ts', () => ({
  findRoot: () => '/fake-product',
  openApp: vi.fn(),
  loadProduct: async () => ({}),
  loadEnv: vi.fn(),
}));
vi.mock('./commands/pg-tools.ts', () => ({ pgTools: vi.fn(), postgresImage: vi.fn() }));
vi.mock('./commands/services/volumes.ts', () => ({ volumeTools: vi.fn() }));

const LIVE = 'postgres://owner:private-password@localhost:4332/buffcore_br35f';
const PRIVATE = 'secret-person@example.test';
const sets = [
  {
    module: 'example',
    scope: 'app' as const,
    migrations: [{ name: 'next', up: 'sql', down: 'sql' }],
  },
];

function fakeOrm() {
  const state = { database: 'postgres' };
  const execute = vi.fn(async (sql: string, _params?: unknown[]) => {
    if (sql === 'select current_database() as name') return [{ name: state.database }];
    if (sql.includes('pg_catalog.pg_tables')) return [{ schema: 'public', name: 'example' }];
    if (sql.startsWith('select count(*)')) return [{ n: '1200' }];
    return [];
  });
  const em = { execute, fork: () => em };
  const close = vi.fn(async () => {});
  return { state, em, close, orm: { em, close } as unknown as MikroORM };
}

function fixture() {
  const sweep = fakeOrm();
  const admin = fakeOrm();
  const copy = fakeOrm();
  const close = vi.fn(async () => {});
  const liveExecute = vi.fn(() => {
    throw new Error('live database touched');
  });
  const app = {
    env: { DATABASE_URL: LIVE, APE_ENV: 'production' },
    orm: { em: { fork: () => ({ execute: liveExecute }) } },
    migrationSets: () => sets,
    close,
  } as unknown as App;
  const storage = {
    list: vi.fn(async () => []),
    get: vi.fn(async () => new Blob(['encrypted']).stream()),
    put: vi.fn(),
    putStream: vi.fn(),
    remove: vi.fn(),
    removePrefix: vi.fn(),
  };
  const tools = {
    dump: vi.fn(),
    restore: vi.fn(async (_url: string, dump: AsyncIterable<Uint8Array>) => {
      for await (const _ of dump) {
        /* Consume the fake dump without logging its rows. */
      }
    }),
  };
  const volumes = { names: ['data'], read: vi.fn(), check: vi.fn(), putBack: vi.fn() };
  const options: BackupOptions = { key: 'private-key', storage, tools, volumes };
  let adminConnections = 0;
  vi.mocked(createOrm).mockImplementation(async ({ url }) => {
    if (new URL(url).pathname !== '/postgres') return copy.orm;
    return adminConnections++ === 0 ? sweep.orm : admin.orm;
  });
  vi.mocked(restoreBackup).mockImplementation(async (env, restore) => {
    copy.state.database = restore.into;
    const url = new URL(env.DATABASE_URL);
    url.pathname = `/${restore.into}`;
    await restore.tools.restore(url.toString(), [
      Buffer.from(PRIVATE),
    ] as unknown as AsyncIterable<Uint8Array>);
    return {
      objectKey: 'backups/latest.dump.enc',
      backupAt: new Date(0),
      database: restore.into,
      tables: 1,
      files: 0,
      filesPutBack: 0,
      volumes: 0,
      volumesPutBack: 0,
    };
  });
  vi.mocked(openApp).mockResolvedValue(app);
  vi.mocked(createStorage).mockReturnValue(storage);
  vi.mocked(pgTools).mockReturnValue(tools);
  vi.mocked(volumeTools).mockReturnValue(volumes);
  return { app, sweep, admin, copy, close, liveExecute, storage, tools, volumes, options };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  process.exitCode = 0;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = 0;
});

describe('migration rehearsals on a fake restore', () => {
  it('restores before migrating only the copy, counts it, closes it, then drops it', async () => {
    const f = fixture();
    expect(await rehearseMigrations(f.app, f.options)).toEqual({ 'public.example': 1200 });
    const restore = vi.mocked(restoreBackup).mock.calls[0]?.[1];
    expect(restore?.into).toMatch(/^buffcore_br35f_rehearsal_[0-9a-f]{10}$/);
    expect(restore).not.toHaveProperty('objectKey'); // Existing restore chooses the newest backup.
    expect(f.tools.restore).toHaveBeenCalledOnce();
    expect(vi.mocked(createOrm).mock.calls[1]?.[0]).toEqual({
      url: LIVE.replace('/buffcore_br35f', `/${restore?.into}`),
      entities: [],
      poolMax: 1,
      debug: false,
    });
    expect(migrateUp).toHaveBeenCalledWith(f.copy.em, sets);
    expect(f.tools.restore.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(migrateUp).mock.invocationCallOrder[0] ?? 0,
    );
    expect(f.copy.em.execute.mock.calls[0]?.[0]).toBe('select current_database() as name');
    expect(f.copy.em.execute.mock.calls[1]?.[0]).toContain('pg_catalog.pg_tables');
    expect(vi.mocked(migrateUp).mock.invocationCallOrder[0]).toBeLessThan(
      f.copy.em.execute.mock.invocationCallOrder[1] ?? 0,
    );
    expect(f.admin.em.execute).toHaveBeenCalledExactlyOnceWith(
      `drop database if exists "${restore?.into}" with (force)`,
    );
    expect(f.copy.close.mock.invocationCallOrder[0]).toBeLessThan(
      f.admin.em.execute.mock.invocationCallOrder[0] ?? 0,
    );
    expect(f.admin.close).toHaveBeenCalledWith(true);
    expect(f.sweep.close.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(restoreBackup).mock.invocationCallOrder[0] ?? 0,
    );
    expect(f.copy.close.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(createOrm).mock.invocationCallOrder[2] ?? 0,
    );
    expect(f.liveExecute).not.toHaveBeenCalled();
  });

  it.each(['restore', 'migrate', 'counts', 'copy close', 'drop'])(
    'cleans up after a %s failure and reports no data',
    async (step) => {
      const f = fixture();
      const error = new Error(`SQL insert values ('${PRIVATE}'); password=private-password`);
      if (step === 'restore') f.tools.restore.mockRejectedValue(error);
      if (step === 'migrate') vi.mocked(migrateUp).mockRejectedValue(error);
      if (step === 'counts') {
        const query = f.copy.em.execute.getMockImplementation();
        f.copy.em.execute.mockImplementation(async (sql, params) => {
          if (sql.startsWith('select count(*)')) throw error;
          return query?.(sql, params) ?? [];
        });
      }
      if (step === 'copy close') f.copy.close.mockRejectedValue(error);
      if (step === 'drop') f.admin.em.execute.mockRejectedValue(error);
      await backupMigrations(() => rehearseMigrations(f.app, f.options), { json: true });
      expect(JSON.parse(vi.mocked(console.log).mock.calls[0]?.[0])).toEqual({
        ok: false,
        ms: expect.any(Number),
        counts: null,
        ...(step === 'drop' ? { leftover: f.copy.state.database } : {}),
      });
      expect(f.admin.em.execute).toHaveBeenCalledOnce();
      expect(f.admin.close).toHaveBeenCalledWith(true);
      if (step === 'restore') expect(migrateUp).not.toHaveBeenCalled();
      else expect(f.copy.close).toHaveBeenCalledWith(true);
      expect(process.exitCode).toBe(1);
      expect(JSON.stringify(vi.mocked(console.log).mock.calls)).not.toContain(PRIVATE);
      expect(f.liveExecute).not.toHaveBeenCalled();
    },
  );

  it('does not drop a database it did not make (a collision or a wrong key)', async () => {
    const f = fixture();
    vi.mocked(restoreBackup).mockRejectedValue(new Error('wrong key or taken name'));
    await expect(rehearseMigrations(f.app, f.options)).rejects.toThrow();
    expect(f.admin.em.execute).not.toHaveBeenCalled();
    expect(f.admin.close).not.toHaveBeenCalled();
    expect(f.sweep.close).toHaveBeenCalledWith(true);
    expect(migrateUp).not.toHaveBeenCalled();
  });

  it('refuses an overridden migration database before running any migrations', async () => {
    const f = fixture();
    vi.stubEnv('MIKRO_ORM_DB_NAME', 'buffcore_br35f');
    f.copy.em.execute.mockResolvedValueOnce([{ name: 'buffcore_br35f' }]);
    await backupMigrations(() => rehearseMigrations(f.app, f.options), { json: true });
    expect(migrateUp).not.toHaveBeenCalled();
    expect(f.copy.em.execute).toHaveBeenCalledExactlyOnceWith('select current_database() as name');
    expect(f.copy.close).toHaveBeenCalledWith(true);
    expect(f.admin.em.execute).toHaveBeenCalledOnce();
    expect(JSON.parse(vi.mocked(console.log).mock.calls[0]?.[0])).toEqual({
      ok: false,
      ms: expect.any(Number),
      counts: null,
    });
    expect(process.exitCode).toBe(1);
  });

  it('sweeps only this live database’s leftovers before restoring the next copy', async () => {
    const f = fixture();
    const stale = 'buffcore_br35f_rehearsal_0123456789';
    f.sweep.em.execute.mockResolvedValueOnce([
      { name: stale },
      { name: 'other_rehearsal_0123456789' },
      { name: 'buffcore_br35f' },
    ]);
    await rehearseMigrations(f.app, f.options);
    expect(f.sweep.em.execute.mock.calls[0]).toEqual([
      expect.stringContaining('starts_with(datname::text, ?) and datname <> ?'),
      ['buffcore_br35f_rehearsal_', 'buffcore_br35f'],
    ]);
    expect(f.sweep.em.execute.mock.calls.slice(1)).toEqual([
      [`drop database if exists "${stale}" with (force)`],
    ]);
    expect(f.sweep.close.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(restoreBackup).mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('truncates the live name to 40 characters and never sweeps the live database itself', async () => {
    const f = fixture();
    const live = `${'a'.repeat(40)}_rehearsal_live`;
    f.app.env.DATABASE_URL = LIVE.replace('buffcore_br35f', live);
    f.sweep.em.execute.mockResolvedValueOnce([{ name: live }]);
    await rehearseMigrations(f.app, f.options);
    const name = vi.mocked(restoreBackup).mock.calls[0]?.[1].into;
    expect(name).toMatch(new RegExp(`^${'a'.repeat(40)}_rehearsal_[0-9a-f]{10}$`));
    expect(name?.length).toBeLessThanOrEqual(63);
    expect(f.sweep.em.execute).toHaveBeenCalledOnce();
  });

  it('names a leftover and stops before restoring if the initial sweep cannot drop it', async () => {
    const f = fixture();
    const stale = 'buffcore_br35f_rehearsal_0123456789';
    f.sweep.em.execute
      .mockResolvedValueOnce([{ name: stale }])
      .mockRejectedValueOnce(new Error(PRIVATE));
    await backupMigrations(() => rehearseMigrations(f.app, f.options), { json: true });
    expect(restoreBackup).not.toHaveBeenCalled();
    expect(migrateUp).not.toHaveBeenCalled();
    expect(f.sweep.close).toHaveBeenCalledWith(true);
    expect(JSON.parse(vi.mocked(console.log).mock.calls[0]?.[0])).toEqual({
      ok: false,
      ms: expect.any(Number),
      counts: null,
      leftover: stale,
    });
    expect(process.exitCode).toBe(1);
  });

  it.each(['drop', 'connection'])(
    'names the retained copy when final cleanup fails at %s',
    async (step) => {
      const f = fixture();
      if (step === 'drop') f.admin.em.execute.mockRejectedValue(new Error(PRIVATE));
      else
        vi.mocked(createOrm)
          .mockReset()
          .mockResolvedValueOnce(f.sweep.orm)
          .mockResolvedValueOnce(f.copy.orm)
          .mockRejectedValueOnce(new Error(PRIVATE));
      await backupMigrations(() => rehearseMigrations(f.app, f.options));
      const name = vi.mocked(restoreBackup).mock.calls[0]?.[1].into;
      expect(console.log).toHaveBeenCalledWith(
        `Could not drop scratch copy ${name}; the next rehearsal will try again.`,
      );
      expect(JSON.stringify(vi.mocked(console.log).mock.calls)).not.toContain(PRIVATE);
      expect(process.exitCode).toBe(1);
    },
  );

  it('closes and drops the restored copy if opening its migration connection fails', async () => {
    const f = fixture();
    vi.mocked(createOrm)
      .mockReset()
      .mockResolvedValueOnce(f.sweep.orm)
      .mockRejectedValueOnce(new Error(PRIVATE))
      .mockResolvedValueOnce(f.admin.orm);
    await expect(rehearseMigrations(f.app, f.options)).rejects.toThrow(PRIVATE);
    expect(f.admin.em.execute).toHaveBeenCalledOnce();
    expect(f.admin.close).toHaveBeenCalledWith(true);
  });

  it('reads backups, checks volumes in scratch, and forbids every storage write', async () => {
    const f = fixture();
    await rehearseMigrations(f.app, f.options);
    const options = vi.mocked(restoreBackup).mock.calls[0]?.[1] as BackupOptions;
    await options.storage.list('backups/');
    await options.storage.get('backups/latest.dump.enc');
    expect(f.storage.list).toHaveBeenCalledWith('backups/');
    expect(f.storage.get).toHaveBeenCalledExactlyOnceWith('backups/latest.dump.enc');
    const upload = await options.storage.get('uploads/missing');
    expect(upload).not.toBeNull(); // The checked restore consumes the backup's bytes instead of writing them.
    await upload?.cancel();
    const tar = [] as unknown as AsyncIterable<Uint8Array>;
    expect(await options.volumes?.putBack('data', tar)).toBe(false);
    expect(f.volumes.check).toHaveBeenCalledWith('data', tar);
    expect(f.volumes.putBack).not.toHaveBeenCalled();
    await expect(options.storage.put('uploads/a', new Uint8Array())).rejects.toThrow();
    await expect(options.storage.putStream('uploads/a', tar)).rejects.toThrow();
    await expect(options.storage.remove('uploads/a')).rejects.toThrow();
    await expect(options.storage.removePrefix('uploads/')).rejects.toThrow();
    for (const method of [
      f.storage.put,
      f.storage.putStream,
      f.storage.remove,
      f.storage.removePrefix,
    ])
      expect(method).not.toHaveBeenCalled();
  });

  it('also works for products without container volumes', async () => {
    const f = fixture();
    const { volumes: _, ...options } = f.options;
    await rehearseMigrations(f.app, options);
    expect(vi.mocked(restoreBackup).mock.calls[0]?.[1].volumes).toBeUndefined();
  });

  it('fails without restoring anything if the administration connection fails', async () => {
    const f = fixture();
    vi.mocked(createOrm).mockReset().mockRejectedValue(new Error(PRIVATE));
    await backupMigrations(() => rehearseMigrations(f.app, f.options), { json: true });
    expect(restoreBackup).not.toHaveBeenCalled();
    expect(migrateUp).not.toHaveBeenCalled();
    expect(JSON.parse(vi.mocked(console.log).mock.calls[0]?.[0])).toEqual({
      ok: false,
      ms: expect.any(Number),
      counts: null,
    });
    expect(process.exitCode).toBe(1);
  });
});

describe('the rehearsal report', () => {
  it('dispatches from backupTest and prints exactly the JSON keys and elapsed milliseconds', async () => {
    const f = fixture();
    vi.spyOn(Date, 'now').mockReturnValueOnce(100).mockReturnValueOnce(1350);
    await backupTest({ migrations: true, json: true });
    expect(console.log).toHaveBeenCalledExactlyOnceWith(
      JSON.stringify({ ok: true, ms: 1250, counts: { 'public.example': 1200 } }),
    );
    expect(testBackup).not.toHaveBeenCalled();
    expect(f.close).toHaveBeenCalledOnce();
    expect(process.exitCode).toBe(0);
  });

  it.each(['open', 'close'])(
    'sanitizes app %s failures and keeps the same JSON keys',
    async (step) => {
      const f = fixture();
      if (step === 'open') vi.mocked(openApp).mockRejectedValue(new Error(PRIVATE));
      else f.close.mockRejectedValue(new Error(PRIVATE));
      await backupTest({ migrations: true, json: true });
      expect(console.log).toHaveBeenCalledOnce();
      expect(JSON.parse(vi.mocked(console.log).mock.calls[0]?.[0])).toEqual({
        ok: false,
        ms: expect.any(Number),
        counts: null,
      });
      expect(process.exitCode).toBe(1);
    },
  );

  it('formats only translated status, duration and counts for people', async () => {
    const number = new Intl.NumberFormat();
    const result = { ok: true, ms: 1250, counts: { 'public.example': 1200 } };
    expect(migrationLines(result)).toEqual([
      `Migration rehearsal passed (${number.format(1250)} ms).`,
      `public.example: ${number.format(1200)} rows`,
    ]);
    await backupMigrations(async () => {
      throw new Error(PRIVATE);
    });
    expect(console.log).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/^Migration rehearsal failed \([\d,.]+ ms\)\.$/),
    );
    expect(process.exitCode).toBe(1);
  });

  it('also withholds synchronous exceptions from the report', async () => {
    await backupMigrations(
      () => {
        throw new Error(PRIVATE);
      },
      { json: true },
    );
    expect(JSON.parse(vi.mocked(console.log).mock.calls[0]?.[0])).toEqual({
      ok: false,
      ms: expect.any(Number),
      counts: null,
    });
    expect(process.exitCode).toBe(1);
  });

  it('translates the report and formats its numbers in Spanish', () => {
    const resolved = new Intl.NumberFormat().resolvedOptions();
    vi.spyOn(Intl.NumberFormat.prototype, 'resolvedOptions').mockReturnValue({
      ...resolved,
      locale: 'es-ES',
    });
    const numbers = new Intl.NumberFormat('es-ES');
    expect(migrationLines({ ok: true, ms: 12500, counts: { 'public.example': 12345 } })).toEqual([
      `Ensayo de migraciones aprobado (${numbers.format(12500)} ms).`,
      `public.example: ${numbers.format(12345)} filas`,
    ]);
    expect(migrationLines({ ok: false, ms: 0, counts: null })).toEqual([
      'Ensayo de migraciones fallido (0 ms).',
    ]);
  });

  it('keeps plain backup tests on their existing path', async () => {
    fixture();
    vi.mocked(testBackup).mockResolvedValue({
      objectKey: 'backup',
      tables: 1,
      files: 0,
      fileBytes: 0,
      volumes: 0,
      volumeBytes: 0,
    });
    await backupTest({ json: true });
    expect(testBackup).toHaveBeenCalledOnce();
    expect(restoreBackup).not.toHaveBeenCalled();
    expect(JSON.parse(vi.mocked(console.log).mock.calls[0]?.[0])).toMatchObject({
      ok: true,
      objectKey: 'backup',
      tables: 1,
      reason: null,
      error: null,
    });
  });
});

describe('ape backup restore and a rehearsal copy', () => {
  it("refuses a rehearsal copy's name before anything is restored", async () => {
    vi.mocked(restoreBackup).mockClear();
    vi.mocked(loadEnv).mockReturnValue({ DATABASE_URL: LIVE, APE_ENV: 'production' } as never);
    await expect(backupRestore({ into: 'buffcore_br35f_rehearsal_x' })).rejects.toThrow(
      /are for ape backup test, which drops them/,
    );
    expect(restoreBackup).not.toHaveBeenCalled();
  });
});
