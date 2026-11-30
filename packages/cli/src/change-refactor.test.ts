import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ModuleManifest } from '@buffcore/server';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { change, changeResult } from './commands/change.ts';
import {
  compareFacts,
  exportsOf,
  type Facts,
  firstDifference,
  schemasOf,
} from './commands/change-facts.ts';
import { coverageProof, migrationsChanged } from './commands/change-refactor.ts';

const at = vi.hoisted(() => ({ root: '' }));
vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  findRoot: () => at.root,
}));
vi.mock('./commands/inventory.ts', () => ({
  loadInventory: async () => ({
    modules: [],
    screens: { app: [], admin: [] },
    services: { processes: [] },
  }),
}));
const proof = vi.hoisted(() => ({ calls: [] as string[], ok: true }));
vi.mock('./commands/change-refactor.ts', async (original) => ({
  ...(await original<typeof import('./commands/change-refactor.ts')>()),
  proveRefactor: async (_root: string, base: string) => {
    proof.calls.push(base);
    return [{ name: 'the manifest is identical', ok: proof.ok }];
  },
}));

const root = mkdtempSync(join(tmpdir(), 'buffcore-refactor-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const facts: Facts = {
  manifest: { modules: [{ key: 'tasks', routes: [{ method: 'GET', path: '/v1/tasks' }] }] },
  schemas: {},
  exports: { '@x/tasks': { exports: { '.': './src/index.ts' }, names: ['listTasks'] } },
  overSize: 1,
  boundaries: 0,
};

const moduleWith = (body: z.ZodType): ModuleManifest =>
  ({
    key: 'tasks',
    routes: [
      {
        route: {
          method: 'POST',
          path: '/v1/tasks',
          name: 'add_task',
          body,
          response: z.object({}),
        },
      },
    ],
  }) as unknown as ModuleManifest;

describe("a refactor's facts", () => {
  it('pass when identical, and when files over the limit or reaches only go down', () => {
    expect(compareFacts(facts, { ...facts, overSize: 0 }).every((p) => p.ok)).toBe(true);
  });

  it("fail on a route's changed schema, a changed manifest or export, more files over or reaches", () => {
    const before = { ...facts, schemas: schemasOf([moduleWith(z.object({ title: z.string() }))]) };
    const after = {
      ...facts,
      schemas: schemasOf([moduleWith(z.object({ title: z.string().max(80) }))]),
      manifest: { modules: [{ key: 'tasks', routes: [{ method: 'GET', path: '/v1/todo' }] }] },
      exports: { '@x/tasks': { exports: { '.': './src/index.ts' }, names: [] } },
      overSize: 2,
      boundaries: 1,
    };
    expect(compareFacts(before, after).filter((p) => !p.ok)).toEqual([
      {
        name: 'the manifest is identical',
        ok: false,
        detail: 'changed at modules[0].routes[0].path',
      },
      {
        name: "every route's schemas are identical",
        ok: false,
        detail: 'changed at tasks.add_task POST /v1/tasks.body.properties.title.maxLength',
      },
      {
        name: "every package's exports are identical",
        ok: false,
        detail: 'changed at @x/tasks.names[0]',
      },
      { name: 'no more files over the size limit', ok: false, detail: '1 before, 2 now' },
      { name: 'no more reaches past a boundary', ok: false, detail: '0 before, 1 now' },
    ]);
  });

  it('name where two values first differ', () => {
    expect(firstDifference({ a: [1, 2] }, { a: [1, 2] })).toBeNull();
    expect(firstDifference({ a: [1, 2] }, { a: [1, 3] })).toBe('a[1]');
    expect(firstDifference({ a: 1 }, { a: 1, b: 2 })).toBe('b');
    expect(firstDifference(1, 2)).toBe('(the whole)');
  });

  it("read each package's exports and the names its entries export", () => {
    const repo = mkdtempSync(join(root, 'exports-'));
    spawnSync('git', ['init', '-q'], { cwd: repo });
    mkdirSync(join(repo, 'pkg', 'src'), { recursive: true });
    const exports = { '.': './src/index.ts', './missing': './src/gone.ts' };
    writeFileSync(join(repo, 'pkg', 'package.json'), JSON.stringify({ name: '@x/pkg', exports }));
    writeFileSync(join(repo, 'package.json'), JSON.stringify({ name: 'root' }));
    writeFileSync(
      join(repo, 'pkg', 'src', 'index.ts'),
      'export const a = 1;\nexport { b } from "./b.ts";\n',
    );
    expect(exportsOf(repo)).toEqual({
      '@x/pkg': { exports, names: { './src/index.ts': ['a', 'b'] } },
    });
  });
});

describe("a refactor's migrations and coverage", () => {
  it('fail on any migration added since the base, committed or not', () => {
    const repo = mkdtempSync(join(root, 'git-'));
    const git = (...args: string[]) => spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'dev@example.test');
    git('config', 'user.name', 'Dev');
    writeFileSync(join(repo, 'a.ts'), 'export const a = 1;\n');
    git('add', '.');
    git('commit', '-q', '-m', 'start');
    writeFileSync(join(repo, 'b.ts'), 'export const b = 1;\n');
    expect(migrationsChanged(repo, 'main')).toEqual({
      name: 'no migration added or changed',
      ok: true,
    });
    mkdirSync(join(repo, 'src', 'migrations'), { recursive: true });
    writeFileSync(join(repo, 'src', 'migrations', 'Migration1.ts'), '// up and down\n');
    expect(migrationsChanged(repo, 'main')).toMatchObject({
      ok: false,
      detail: 'src/migrations/Migration1.ts',
    });
  });

  it('fail when a package covers less than on the base, or has no report', () => {
    const row = { name: '@x/a', lines: 90, branches: 80, functions: 85 };
    expect(coverageProof([row], [{ ...row, lines: 90.04 }]).ok).toBe(true);
    expect(coverageProof([row], [{ ...row, branches: 79.5 }])).toMatchObject({
      ok: false,
      detail: '@x/a branches 80% → 79.5%',
    });
    expect(coverageProof([row], [{ ...row, name: '@x/b' }]).detail).toBe('@x/a: no report now');
    expect(coverageProof([row], []).ok).toBe(false);
  });
});

