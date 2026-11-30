import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { declaredVerdict, needsPrototype } from './commands/change-screens.ts';
import * as authority from './commands/ui/approval-authority.ts';
import {
  CodingApprovalRefusal,
  requireCodingApproval,
} from './commands/ui/chat/coding-approval.ts';
import type { TurnPerson } from './commands/ui/chat/person.ts';
import { ensureWorktree } from './commands/ui/chat/worktree.ts';
import { boundaryFixture, coding, grant, person } from './test/approval-boundary-fixture.ts';
import { blob, cleanup, commit, git, put } from './test/milestone-fixture.ts';
import { message } from './test/milestone-refusal-fixture.ts';

/**
 * A change that says, in the header committed on main, that it has no screens is coded with no
 * prototype; every other change is not.
 */
// Real Git fixtures: the default 5 s is too short on a loaded machine.
vi.setConfig({ testTimeout: 30_000 });

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});
const header = (extra: string, milestone = 'First', type = 'extension') =>
  `---\nid: C-001\ntitle: Backend\nmilestone: ${JSON.stringify(milestone)}\ntype: ${type}\ntouches: {}\n${extra}doneWhen: [pnpm test]\n---\nNo screens.\n`;
/** A product with a change committed on main and no prototype record at all. */
function bare(extra = '', milestone = 'First', type = 'extension') {
  const f = boundaryFixture();
  rmSync(join(f.root, 'prototype/versions/C-001.json'));
  put(f.root, 'plan/changes/C-001-notes.md', header(extra, milestone, type));
  commit(f.root);
  return f;
}
const refused = (root: string, who?: TurnPerson) =>
  expect(requireCodingApproval(root, coding, who)).rejects.toBeInstanceOf(CodingApprovalRefusal);

it('reads one verdict per change file, through the header reader alone', () => {
  const name = 'C-001-notes.md';
  expect(declaredVerdict(name, header('noScreens: true\n'), 'C-001')).toBe('waived');
  expect(declaredVerdict(name, header(''), 'C-001')).toBe('needs');
  expect(declaredVerdict(name, 'no header at all', 'C-001')).toBe('unreadable');
  expect(declaredVerdict(name, header('noScreens: True\n'), 'C-001')).toBe('unreadable');
  expect(declaredVerdict(name, header('noScreens: true\n'), 'C-002')).toBe('unreadable');
  // A blank line, then a spaced marker: the header reader reads it all, so the verdict does too.
  const spaced = header('noScreens: true\n').replace(/^---\n/, '---\n\n--- \n');
  expect(declaredVerdict(name, spaced, 'C-001')).toBe('waived');
});

it('needs the prototype when the committed header does not declare no screens', async () => {
  const f = bare();
  expect(await needsPrototype(f.root, 'C-001')).toBe(true);
  await refused(f.root);
  await refused(f.root, person(grant));
});

it('codes with no prototype approval once main commits noScreens: true', async () => {
  const f = bare('noScreens: true\n');
  expect(await needsPrototype(f.root, 'C-001')).toBe(false);
  const judge = vi.spyOn(authority, 'judge');
  await expect(requireCodingApproval(f.root, coding)).resolves.toBeUndefined();
  await expect(requireCodingApproval(f.root, coding, person(grant))).resolves.toBeUndefined();
  expect(judge).not.toHaveBeenCalled();
});

it('a change with screens and an approved version behaves as before', async () => {
  const f = boundaryFixture();
  expect(await needsPrototype(f.root, 'C-001')).toBe(true);
  await expect(requireCodingApproval(f.root, coding)).resolves.toBeUndefined();
  await expect(requireCodingApproval(f.root, coding, person(grant))).resolves.toBeUndefined();
});

it.each([
  ['false', 'noScreens: false\n'],
  ['a string', 'noScreens: "true"\n'],
  ['yes in words', 'noScreens: yes please\n'],
  ['an empty value', 'noScreens:\n'],
  ['a list', 'noScreens: [true]\n'],
  ['a misspelling', 'noScreen: true\n'],
  ['True', 'noScreens: True\n'],
  ['TRUE', 'noScreens: TRUE\n'],
])('still needs the prototype when the committed declaration is %s', async (_name, extra) => {
  const f = bare(extra);
  expect(await needsPrototype(f.root, 'C-001')).toBe(true);
  await refused(f.root);
});

