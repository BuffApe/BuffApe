import { type ExecFileSyncOptions, execFileSync } from 'node:child_process';
import { readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { PrototypeVersions } from '@buffcore/contracts/approvals';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  loadVersions as readVersions,
  loadVersions as resolveVersions,
} from './commands/prototype/load-versions.ts';
import { milestoneMembership } from './commands/prototype/milestone-membership.ts';
import { approvedIn, readVersions as readCallerVersions } from './commands/prototype/versions.ts';
import { requireCodingApproval } from './commands/ui/chat/coding-approval.ts';
import { prototypeApprovalOnMain } from './commands/ui/chat/worktree.ts';
import {
  brief,
  change,
  cleanup,
  commit,
  fixture,
  git,
  put,
  roadmap,
  save,
  version,
} from './test/milestone-fixture.ts';

vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof import('node:child_process')>();
  return { ...actual, execFileSync: vi.fn(actual.execFileSync) };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function legacy(root: string, source: string): PrototypeVersions {
  const { covers: _covers, approval, ...draft } = version(source);
  if (!approval) throw new Error('Fixture approval');
  const record = { change: 'C-001', versions: [draft], approved: { version: 1, approval } };
  put(root, 'prototype/versions/C-001.json', JSON.stringify(record));
  return record;
}

