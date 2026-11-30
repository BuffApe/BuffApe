import { createOrm } from '@buffcore/db';
import { expect, it, vi } from 'vitest';
import { generateTurnSql } from './commands/migrate-create-database.ts';

vi.mock('@buffcore/db', async (original) => ({
  ...(await original<typeof import('@buffcore/db')>()),
  createOrm: vi.fn(),
  migrateUp: vi.fn(),
  diffMigrationSchema: vi.fn(),
}));

it('attempts to drop the role after a failed database drop and hides both cleanup errors', async () => {
  const secret = 'private-cleanup-fixture';
  let role = '';
  const execute = vi.fn(async (sql: string) => {
    if (sql.startsWith('create role ')) role = sql.split(' ')[2] ?? '';
    if (sql.startsWith('drop ')) throw new Error(secret);
    return [];
  });
  const session = { execute: async () => [{ database: role, login: role, role }] };
  const admin = { em: { fork: () => ({ execute }) }, close: vi.fn() };
  const scratch = { em: { fork: () => session }, close: vi.fn() };
  vi.mocked(createOrm)
    .mockResolvedValueOnce(admin as never)
    .mockResolvedValueOnce(scratch as never);

  const error = await generateTurnSql('postgres://localhost/unused', 'notes', [], {
    names: [],
    wildcard: [],
    namespaces: [],
    tables: [],
    enums: {},
    views: [],
  }).catch((error: Error) => error);
  expect(role).toMatch(/^ape_migration_[a-f0-9]+$/);
  expect(execute.mock.calls.slice(-2)).toEqual([
    [`drop database ${role} with (force)`],
    [`drop role ${role}`],
  ]);
  expect(error).toMatchObject({ key: 'migration.create.failed' });
  expect(String(error).includes(secret)).toBe(false);
  expect(admin.close).toHaveBeenCalledOnce();
  expect(scratch.close).toHaveBeenCalledOnce();
});