it('still needs the prototype when screens are also listed, or the change is a design change', async () => {
  const listed = bare();
  put(
    listed.root,
    'plan/changes/C-001-notes.md',
    header('noScreens: true\n').replace('touches: {}', 'touches: { screens: [Home] }'),
  );
  commit(listed.root);
  expect(await needsPrototype(listed.root, 'C-001')).toBe(true);
  const design = bare('noScreens: true\n', 'First', 'design');
  expect(await needsPrototype(design.root, 'C-001')).toBe(true);
  await refused(design.root);
});

it('does not let an unsaved edit of the header waive the prototype', async () => {
  const f = bare();
  put(f.root, 'plan/changes/C-001-notes.md', header('noScreens: true\n'));
  expect(git(f.root, 'status', '--porcelain')).toContain('plan/changes/C-001-notes.md');
  expect(await needsPrototype(f.root, 'C-001')).toBe(true);
  await refused(f.root);
  await refused(f.root, person(grant));
});

it('does not let a header committed only on a change branch waive the prototype', async () => {
  const f = bare();
  git(f.root, 'checkout', '-qb', 'change/C-001-notes');
  put(f.root, 'plan/changes/C-001-notes.md', header('noScreens: true\n'));
  commit(f.root);
  expect(await needsPrototype(f.root, 'C-001')).toBe(true);
  git(f.root, 'checkout', '-q', 'main');
  expect(await needsPrototype(f.root, 'C-001')).toBe(true);
  await refused(f.root);
});

it('keeps the gate for a change that has prototype versions, saved or not', async () => {
  const f = bare('noScreens: true\n');
  expect(await needsPrototype(f.root, 'C-001')).toBe(false);
  put(f.root, 'prototype/versions/C-001.json', '{}');
  expect(await needsPrototype(f.root, 'C-001')).toBe(true);
  commit(f.root);
  rmSync(join(f.root, 'prototype/versions/C-001.json'));
  expect(await needsPrototype(f.root, 'C-001')).toBe(true);
});

it('fails closed when main has no such change file, or two', async () => {
  const f = bare('noScreens: true\n');
  put(f.root, 'plan/changes/C-001-other.md', header('noScreens: true\n'));
  commit(f.root);
  expect(await needsPrototype(f.root, 'C-001')).toBe(true);
  git(f.root, 'rm', '-rq', 'plan/changes');
  git(f.root, 'commit', '-qm', 'drop');
  expect(await needsPrototype(f.root, 'C-001')).toBe(true);
  put(f.root, 'plan/changes/C-001-notes.md', 'no header at all');
  commit(f.root);
  expect(await needsPrototype(f.root, 'C-001')).toBe(true);
  await refused(f.root);
});

it('fails closed when the change file, or its folder, is a tracked symlink', async () => {
  const file = bare('noScreens: true\n');
  const link = blob(file.root, 'elsewhere.md');
  git(file.root, 'update-index', '--cacheinfo', `120000,${link},plan/changes/C-001-notes.md`);
  git(file.root, 'commit', '-qm', 'link');
  expect(await needsPrototype(file.root, 'C-001')).toBe(true);
  const folder = bare('noScreens: true\n');
  git(folder.root, 'rm', '-rq', '--cached', 'plan/changes');
  git(
    folder.root,
    'update-index',
    '--add',
    '--cacheinfo',
    `120000,${blob(folder.root, 'elsewhere')},plan/changes`,
  );
  git(folder.root, 'commit', '-qm', 'link');
  expect(await needsPrototype(folder.root, 'C-001')).toBe(true);
});

it('reads the declaration from main, not from the agent-written worktree copy', async () => {
  const f = bare();
  put(
    join(f.root, '.ape/worktrees/C-001'),
    'plan/changes/C-001-notes.md',
    header('noScreens: true\n'),
  );
  await refused(f.root);
});

it('keeps the milestone-key refusal for a no-screens change that declares a key', async () => {
  const f = bare('noScreens: true\n', 'M-001');
  await expect(requireCodingApproval(f.root, coding)).rejects.toThrow(message);
});

it('opens its coding worktree with no prototype version recorded (the worktree has no prototype gate)', async () => {
  const f = bare('noScreens: true\n');
  const path = await ensureWorktree(f.root, 'C-001', async () => {});
  expect(existsSync(path)).toBe(true);
  expect(git(f.root, 'branch', '--list', 'change/C-001-notes')).toContain('change/C-001-notes');
});

it('fails closed when the product has no main branch', async () => {
  const f = bare('noScreens: true\n');
  expect(await needsPrototype(f.root, 'C-001')).toBe(false);
  git(f.root, 'branch', '-m', 'main', 'trunk');
  expect(await needsPrototype(f.root, 'C-001')).toBe(true);
  await refused(f.root);
});