describe('ape change --check on a refactor', () => {
  const header = (type: string) => `---
id: C-001
title: Split the tasks service
milestone: Tidy
type: ${type}
touches: {}
doneWhen:
  - node -e "process.exit(0)"
---
`;
  const load = async () => ({
    modules: [],
    screens: { app: [], admin: [] },
    services: { processes: [] },
  });
  const plan = (type: string) => {
    const dir = mkdtempSync(join(root, 'p-'));
    // Environment lookup now requires a real product checkout, even for a proof fixture.
    spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
    mkdirSync(join(dir, 'plan', 'changes'), { recursive: true });
    writeFileSync(join(dir, 'plan', 'changes', 'C-001-split.md'), header(type));
    return dir;
  };

  it('proves the behavior unchanged first, against main or --base; other types never', async () => {
    const lines: string[] = [];
    const quiet = vi.spyOn(console, 'log').mockImplementation((l) => lines.push(String(l)));
    const dir = plan('refactor');
    const passed = await changeResult('C-001', { check: true, json: true }, load, dir);
    proof.ok = false;
    const failed = await changeResult('C-001', { check: true, base: 'v1' }, load, dir);
    at.root = dir;
    await change('C-001', { check: true, base: 'v1' });
    process.exitCode = 0;
    await changeResult('C-001', {}, load, dir);
    await changeResult('C-001', { check: true, json: true }, load, plan('feature'));
    quiet.mockRestore();
    expect(passed).toMatchObject({ ok: true, proofs: [{ ok: true }], checks: [{ ok: true }] });
    expect(failed).toMatchObject({ ok: false, proofs: [{ ok: false }], checks: [{ ok: true }] });
    expect(proof.calls).toEqual(['main', 'v1', 'v1']);
    expect(lines.join('\n')).toContain('Refactor (against the base)\n✗ the manifest is identical');
  }, 30_000);
});
