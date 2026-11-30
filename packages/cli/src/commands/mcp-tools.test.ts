import type { EntityManager } from '@buffcore/db';
import { describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import { apeJson, COMMAND_TOOLS } from './mcp-commands.ts';
import { lazyDatabase } from './mcp-database.ts';
import { runTests } from './mcp-tests.ts';

const refused = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:1'), {
  code: 'ECONNREFUSED',
});

describe("ape mcp's database", () => {
  it('opens on the first tool that needs it, once', async () => {
    const em = { fork: () => em } as unknown as EntityManager;
    const open = vi.fn(async () => ({ em }));
    const db = lazyDatabase('postgres://u:secret@db.test:5432/x', open);
    expect(open).not.toHaveBeenCalled();
    expect(await db(async () => 'rows')).toBe('rows');
    expect(await db(async () => 'more')).toBe('more');
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('answers clearly when the database is unreachable, without its password, and tries again', async () => {
    const open = vi.fn(async () => {
      throw refused;
    });
    const db = lazyDatabase('postgres://u:secret@db.test:5432/x', open);
    const answer = await db(async () => 'rows');
    expect(answer).toMatch(/db\.test:5432 isn't reachable/);
    expect(answer).not.toContain('secret');
    await db(async () => 'rows');
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('answers clearly when a query cannot connect, and passes other errors on', async () => {
    const em = { fork: () => em } as unknown as EntityManager;
    const db = lazyDatabase('postgres://localhost:4999/x', async () => ({ em }));
    expect(
      await db(async () => {
        throw refused;
      }),
    ).toMatch(/isn't reachable/);
    await expect(
      db(async () => {
        throw new Error('read-only transaction');
      }),
    ).rejects.toThrow('read-only');
  });
});

describe("ape mcp's run_tests", () => {
  const vitestOutput = [
    '\x1b[32m ✓ src/a.test.ts (3 tests)\x1b[39m',
    ' FAIL  src/b.test.ts > b > breaks',
    ' Test Files  1 failed | 1 passed (2)',
    '      Tests  1 failed | 3 passed (4)',
  ].join('\n');

  it("runs the named package's tests and says how it went", () => {
    const run = vi.fn(() => ({ status: 1, output: vitestOutput }));
    expect(runTests('@buffcore/tokens', '/repo', run)).toBe(
      [
        '@buffcore/tokens: failed',
        'FAIL  src/b.test.ts > b > breaks',
        'Test Files  1 failed | 1 passed (2)',
        'Tests  1 failed | 3 passed (4)',
      ].join('\n'),
    );
    expect(run).toHaveBeenCalledWith('@buffcore/tokens', '/repo');
    const passed = () => ({ status: 0, output: ' Test Files  2 passed (2)\n Tests  4 passed (4)' });
    expect(runTests('playground', '/repo', passed)).toMatch(/^playground: passed\nTest Files {2}2/);
  });

  it('names an unknown package and refuses what is not a package name', () => {
    const none = () => ({ status: 0, output: 'No projects matched the filters in "/repo"' });
    expect(runTests('nope', '/repo', none)).toMatch(/No package named nope/);
    const run = vi.fn();
    expect(runTests('x; rm -rf /', '/repo', run)).toMatch(/Not a package name/);
    expect(run).not.toHaveBeenCalled();
  });

  it('shows the end of the output when a run fails before Vitest reports', () => {
    const crash = () => ({ status: 1, output: 'Error: Cannot find module x' });
    expect(runTests('playground', '/repo', crash)).toBe(
      'playground: failed\nError: Cannot find module x',
    );
  });
});

describe("ape mcp's tools for the chain", () => {
  it("run the CLI's own command with --json and return its JSON", async () => {
    const run = vi.fn(async () => ({ code: 1, stdout: '{ "ok": false }\n', stderr: 'noise' }));
    const tool = COMMAND_TOOLS.change_check as (typeof COMMAND_TOOLS)[string];
    expect(await apeJson(tool.args({ id: 'C-012' }), '/product', run)).toBe('{ "ok": false }');
    expect(run).toHaveBeenCalledWith(['change', 'C-012', '--check', '--json'], '/product');
    expect(COMMAND_TOOLS.change_show?.args({})).toEqual(['change']);
    expect(COMMAND_TOOLS.change_show?.readOnly).toBe(true);
    expect(COMMAND_TOOLS.prototype_snapshot?.args({})).toEqual(['prototype', 'snapshot']);
    expect(COMMAND_TOOLS.server_deploy?.args({ destination: 'deploy@shop.test' })).toEqual([
      'deploy',
      'deploy@shop.test',
    ]);
  });

  it('marks the tools that run commands or deploy as needing a person', () => {
    // change_check runs a change's doneWhen commands in a shell; an MCP client must ask first.
    expect(COMMAND_TOOLS.change_check?.destructive).toBe(true);
    expect(COMMAND_TOOLS.change_check?.readOnly).toBe(false);
    expect(COMMAND_TOOLS.server_deploy?.destructive).toBe(true);
  });

  it('say what the command said when it printed no JSON', async () => {
    const run = async () => ({ code: 2, stdout: '', stderr: 'Error: no design/ folder\n' });
    expect(await apeJson(['design', 'check'], '/product', run)).toBe(
      'ape design check exited 2:\nError: no design/ folder',
    );
  });

  it('take no value that reads as an option', () => {
    const against = COMMAND_TOOLS.design_diff?.input.against as z.ZodType;
    expect(against.safeParse('main~2').success).toBe(true);
    expect(against.safeParse('--upload-pack=x').success).toBe(false);
    expect(against.safeParse('a b').success).toBe(false);
  });
});
