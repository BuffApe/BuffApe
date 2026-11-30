import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readVersions, recordVersion } from './commands/prototype/versions.ts';
import { planningSaveFiles, studioSave } from './commands/ui/save-route.ts';

// HS2: a hook's change is reviewed again, so several cases run one more reviewed save.
vi.setConfig({ testTimeout: 60_000 });

/**
 * A hook that changes the reviewed tree moves nothing (HS2); after the next reviewed save the real
 * index follows its commit, so the recovery (Reload, a fresh save, the version command) is not
 * left reading ghost deletions.
 */
const base = resolve('.ape/fu35-index');
const roots: string[] = [];
const git = (root: string, ...args: string[]) =>
  execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
const put = (root: string, file: string, text: string) => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};
function product() {
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'case-'));
  roots.push(root);
  git(root, 'init', '-qb', 'main');
  git(root, 'config', 'user.name', 'Synthetic person');
  git(root, 'config', 'user.email', 'person@example.test');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'config', 'core.autocrlf', 'false');
  git(root, 'config', 'core.hooksPath', '.no-hooks');
  put(root, '.gitignore', '.ape/\n');
  put(
    root,
    'buffcore.config.ts',
    'export default { agents: { protected: [], hidden: [], owners: [] } };\n',
  );
  put(root, 'plan/agents.md', '---\ndefault: claude\nwork: {}\nlevel: guide\n---\n');
  put(
    root,
    'plan/changes/C-001-notes.md',
    '---\nid: C-001\ntitle: Notes\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nNotes.\n',
  );
  put(root, 'a.ts', 'original\n');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'fixture');
  return root;
}
function hook(root: string, body: string) {
  put(root, '.no-hooks/pre-commit', `#!/bin/sh\n${body}\n`);
  chmodSync(join(root, '.no-hooks/pre-commit'), 0o755);
  git(root, 'add', '.no-hooks/pre-commit');
  git(root, 'commit', '-qnm', 'hook');
}
function snapshot(root: string, _name: string) {
  const name = git(root, 'rev-parse', 'HEAD');
  put(
    root,
    `prototype/snapshots/${name}/report.json`,
    JSON.stringify({
      commit: git(root, 'rev-parse', 'HEAD'),
      createdAt: new Date().toISOString(),
      dirty: false,
      scenes: [{ key: 'home', screenshots: { light: 'home.png' } }],
      problems: [],
    }),
  );
  put(root, `prototype/snapshots/${name}/data.json`, '{"records":[],"relationships":[]}');
  return [`prototype/snapshots/${name}/data.json`, `prototype/snapshots/${name}/report.json`];
}
type Reply = { ok: boolean; commit?: string; files?: string[]; fingerprint?: string };
const save = async (root: string, step: string, fingerprint?: string, files?: string[]) =>
  (await studioSave(root, { step, fingerprint, files } as never)) as Reply;
