import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type ApprovalRule, approvalHolds } from '@buffcore/contracts/approvals';
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import { approvalRule, ruleT, signApproval } from './commands/approval-rules.ts';
import { dataResult } from './commands/prototype/data.ts';
import { approvedVersion, approveVersion, readVersions } from './commands/prototype/versions.ts';
import { approvalBound } from './commands/ui/approval-authority.ts';

let root: string;
const at = new Date('2026-11-03T12:00:00Z');
const people = ['a@example.test', 'b@example.test', 'c@example.test'];
const rule: ApprovalRule = { kind: 'two', of: people };
const put = (name: string, text: string) => {
  mkdirSync(join(root, name, '..'), { recursive: true });
  writeFileSync(join(root, name), text);
};
const policy = (value: unknown) =>
  put('plan/approvals.md', `---\n${JSON.stringify(value)}\n---\nNotes.\n`);
const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();
const saved = () => readFileSync(join(root, 'prototype/versions/C-012.json'), 'utf8');

beforeEach(() => {
  vi.stubEnv('LC_ALL', 'en');
  root = mkdtempSync(join(tmpdir(), 'ape-br35d-'));
  git('init', '-q', '-b', 'draft');
  git('config', 'user.email', people[0] as string);
  git('config', 'user.name', 'Fixture');
  git('config', 'core.autocrlf', 'false');
  put('fixture.txt', 'fixture');
  git('add', '.');
  git('-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture');
  const commit = git('rev-parse', 'HEAD');
  put(
    'prototype/versions/C-012.json',
    JSON.stringify({
      change: 'C-012',
      versions: [1, 2].map((version) => ({
        version,
        commit,
        report: 'r',
        data: 'd',
        design: 's',
        why: 'Fixture',
        at: at.toISOString(),
      })),
    }),
  );
  policy({ prototype: rule });
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe('rule-backed version writes', () => {
  it('keeps every distinct signature and freezes the selected version when the rule holds', () => {
    const first = approveVersion(root, 'C-012', 1, people[0] as string, at);
    assert(first.approved);
    expect(approvalHolds(first.approved.approval, at)).toBe(false);
    expect(() => approvedVersion(root, 'C-012', at)).toThrow(/no approved/);
    const second = approveVersion(root, 'C-012', undefined, people[1] as string, at);
    expect(second.approved?.version).toBe(1);
    expect(second.approved?.approval.rule).toEqual(rule);
    expect(second.approved?.approval.signatures.map((s) => s.by)).toEqual(people.slice(0, 2));
    expect(approvedVersion(root, 'C-012', at).version).toBe(1);
    const bytes = saved();
    expect(() => approveVersion(root, 'C-012', 1, people[2] as string, at)).toThrow(
      /already approved at v1/,
    );
    expect(saved()).toBe(bytes);
  });

  it.each(['a@example.test', ' A@example.test ', 'outsider@example.test'])(
    'refuses duplicate or unnamed signer %s without changing bytes',
    (by) => {
      approveVersion(root, 'C-012', 1, people[0] as string, at);
      const bytes = saved();
      expect(() => approveVersion(root, 'C-012', 1, by, at)).toThrow(/already signed|not named/);
      expect(saved()).toBe(bytes);
    },
  );

  it('refuses to pool signatures across versions or changed fingerprints', () => {
    approveVersion(root, 'C-012', 1, people[0] as string, at);
    expect(() => approveVersion(root, 'C-012', 2, people[1] as string, at)).toThrow(/same version/);
    const record = readVersions(root, 'C-012');
    assert(record.versions[0]);
    record.versions[0].design = 'changed';
    put('prototype/versions/C-012.json', JSON.stringify(record));
    expect(() => approveVersion(root, 'C-012', 1, people[1] as string, at)).toThrow(/same version/);
  });

  it('pins the first rule even if the plan is weakened or removed between signatures', () => {
    approveVersion(root, 'C-012', 1, people[0] as string, at);
    policy({ prototype: { kind: 'one', of: ['outsider@example.test'] } });
    expect(() => approveVersion(root, 'C-012', 1, 'outsider@example.test', at)).toThrow(
      /not named/,
    );
    const record = approveVersion(root, 'C-012', 1, people[1] as string, at);
    expect(record.approved?.approval.rule).toEqual(rule);
  });

  it('fails closed if main policy becomes malformed between signatures', () => {
    git('add', 'plan/approvals.md');
    git('-c', 'commit.gpgsign=false', 'commit', '-qm', 'policy');
    git('branch', '-m', 'main');
    approveVersion(root, 'C-012', 1, people[0] as string, at);
    const bytes = saved();
    put('plan/approvals.md', 'No front matter');
    git('add', 'plan/approvals.md');
    git('-c', 'commit.gpgsign=false', 'commit', '-qm', 'broken policy');
    expect(() => approveVersion(root, 'C-012', 1, people[1] as string, at)).toThrow(/Invalid plan/);
    expect(saved()).toBe(bytes);
  });

  it('records trusted role evidence and refuses a Git signer claiming the role by name', () => {
    policy({ prototype: { kind: 'two', of: ['role:maintainer'] } });
    expect(() => approveVersion(root, 'C-012', 1, 'role:maintainer', at)).toThrow(/not named/);
    approveVersion(root, 'C-012', 1, 'Ada', at, 'maintainer');
    expect(() => approveVersion(root, 'C-012', 1, 'Bea', at, 'reviewer')).toThrow(/not named/);
    const record = approveVersion(root, 'C-012', 1, 'Bea', at, 'maintainer');
    assert(record.approved);
    expect(approvalHolds(record.approved.approval, at)).toBe(true);
  });

  it('refuses late majority signatures but preserves an approval signed in time', () => {
    policy({ prototype: { kind: 'majority', of: people, by: '2026-11-03' } });
    approveVersion(root, 'C-012', 1, people[0] as string, at);
    const late = new Date('2026-11-04T00:00:00Z');
    expect(() => approvedVersion(root, 'C-012', late)).toThrow(/no approved/);
    expect(() => approveVersion(root, 'C-012', 1, people[1] as string, late)).toThrow(/deadline/);
    approveVersion(root, 'C-012', 1, people[1] as string, at);
    expect(approvedVersion(root, 'C-012', late).version).toBe(1);
  });

  it('build checks refuse partial approvals and signatures for a different recorded version', async () => {
    approveVersion(root, 'C-012', 1, people[0] as string, at);
    await expect(dataResult(root, { change: 'C-012', check: true })).rejects.toThrow(/no approved/);
    approveVersion(root, 'C-012', 1, people[1] as string, at);
    const record = readVersions(root, 'C-012');
    assert(record.versions[0]);
    record.versions[0].commit = 'f'.repeat(40);
    put('prototype/versions/C-012.json', JSON.stringify(record));
    await expect(dataResult(root, { change: 'C-012', check: true })).rejects.toThrow(/no approved/);
  });
});

describe('approval plan', () => {
  it('only signs and binds a plan approval by a person', () => {
    const signature = {
      by: people[0] as string,
      at: at.toISOString(),
      commit: git('rev-parse', 'HEAD'),
      fingerprint: 'plan-v1',
    };
    const artifact = { kind: 'plan' as const, version: null, ...signature };
    const agent = { ...signature, agent: 'codex' };
    expect(() => signApproval(undefined, 'plan', agent)).toThrow(ruleT('approvals.artifact'));
    const signed = signApproval(undefined, 'plan', signature);
    expect(signed.signatures).toEqual([signature]);
    expect(approvalHolds(signed, at)).toBe(true);
    expect(approvalBound(signed, artifact)).toBe(true);
  });

  it('does not bind an agent-signed plan, including a record with a person too', () => {
    const artifact = {
      kind: 'plan' as const,
      version: null,
      commit: git('rev-parse', 'HEAD'),
      fingerprint: 'plan-v1',
    };
    const person = { by: people[0] as string, at: at.toISOString(), ...artifact };
    const agent = { ...person, by: 'agent@example.test', agent: 'codex' };
    for (const signatures of [[agent], [agent, person]])
      expect(approvalBound({ kind: 'plan', signatures }, artifact)).toBe(false);
    expect(approvalBound({ kind: 'plan', signatures: [person] }, artifact)).toBe(true);
  });

  it.each(['brand', 'prototype', 'merge'] as const)('reads the rule for %s', (kind) => {
    policy({ [kind]: rule });
    expect(approvalRule(root, kind)).toEqual(rule);
  });
  it.each(['brand', 'prototype', 'merge'] as const)(
    'reads %s from main when the branch weakens it',
    (kind) => {
      policy({ [kind]: rule });
      git('add', 'plan/approvals.md');
      git('-c', 'commit.gpgsign=false', 'commit', '-qm', 'main policy');
      git('branch', 'main');
      policy({ [kind]: null });
      expect(approvalRule(root, kind)).toEqual(rule);
      if (kind === 'prototype') {
        const record = approveVersion(root, 'C-012', 1, people[0] as string, at);
        assert(record.approved);
        expect(approvalHolds(record.approved.approval, at)).toBe(false);
      }
    },
  );
  it('uses defaults when main has no policy, ignoring a branch policy', () => {
    git('branch', 'main');
    expect(approvalRule(root, 'prototype')).toBeUndefined();
  });
  it.each(['money', 'plan'] as const)(
    'refuses an unenforced %s rule even when reading another kind',
    (kind) => {
      policy({ [kind]: rule });
      expect(() => approvalRule(root, kind)).toThrow(
        /only to brand, prototype, release, places and merge/,
      );
      expect(() => approvalRule(root, 'prototype')).toThrow(
        /only to brand, prototype, release, places and merge/,
      );
      policy({ [kind]: null });
      expect(approvalRule(root, kind)).toBeUndefined();
    },
  );
  it('missing and null entries preserve defaults', () => {
    rmSync(join(root, 'plan/approvals.md'));
    expect(approvalRule(root, 'prototype')).toBeUndefined();
    policy({ prototype: null });
    expect(approvalRule(root, 'prototype')).toBeUndefined();
  });
  it.each([
    'no header',
    '---\nprototype: {kind: three}\n---\n',
    '---\nprototype: [\n---\n',
    '---\ndata: null\n---\n',
  ])('fails closed on bad policy %s', (text) => {
    put('plan/approvals.md', text);
    expect(() => approveVersion(root, 'C-012', 1, people[0] as string, at)).toThrow(/Invalid plan/);
    expect(readVersions(root, 'C-012').approved).toBeUndefined();
  });
  it('has Spanish refusals', () => {
    vi.stubEnv('LC_ALL', 'es');
    expect(ruleT('approvals.signer')).toBe('Esta persona no figura en la regla de aprobación.');
  });
});
