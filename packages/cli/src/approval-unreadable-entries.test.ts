import * as fs from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, type TestContext, vi } from 'vitest';
import { readVersions } from './commands/prototype/versions.ts';
import { boundaryFixture } from './test/approval-boundary-fixture.ts';
import { brief, cleanup, put } from './test/milestone-fixture.ts';

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();
  return { ...actual, readdirSync: vi.fn(actual.readdirSync), statSync: vi.fn(actual.statSync) };
});
let context: TestContext;
beforeEach(async (value) => {
  context = value;
  const actual = await vi.importActual<typeof import('node:fs')>('node:fs');
  vi.mocked(fs.readdirSync).mockImplementation(actual.readdirSync);
  vi.mocked(fs.statSync).mockImplementation(actual.statSync);
});
afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});
it.each(['dangling', 'loop'])('an unreadable %s symlink keeps legacy record behavior', (kind) => {
  const f = boundaryFixture();
  const name = 'C-001-link.md';
  const path = join(f.root, 'plan/changes', name);
  try {
    fs.symlinkSync(kind === 'loop' ? name : 'missing-target.md', path, 'file');
  } catch (error) {
    return context.skip(
      `OS cannot create a file symlink: ${(error as NodeJS.ErrnoException).code}`,
    );
  }
  expect(readVersions(f.root, 'C-001')).toEqual(f.records[0]);
});
it('an unreadable regular entry keeps legacy record behavior', (context) => {
  const f = boundaryFixture();
  const path = join(f.root, 'plan/changes/C-001-unreadable.md');
  put(f.root, 'plan/changes/C-001-unreadable.md', brief('C-001', 'M-001'));
  fs.chmodSync(path, 0);
  try {
    let readable = false;
    try {
      fs.readFileSync(path);
      readable = true;
    } catch {
      /* Intended unreadable entry. */
    }
    if (readable) return context.skip('This OS/account does not deny file reads with chmod');
    expect(readVersions(f.root, 'C-001')).toEqual(f.records[0]);
  } finally {
    fs.chmodSync(path, 0o600);
  }
});
it.each(['ELOOP', 'EACCES'])(
  'a stat %s is skipped without swallowing readable key refusals',
  (code) => {
    const f = boundaryFixture();
    vi.mocked(fs.readdirSync).mockReturnValue([
      { name: 'C-001-inaccessible.md', isFile: () => false, isSymbolicLink: () => true },
    ] as never);
    vi.mocked(fs.statSync).mockImplementation(() => {
      throw Object.assign(new Error('Cannot stat entry'), { code });
    });
    expect(readVersions(f.root, 'C-001')).toEqual(f.records[0]);
  },
);
