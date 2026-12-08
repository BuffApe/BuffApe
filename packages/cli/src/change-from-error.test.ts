import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { EntityManager } from '@buffcore/db';
import { redactText } from '@buffcore/server';
import { Command } from 'commander';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { addChangeCommand, changeResult } from './commands/change.ts';
import { changeFromError, type ErrorGroupRow } from './commands/change-from-error.ts';

const at = vi.hoisted(() => ({ root: '', rows: [] as unknown[], closed: 0 }));
vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  findRoot: () => at.root,
  loadEnv: () => ({ DATABASE_URL: 'postgres://dev@localhost:1/dev' }),
}));
vi.mock('@buffcore/db', async (original) => ({
  ...(await original<typeof import('@buffcore/db')>()),
  createOrm: async () => ({
    em: { fork: () => ({ execute: async () => at.rows }) },
    close: async () => {
      at.closed += 1;
    },
  }),
}));

const root = mkdtempSync(join(tmpdir(), 'buffcore-from-error-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const ID = '6f1c2b9e-4a7d-4c1e-9b2a-1d3e5f7a9b0c';
// A planted error as the errors module stores it: its message and stack scrubbed.
// The key is joined at run time, so the public-tree check doesn't take it for a real one.
const key = ['sk', 'live', '51Habcdefghijklmnopqrstuv'].join('_');
const planted = `Charge for jane.doe@example.com failed: key ${key} at +1 415 555 0100`;
const stack = redactText(`Error: ${planted}
    at chargeCard (C:\\Users\\jane\\shop\\apps\\api\\src\\billing\\charge.ts:41:11)
    at async handler (C:\\Users\\jane\\shop\\apps\\api\\src\\billing\\routes.ts:12:5)
    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)`);
const row: ErrorGroupRow = {
  id: ID,
  title: `Error: ${redactText(planted)}`.slice(0, 200),
  source: 'api',
  where: 'POST /v1/billing/charge',
  status: 'open',
  count: 3,
  first_seen_at: new Date('2026-10-20T08:00:00Z'),
  last_seen_at: '2026-10-22T09:30:00.000Z',
  first_release: 'abc123',
  last_release: null,
  stack,
  request_id: 'req-7',
};
const em = (rows: unknown[]) => ({ execute: async () => rows }) as unknown as EntityManager;

describe('a fix change from an error group', () => {
  it('says what failed, where, how often and since when, with no secret, address or path', async () => {
    const dir = mkdtempSync(join(root, 'p-'));
    mkdirSync(join(dir, 'plan', 'changes'), { recursive: true });
    writeFileSync(join(dir, 'plan', 'changes', 'C-007-inbox.md'), '---\nid: C-007\n---\n');
    const written = await changeFromError(dir, em([row]), ID);
    expect(written).toMatchObject({ ok: true, id: 'C-008', existed: false });
    expect(written.file).toMatch(/^plan\/changes\/C-008-fix-charge-for-/);
    const text = readFileSync(join(dir, written.file), 'utf8');
    expect(text).toContain('type: fix');
    expect(text).toContain(`error: ${ID}`);
    expect(text).toContain('doneWhen:\n  - pnpm check\n');
    expect(text).toContain('- **Where:** POST /v1/billing/charge (api)');
    expect(text).toContain('- **How often:** 3 times, last at 2026-10-22T09:30:00.000Z');
    expect(text).toContain('- **Since:** 2026-10-20T08:00:00.000Z (release abc123)');
    expect(text).toContain('- `chargeCard@charge.ts`');
    for (const leak of ['jane', 'example.com', 'sk_live', '555 0100', 'C:\\', 'task_queues'])
      expect(text).not.toContain(leak);

    // `ape change` reads it as any change, and a second ask returns the same file.
    const read = await changeResult(
      'C-008',
      {},
      async () => ({
        modules: [],
        screens: { app: [], admin: [] },
        services: { processes: [] },
      }),
      dir,
    );
    expect(read).toMatchObject({ ok: true, change: { type: 'fix', error: ID } });
    expect(await changeFromError(dir, em([row]), ID)).toEqual({ ...written, existed: true });
  });

  it('starts at C-001 in a plan with no changes, and refuses a group that is not there', async () => {
    const dir = mkdtempSync(join(root, 'p-'));
    const quiet = { ...row, where: null, count: 1, stack: null, request_id: null };
    expect(await changeFromError(dir, em([quiet]), ID)).toMatchObject({ id: 'C-001' });
    const text = readFileSync(
      join(dir, 'plan', 'changes', readdirSync(join(dir, 'plan', 'changes'))[0] as string),
      'utf8',
    );
    expect(text).toContain('- **How often:** 1 time,');
    expect(text).toContain('- **Where:** not recorded (api)');
    expect(text).not.toContain('Where in the code');
    await expect(changeFromError(dir, em([]), ID)).rejects.toThrow(/No error group/);
    await expect(changeFromError(dir, em([row]), 'drop table')).rejects.toThrow(/a UUID/);
  });
});

describe('ape change new --from-error', () => {
  it('writes the change, says so, and closes the database', async () => {
    at.root = mkdtempSync(join(root, 'p-'));
    at.rows = [row];
    const lines: string[] = [];
    const log = vi.spyOn(console, 'log').mockImplementation((l) => lines.push(String(l)));
    const program = new Command('ape').exitOverride();
    addChangeCommand(program);
    await program.parseAsync(['change', 'new', '--from-error', ID], { from: 'user' });
    await program.parseAsync(['change', 'new', '--from-error', ID], { from: 'user' });
    await expect(program.parseAsync(['change', 'new'], { from: 'user' })).rejects.toThrow(
      /--from-error <group>/,
    );
    log.mockRestore();
    expect(lines[0]).toMatch(/^Wrote C-001: plan\/changes\/C-001-fix-/);
    expect(lines[1]).toMatch(/^C-001 is this error's change already/);
    expect(at.closed).toBe(2);
  });
});
