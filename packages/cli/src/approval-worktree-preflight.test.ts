import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { readVersions } from './commands/prototype/versions.ts';
import * as authority from './commands/ui/approval-authority.ts';
import { requireCodingApproval } from './commands/ui/chat/coding-approval.ts';
import { chatErrorMessage } from './commands/ui/chat/prompt.ts';
import { ensureWorktree, openWorktree } from './commands/ui/chat/worktree.ts';
import { boundaryFixture, coding, grant, person } from './test/approval-boundary-fixture.ts';
import { brief, cleanup, commit, git, put } from './test/milestone-fixture.ts';
import { header, message } from './test/milestone-refusal-fixture.ts';

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});
it('hosted coding ignores a corrupt unrelated legacy record', async () => {
  const f = boundaryFixture(['C-001', 'C-002']);
  put(f.root, 'prototype/versions/C-002.json', 'corrupt unrelated record');
  await expect(requireCodingApproval(f.root, coding, person(grant))).resolves.toBeUndefined();
});
it.each([false, true])(
  'the real coding worktree door refuses the keyed branch before catch-up (existing=%s)',
  async (existing) => {
    const f = boundaryFixture();
    const path = join(f.root, '.ape/worktrees/C-001');
    git(f.root, 'worktree', 'add', '-qb', 'change/C-001-notes', path);
    put(path, 'plan/changes/C-001-notes.md', brief('C-001', 'M-001'));
    const branch = commit(path);
    if (!existing) git(f.root, 'worktree', 'remove', path);
    put(f.root, 'main-only.txt', 'Main advances without changing the legacy header.');
    const main = commit(f.root);
    if (!existing) await expect(requireCodingApproval(f.root, coding)).resolves.toBeUndefined();
    await expect(ensureWorktree(f.root, 'C-001', async () => {})).rejects.toThrow(message);
    const error = await openWorktree(f.root, 'C-001', new AbortController().signal, {
      install: async () => {},
    }).catch((error) => error);
    expect(chatErrorMessage(error)).toBe(message);
    expect(git(f.root, 'rev-parse', 'main')).toBe(main);
    expect(git(f.root, 'rev-parse', 'change/C-001-notes')).toBe(branch);
    expect(existsSync(path)).toBe(existing);
  },
);
it('leaves adoption during an awaited host answer to AP1.2, without a second live-header check', async () => {
  const f = boundaryFixture();
  const approval = {
    kind: 'prototype' as const,
    signatures: f.records[0]?.approved?.approval.signatures ?? [],
  };
  vi.spyOn(authority, 'judge').mockImplementation(async () => {
    header(f.root, 'milestone: M-001');
    return { allowed: true, approval };
  });
  await expect(requireCodingApproval(f.root, coding, person(grant))).resolves.toBeUndefined();
  expect(() => readVersions(f.root, 'C-001')).toThrow(message);
});