/** The client's confirm: review exactly `files`, then confirm the reviewed fingerprint. */
async function reviewed(root: string, files: string[], step = 'prototype') {
  const review = await save(root, step, undefined, files);
  return save(root, step, review.fingerprint, files);
}
const status = (root: string) => git(root, 'status', '--porcelain');
/** The confirm a hook refused: main and the real index stay where they were. */
async function refused(root: string, files: string[], step = 'prototype') {
  const head = git(root, 'rev-parse', 'HEAD');
  const index = git(root, 'ls-files', '--stage');
  const confirm = await reviewed(root, files, step);
  expect(confirm.ok).toBe(false);
  expect(confirm.commit).toBeUndefined();
  expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
  expect(git(root, 'ls-files', '--stage')).toBe(index);
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    if (!root.startsWith(`${base}${sep}case-`)) throw new Error('Unexpected fixture path');
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

describe('FU35 staged-hook refusals preserve the index until a fresh reviewed save', () => {
  it('refuses a formatted snapshot first, then records after its fresh review and save', async () => {
    const root = product();
    // An idempotent formatter: the working report gains a final newline before fresh review.
    hook(
      root,
      `for f in prototype/snapshots/*/report.json; do [ -f "$f" ] || continue; printf '%s\\n' "$(cat "$f")" > "$f.tmp" && mv "$f.tmp" "$f"; git add "$f"; done`,
    );
    const files = snapshot(root, 's1');
    await refused(root, files);
    // The person reviews the formatted report; the formatter leaves it as it is.
    expect((await reviewed(root, files)).ok).toBe(true);
    expect(status(root)).toBe('');
    const reload = await save(root, 'prototype');
    expect(reload).toMatchObject({ ok: true, files: [] });
    expect(git(root, 'write-tree')).toBe(git(root, 'rev-parse', 'HEAD^{tree}'));
    // The real version command: it records, or refuses only because the proof is stale.
    const result = await recordVersion(root, 'C-001', 'Probe').then(
      () => 'recorded',
      (error: Error) => error.message,
    );
    if (result !== 'recorded') expect(result).not.toContain('Commit first');
    else expect(readVersions(root, 'C-001').versions).toHaveLength(1);
  });

  it('refuses a formatted tracked file first, then saves the fresh review before recording', async () => {
    const root = product();
    hook(root, 'printf "formatted\\n" > a.ts\ngit add a.ts');
    put(root, 'a.ts', 'reviewed\n');
    await refused(root, ['a.ts']);
    expect((await reviewed(root, ['a.ts'])).ok).toBe(true);
    expect(await save(root, 'prototype')).toMatchObject({ ok: true, files: [] });
    expect(status(root)).toBe('');
    // Record: its own snapshot at the new head, its own plain saved reply, then the version.
    const files = snapshot(root, 's1');
    const record = await reviewed(root, files);
    expect(record.ok).toBe(true);
    expect(status(root)).toBe('');
    await recordVersion(root, 'C-001', 'After the formatter');
    expect(readVersions(root, 'C-001').versions).toHaveLength(1);
  });

  it('a formatted planning file stays in the poll until the next save reviews it', async () => {
    const root = product();
    hook(
      root,
      'if [ -f plan/roadmap.md ]; then printf "formatted\\n" > plan/roadmap.md; git add plan/roadmap.md; fi',
    );
    put(root, 'plan/roadmap.md', 'reviewed\n');
    const first = await reviewed(root, ['plan/roadmap.md'], 'plan');
    expect(first.ok).toBe(false);
    expect(first.commit).toBeUndefined();
    // The formatted file stays in the poll until a save reviews it.
    expect(await planningSaveFiles(root)).toEqual(['plan/roadmap.md']);
    expect((await reviewed(root, ['plan/roadmap.md'], 'plan')).ok).toBe(true);
    expect(await planningSaveFiles(root)).toEqual([]);
    expect(status(root)).toBe('');
    expect(await save(root, 'plan')).toMatchObject({ ok: true, files: [] });
    put(root, 'plan/journeys.md', 'next step\n');
    const next = await reviewed(root, ['plan/journeys.md'], 'journeys');
    expect(next.commit).toBeDefined();
    expect(await planningSaveFiles(root)).toEqual([]);
  });

  it('Brand refuses a formatted new file first, then saves its fresh review', async () => {
    const root = product();
    hook(
      root,
      'if [ -f design/theme.ts ]; then printf "formatted\\n" > design/theme.ts; git add design/theme.ts; fi',
    );
    put(root, 'design/theme.ts', 'export const theme = 1;\n');
    await refused(root, ['design/theme.ts'], 'brand');
    expect((await reviewed(root, ['design/theme.ts'], 'brand')).ok).toBe(true);
    expect(status(root)).toBe('');
    expect(await save(root, 'brand')).toMatchObject({ ok: true, files: [] });
    hook(root, 'exit 0');
    put(root, 'design/colors.ts', 'export const colors = 1;\n');
    expect((await reviewed(root, ['design/colors.ts'], 'brand')).ok).toBe(true);
  });

  it("keeps the person's own staged work and main when a hook changes the staged tree", async () => {
    const root = product();
    hook(root, 'printf "formatted\\n" > design/theme.ts\ngit add design/theme.ts');
    const head = git(root, 'rev-parse', 'HEAD');
    put(root, 'a.ts', 'staged by the person\n');
    git(root, 'add', 'a.ts');
    put(root, 'a.ts', 'reviewed\n');
    put(root, 'design/theme.ts', 'export const theme = 1;\n');
    const files = ['a.ts', 'design/theme.ts'];
    const confirm = await reviewed(root, files, 'brand');
    expect(confirm.ok).toBe(false);
    expect(confirm.commit).toBeUndefined();
    expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
    expect(git(root, 'show', ':a.ts')).toBe('staged by the person');
  });

  it('a hook that changes every save never says saved, and leaves no ghost deletions', async () => {
    const root = product();
    hook(root, 'for f in design/*.ts; do printf "more\\n" >> $f; git add $f; done');
    for (let round = 0; round < 3; round++) {
      const file = `design/theme${round}.ts`;
      put(root, file, 'export const theme = 1;\n');
      const confirm = await reviewed(root, [file], 'brand');
      expect(confirm.ok).toBe(false);
      expect(status(root)).not.toMatch(/^D/m);
    }
  });

  it('Prototype: git add -A of the reviewed set and a formatter hook: clean status, and the version records', async () => {
    const root = product();
    hook(
      root,
      `for f in prototype/snapshots/*/report.json; do [ -f "$f" ] || continue; printf '%s\\n' "$(cat "$f")" > "$f.tmp" && mv "$f.tmp" "$f"; git add "$f"; done`,
    );
    const files = snapshot(root, 's1');
    git(root, 'add', '-A');
    await refused(root, files);
    // The person stages and reviews the formatted report; the formatter leaves it as it is.
    git(root, 'add', '-A');
    expect((await reviewed(root, files)).ok).toBe(true);
    expect(status(root)).toBe('');
    expect(await save(root, 'prototype')).toMatchObject({ ok: true, files: [] });
    await recordVersion(root, 'C-001', 'After the formatter');
    expect(readVersions(root, 'C-001').versions).toHaveLength(1);
  });

  it('Brand: git add -A of the reviewed file and a formatter hook: the index follows the commit', async () => {
    const root = product();
    hook(
      root,
      'if [ -f design/theme.ts ]; then printf "formatted\\n" > design/theme.ts; git add design/theme.ts; fi',
    );
    put(root, 'design/theme.ts', 'export const theme = 1;\n');
    git(root, 'add', '-A');
    await refused(root, ['design/theme.ts'], 'brand');
    git(root, 'add', '-A');
    expect((await reviewed(root, ['design/theme.ts'], 'brand')).ok).toBe(true);
    expect(status(root)).toBe('');
    expect(git(root, 'diff', '--cached', 'HEAD')).toBe('');
    expect(await save(root, 'brand')).toMatchObject({ ok: true, files: [] });
  });

  it('staging with other content than the reviewed file is still kept byte for byte', async () => {
    const root = product();
    hook(root, 'printf "formatted\\n" > design/theme.ts\ngit add design/theme.ts');
    put(root, 'design/theme.ts', 'staged by the person\n');
    git(root, 'add', 'design/theme.ts');
    put(root, 'design/theme.ts', 'export const theme = 1;\n');
    expect((await reviewed(root, ['design/theme.ts'], 'brand')).ok).toBe(false);
    expect(git(root, 'show', ':design/theme.ts')).toBe('staged by the person');
  });
});
