import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import * as screens from './commands/change-screens.ts';
import { studioSave } from './commands/ui/save-route.ts';
import { clearProducts, commit, git, product, put } from './test/autopilot-fixture.ts';

/**
 * Whether a change needs its prototype (`noScreens`) is a person's decision: an automatic save
 * that changes it, read by the gate's own reader on the tree it would commit, waits for a person.
 */
vi.setConfig({ testTimeout: 30_000 });
afterEach(() => vi.restoreAllMocks());
afterAll(clearProducts);
const file = 'plan/changes/C-001-notes.md';
const versions = 'prototype/versions/C-001.json';
const header = (extra: string, screens = '', id = 'C-001') =>
  `---\nid: ${id}\ntitle: Notes\nmilestone: First\ntype: feature\ntouches: {${screens}}\n${extra}doneWhen: [pnpm test]\n---\nNotes.\n`;
const waiver = header('noScreens: true\n');
const automatic = { chat: 'plan-chat', allowed: () => true };

/** The studio's two steps: a preview with its fingerprint, then the confirmed save. */
async function save(root: string, auto?: typeof automatic, requested?: string[]) {
  const body = { step: 'plan' as const, ...(requested ? { files: requested } : {}) };
  const first = await studioSave(root, body, undefined, auto);
  if (!('fingerprint' in first) || typeof first.fingerprint !== 'string') return first;
  const files = 'preview' in first ? (first.preview as string[]) : [];
  return studioSave(root, { step: 'plan', fingerprint: first.fingerprint, files }, undefined, auto);
}

/** An automatic save waits for a person: main does not move, and the words name the files. */
async function held(root: string, files: string[], requested?: string[]) {
  const head = git(root, 'rev-parse', 'HEAD');
  const result = await save(root, automatic, requested);
  expect(result.ok).toBe(false);
  expect(result.detail).toMatch(/prototype approval/);
  for (const name of files) expect(result.detail).toContain(name);
  expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
}

function planned(text = header('', ' screens: [Home] ')) {
  const root = product();
  put(root, file, text);
  commit(root);
  return root;
}

it('holds an automatic plan save that adds noScreens, for a person', async () => {
  const root = planned();
  put(root, file, waiver);
  await held(root, [file]);
  expect(await screens.needsPrototype(root, 'C-001')).toBe(true);
});

it.each([
  ['main has no such change yet', undefined],
  ['main has screens', header('', ' screens: [Home] ')],
  ['main cannot read the header', '---\nid: C-001\ntitle: [\n---\nNotes.\n'],
])('holds an automatic save that waives the prototype when %s', async (_name, onMain) => {
  const root = onMain ? planned(onMain) : product();
  put(root, file, waiver);
  await held(root, [file]);
});

// A header another reader stops early in: the gate's own reader takes all of it, so must the hold.
const opened = (start: string, text: string) => text.replace(/^---\n/, `---\n${start}\n--- \n`);
it('holds the waiver written after a blank line and a spaced marker, and a person may save it', async () => {
  const root = planned();
  const text = opened('', waiver.replace('type: feature', 'type: extension'));
  put(root, file, text);
  await held(root, [file]);
  expect(await screens.needsPrototype(root, 'C-001')).toBe(true);
  // The same bytes do waive the prototype once a person saves them: the hold was needed.
  expect((await save(root)).ok).toBe(true);
  expect(await screens.needsPrototype(root, 'C-001')).toBe(false);
});

it.each([
  ['a blank line', ''],
  ['a comment', '# notes'],
  ['a YAML directive', '%YAML 1.2'],
])('holds the waiver after %s, whatever main opens with', async (_name, start) => {
  const root = planned(opened(start, header('', ' screens: [Home] ')));
  put(root, file, opened(start, waiver));
  await held(root, [file]);
});

it('holds an automatic save that changes or removes the waiver', async () => {
  const root = planned();
  put(root, file, waiver);
  expect((await save(root)).ok).toBe(true);
  put(root, file, header('noScreens: false\n'));
  await held(root, [file]);
  put(root, file, header('', ' screens: [Home] '));
  await held(root, [file]);
  rmSync(join(root, file));
  await held(root, [file]);
});

it('holds a save that removes or adds a second change file for a no-screens change', async () => {
  const other = 'plan/changes/C-001-other.md';
  const root = planned(waiver);
  put(root, other, header(''));
  commit(root);
  // Two files for one change need the prototype; deleting one would waive it.
  expect(await screens.needsPrototype(root, 'C-001')).toBe(true);
  rmSync(join(root, other));
  await held(root, [other]);
  git(root, 'rm', '-q', other);
  git(root, 'commit', '-qm', 'one file');
  expect(await screens.needsPrototype(root, 'C-001')).toBe(false);
  put(root, other, header(''));
  await held(root, [other]);
});

it('holds a save that removes or adds the prototype versions of a no-screens change', async () => {
  const root = planned(waiver);
  put(root, versions, '{}\n');
  commit(root);
  expect(await screens.needsPrototype(root, 'C-001')).toBe(true);
  rmSync(join(root, versions));
  await held(root, [versions], [versions]);
  git(root, 'rm', '-q', versions);
  git(root, 'commit', '-qm', 'no versions');
  expect(await screens.needsPrototype(root, 'C-001')).toBe(false);
  put(root, versions, '{}\n');
  await held(root, [versions], [versions]);
});

it('holds the save, failing closed, when a tree cannot be read', async () => {
  const root = planned();
  put(root, file, header('', ' screens: [Home] ').replace('title: Notes', 'title: Better'));
  vi.spyOn(screens, 'readTree').mockRejectedValue(new Error('EACCES: permission denied'));
  await held(root, [file]);
});

it('leaves an automatic save that keeps what each change needs as it was', async () => {
  const root = planned();
  put(root, file, header('', ' screens: [Home] ').replace('title: Notes', 'title: Better notes'));
  expect((await save(root, automatic)).ok).toBe(true);
  expect(git(root, 'show', `HEAD:${file}`)).toContain('Better notes');
  // A new change, or one whose header does not read, waives nothing: Autopilot plans on.
  put(root, 'plan/changes/C-002-more.md', header('', '', 'C-002'));
  put(root, 'plan/changes/C-003-draft.md', '---\nid: C-003\ntitle: [\n---\nDraft.\n');
  expect((await save(root, automatic)).ok).toBe(true);
  expect(git(root, 'show', 'HEAD:plan/changes/C-002-more.md')).toContain('C-002');
  // A header that already waives stays saveable while it keeps waiving.
  put(root, file, waiver);
  expect((await save(root)).ok).toBe(true);
  put(root, file, waiver.replace('title: Notes', 'title: Again'));
  expect((await save(root, automatic)).ok).toBe(true);
  expect(await screens.needsPrototype(root, 'C-001')).toBe(false);
});

it('lets a person save the declaration themselves', async () => {
  const root = planned();
  put(root, file, waiver);
  const result = await save(root);
  expect(result).toMatchObject({ ok: true });
  expect(git(root, 'show', `HEAD:${file}`)).toContain('noScreens: true');
});