describe('resolver decision table (fix round 1)', () => {
  it.each(['escaped', 'alias'])('M1 %s key in malformed YAML: no legacy fallback', (kind) => {
    const { root, source } = fixture();
    legacy(root, source);
    const fields =
      kind === 'escaped' ? 'milestone: "M\\u002d001"' : 'title: &m M-001\nmilestone: *m';
    put(root, 'plan/changes/C-001-notes.md', `---\nid: C-001\n${fields}\ntouches: [\n---\n`);
    expect(() => readVersions(root, 'C-001')).toThrow(/three digits/);
  });
  it.each(['\uFEFF', '\n'])('M1 malformed front matter (%j): no legacy fallback', (prefix) => {
    const { root, source } = fixture();
    legacy(root, source);
    put(root, 'plan/changes/C-001-notes.md', prefix + brief());
    expect(() => readVersions(root, 'C-001')).toThrow(/unavailable/);
  });
  it.each(['M-1', 'm-001', 'M-0001', 'M-001/../C-001', 'M-001 junk', 'M-001: First', ' M-001 '])(
    'M1 malformed key-like header %s: refused, no legacy fallback',
    (key) => {
      const { root, source } = fixture();
      legacy(root, source);
      change(root, 'C-001', key);
      expect(() => readVersions(root, 'C-001')).toThrow(/three digits/);
    },
  );
  it.each(['tree', 'blob', 'non-ancestor', 'unknown', 'short'])('M2 source %s: refused', (kind) => {
    const { root, source } = fixture();
    let bad = source;
    if (kind === 'tree') bad = git(root, 'rev-parse', `${source}^{tree}`);
    if (kind === 'blob') bad = git(root, 'rev-parse', `${source}:plan/roadmap.md`);
    if (kind === 'unknown') bad = 'b'.repeat(40);
    if (kind === 'short') bad = source.slice(0, 8);
    if (kind === 'non-ancestor') {
      put(root, 'side.txt', 'Side commit');
      bad = commit(root);
      git(root, 'reset', '--hard', source);
    }
    save(root, [version(bad)]);
    expect(() => milestoneMembership(root, 'M-001', bad)).toThrow(/source commit/);
  });
  it.each([
    'removed then re-added',
    'moved away and back',
    'brief edited then restored',
    'brief restored on a merged branch',
  ])('M3 %s: needs next version', (kind) => {
    const { root } = fixture();
    legacy(root, git(root, 'rev-parse', 'HEAD'));
    if (kind === 'brief restored on a merged branch') git(root, 'checkout', '-qb', 'restore-brief');
    if (kind === 'removed then re-added') {
      unlinkSync(join(root, 'plan/changes/C-001-notes.md'));
      roadmap(root, []);
    } else if (kind === 'moved away and back') {
      change(root, 'C-001', 'M-002');
      put(root, 'plan/roadmap.md', '# Plan\n## M-001: First\n## M-002: Second\n- C-001\n');
    } else change(root, 'C-001', 'M-001', 'Unreviewed work.');
    commit(root);
    change(root);
    roadmap(root);
    commit(root);
    if (kind === 'brief restored on a merged branch') {
      git(root, 'checkout', '-q', 'main');
      git(root, 'merge', '--no-ff', '--no-edit', 'restore-brief');
    }
    expect(() => readVersions(root, 'C-001')).toThrow(/next version/);
  });
  it.each(['added', 'dropped'])(
    'M4 covered set %s: remaining changes need next version',
    (kind) => {
      const { root, source } = fixture(kind === 'dropped' ? ['C-001', 'C-002'] : ['C-001']);
      legacy(root, source);
      if (kind === 'dropped') {
        unlinkSync(join(root, 'plan/changes/C-002-notes.md'));
        roadmap(root);
      } else {
        change(root, 'C-002');
        roadmap(root, ['C-001', 'C-002']);
      }
      commit(root);
      expect(() => readVersions(root, 'C-001')).toThrow(/next version/);
    },
  );
  it('M5 unbound milestone signature: history only, no effective grant even after relabeling', () => {
    const { root, source } = fixture();
    const copied = save(root, [version(source)], 'M-002');
    unlinkSync(join(root, 'prototype/versions/milestones/M-002.json'));
    put(
      root,
      'prototype/versions/milestones/M-001.json',
      JSON.stringify({ ...copied, milestone: 'M-001' }),
    );
    expect(readVersions(root, 'C-001').approved).toBeUndefined();
    expect(() => approvedIn(readVersions(root, 'C-001'), 'C-001')).toThrow(
      /no approved prototype|read-only/,
    );
  });
  it('M7 malformed non-key legacy YAML: old record, bytes and callers unchanged', async () => {
    const { root, source } = fixture();
    const record = legacy(root, source);
    put(
      root,
      'plan/changes/C-001-notes.md',
      '---\nid: C-001\nmilestone: First\ntouches: [\n---\nLegacy.\n',
    );
    commit(root);
    const path = join(root, 'prototype/versions/C-001.json');
    const bytes = readFileSync(path);
    expect(readCallerVersions(root, 'C-001')).toEqual(record);
    expect(approvedIn(readVersions(root, 'C-001'), 'C-001')).toEqual(record.versions[0]);
    expect(await prototypeApprovalOnMain(root, 'C-001')).toBe(true);
    await expect(
      requireCodingApproval(root, { work: 'coding', change: 'C-001' } as never),
    ).resolves.toBeUndefined();
    expect(readFileSync(path)).toEqual(bytes);
  });
  it('M8 every Git read: bounded and no lazy fetch; failure is a plain refusal', () => {
    const { root } = fixture();
    vi.mocked(execFileSync).mockClear();
    resolveVersions(root, 'C-001');
    const calls = vi.mocked(execFileSync).mock.calls.filter(([program]) => program === 'git');
    expect(calls.length).toBeGreaterThan(0);
    for (const [, , options] of calls) {
      expect((options as ExecFileSyncOptions).timeout).toBe(2_000);
      expect((options as ExecFileSyncOptions).env?.GIT_NO_LAZY_FETCH).toBe('1');
    }
    vi.mocked(execFileSync).mockImplementationOnce(() => {
      throw Object.assign(new Error('private path must not reach caller'), { code: 'ETIMEDOUT' });
    });
    expect(() => resolveVersions(root, 'C-001')).toThrow(/source commit|unavailable/);
  });
  it.each(['no versions', 'no signature', 'one change', 'empty milestone'])(
    'no-X: %s never invents a grant',
    (kind) => {
      const { root, source } = fixture(kind === 'empty milestone' ? [] : ['C-001']);
      if (kind === 'empty milestone') {
        expect(milestoneMembership(root, 'M-001', source).covers).toEqual([]);
        return;
      }
      if (kind === 'no versions') save(root, []);
      if (kind === 'no signature') save(root, [version(source, ['C-001'], 1, false)]);
      expect(resolveVersions(root, 'C-001').approved).toBeUndefined();
    },
  );
  it('NICE reads a 200-change source in one blob batch per resolution', () => {
    const ids = Array.from(
      { length: 200 },
      (_, index) => `C-${String(index + 1).padStart(3, '0')}`,
    );
    const { root } = fixture(ids);
    vi.mocked(execFileSync).mockClear();
    const record = resolveVersions(root, 'C-001');
    expect(record.versions).toHaveLength(1);
    const calls = vi.mocked(execFileSync).mock.calls;
    expect(
      calls.filter(([, args]) => Array.isArray(args) && args.includes('--batch')),
    ).toHaveLength(1);
    expect(calls.some(([, args]) => Array.isArray(args) && args.includes('show'))).toBe(false);
  });
});
