import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { type PrototypeVersions, prototypeVersionsSchema } from '@buffcore/contracts/approvals';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readVersions as readLegacyVersions } from './commands/prototype/legacy-versions.ts';
import {
  readMilestoneVersions,
  loadVersions as readVersions,
  loadVersions as resolveVersions,
} from './commands/prototype/load-versions.ts';
import { milestoneMembership } from './commands/prototype/milestone-membership.ts';
import { approvedIn, approveVersion, recordVersion } from './commands/prototype/versions.ts';
import {
  at,
  blob,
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

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

/** A valid legacy approval makes every no-fallback test fail on the old per-change-only reader. */
function legacy(root: string, source: string, id = 'C-001'): PrototypeVersions {
  const { approval, covers: _covers, ...draft } = version(source);
  if (!approval) throw new Error('Fixture approval');
  const record = { change: id, versions: [draft], approved: { version: 1, approval } };
  put(root, `prototype/versions/${id}.json`, JSON.stringify(record));
  return record;
}

describe('source-derived milestone prototypes', () => {
  it('resolves one grant for multiple changes without per-change copies', () => {
    const { root, source } = fixture(['C-001', 'C-002']);
    expect(milestoneMembership(root, 'M-001', source).covers).toEqual(['C-001', 'C-002']);
    for (const id of ['C-001', 'C-002']) {
      expect(readVersions(root, id)).toMatchObject({
        milestone: 'M-001',
      });
      expect(readVersions(root, id).versions[0]?.commit).toBe(source);
      expect(readVersions(root, id).approved).toBeUndefined();
      expect(() => approvedIn(readVersions(root, id), id)).toThrow(/no approved prototype/);
      expect(existsSync(join(root, `prototype/versions/${id}.json`))).toBe(false);
    }
  });
  it('uses the commit for covers even when the checkout adds another change', () => {
    const { root, source } = fixture();
    change(root, 'C-002');
    roadmap(root, ['C-001', 'C-002']);
    legacy(root, source, 'C-002');
    expect(milestoneMembership(root, 'M-001', source).covers).toEqual(['C-001']);
    expect(() => approvedIn(readVersions(root, 'C-001'), 'C-001')).toThrow(/next version/);
    expect(() => approvedIn(readVersions(root, 'C-002'), 'C-002')).toThrow(
      /needs the milestone's next version/,
    );
  });
  it('refuses a change moved into another milestone even with an old per-change approval', () => {
    const { root, source } = fixture(['C-001', 'C-002']);
    legacy(root, source);
    change(root, 'C-001', 'M-002');
    put(
      root,
      'plan/roadmap.md',
      '# Plan\n## M-001: First\n- C-002: Notes\n## M-002: Second\n- C-001: Notes\n',
    );
    save(root, [version(source, [], 1)], 'M-002');
    // M-002 existed but was empty at its version source.
    const oldPlan = '# Plan\n## M-001: First\n- C-001: Notes\n- C-002: Notes\n## M-002: Second\n';
    put(root, 'plan/roadmap.md', oldPlan);
    change(root);
    const frozen = commit(root);
    save(root, [version(frozen, [])], 'M-002');
    change(root, 'C-001', 'M-002');
    put(
      root,
      'plan/roadmap.md',
      '# Plan\n## M-001: First\n- C-002: Notes\n## M-002: Second\n- C-001: Notes\n',
    );
    expect(() => approvedIn(readVersions(root, 'C-001'), 'C-001')).toThrow(
      /needs the milestone's next version/,
    );
  });
  it.each(['body', 'header', 'whitespace', 'rename'])(
    'an edited brief (%s) cannot borrow a source grant',
    (kind) => {
      const { root, source } = fixture();
      legacy(root, source);
      if (kind === 'body') change(root, 'C-001', 'M-001', 'Different work.');
      if (kind === 'header')
        put(
          root,
          'plan/changes/C-001-notes.md',
          brief().replace('title: Notes', 'title: Different'),
        );
      if (kind === 'whitespace') put(root, 'plan/changes/C-001-notes.md', `${brief()}\n`);
      if (kind === 'rename') {
        unlinkSync(join(root, 'plan/changes/C-001-notes.md'));
        put(root, 'plan/changes/C-001-renamed.md', brief());
      }
      expect(() => approvedIn(readVersions(root, 'C-001'), 'C-001')).toThrow(
        /needs the milestone's next version/,
      );
    },
  );
  it('does not confuse a title rename, CRLF checkout, or list order with a changed brief', () => {
    const { root, source } = fixture(['C-001', 'C-002']);
    put(root, 'plan/changes/C-001-notes.md', brief().replaceAll('\n', '\r\n'));
    put(root, 'plan/roadmap.md', '# Plan\n## M-001: Renamed\n- C-002: Notes\n- C-001: Notes\n');
    expect(readVersions(root, 'C-001').versions[0]?.commit).toBe(source);
  });
  it.each([
    ['extra', ['C-001', 'C-002', 'C-003']],
    ['missing', ['C-001']],
    ['reordered', ['C-002', 'C-001']],
    ['duplicate', ['C-001', 'C-001']],
  ])('rejects %s covers without falling back', (_kind, covers) => {
    const { root, source } = fixture(['C-001', 'C-002']);
    legacy(root, source);
    save(root, [version(source, covers)]);
    expect(() => approvedIn(readVersions(root, 'C-001'), 'C-001')).toThrow(
      /covered changes|record is invalid/,
    );
  });
  it.each(['missing', 'json', 'wrong-id', 'duplicate-version', 'status'])(
    'fails closed for a %s milestone record',
    (kind) => {
      const { root, source } = fixture();
      legacy(root, source);
      const path = 'prototype/versions/milestones/M-001.json';
      if (kind === 'missing') unlinkSync(join(root, path));
      if (kind === 'json') put(root, path, '{');
      if (kind === 'wrong-id')
        put(root, path, JSON.stringify({ milestone: 'M-002', versions: [version(source)] }));
      if (kind === 'duplicate-version') save(root, [version(source), version(source)]);
      if (kind === 'status')
        put(
          root,
          path,
          JSON.stringify({ milestone: 'M-001', versions: [version(source)], approved: true }),
        );
      expect(() => readVersions(root, 'C-001')).toThrow(
        kind === 'missing' ? /record is missing/ : /record is invalid/,
      );
    },
  );
  it.each([
    'roadmap',
    'record-files',
    'nested-record',
    'uppercase-json',
    'change-files',
    'listed-twice',
  ])('rejects duplicate ids in %s', (kind) => {
    const { root, source } = fixture();
    legacy(root, source);
    if (kind === 'roadmap')
      put(root, 'plan/roadmap.md', '# Plan\n## M-001: First\n- C-001\n## M-001: Again\n');
    if (kind === 'record-files')
      put(
        root,
        'prototype/versions/milestones/copy.json',
        JSON.stringify({ milestone: 'M-001', versions: [version(source)] }),
      );
    if (kind === 'nested-record' || kind === 'uppercase-json')
      put(
        root,
        `prototype/versions/milestones/${kind === 'nested-record' ? 'nested/copy.json' : 'copy.JSON'}`,
        JSON.stringify({ milestone: 'M-001', versions: [version(source)] }),
      );
    if (kind === 'change-files') put(root, 'plan/changes/C-001-copy.md', brief());
    if (kind === 'listed-twice')
      put(root, 'plan/roadmap.md', '# Plan\n## M-001: First\n- C-001\n- C-001\n');
    expect(() => readVersions(root, 'C-001')).toThrow(/more than once|do not agree/);
  });
  it('refuses duplicate JSON keys rather than accepting the last grant', () => {
    const { root, source } = fixture();
    legacy(root, source);
    put(
      root,
      'prototype/versions/milestones/M-001.json',
      `{"milestone":"M-002","milestone":"M-001","versions":[${JSON.stringify(version(source))}]}`,
    );
    expect(() => readVersions(root, 'C-001')).toThrow(/record is invalid/);
  });
  it.each(['M-1', 'M-0001', 'M-no', 'M-001/title'])(
    'refuses malformed milestone identity %s',
    (key) => {
      const { root, source } = fixture();
      expect(() => readMilestoneVersions(root, key)).toThrow(/three digits/);
      expect(() => milestoneMembership(root, key, source)).toThrow(/three digits/);
    },
  );
  it.each(['commit', 'fingerprint', 'kind'])('rejects an approval with the wrong %s', (kind) => {
    const { root, source } = fixture();
    legacy(root, source);
    const entry = version(source);
    const signature = entry.approval?.signatures[0];
    if (kind === 'commit' && signature) signature.commit = 'b'.repeat(40);
    if (kind === 'fingerprint' && signature) signature.fingerprint = 'another';
    if (kind === 'kind' && entry.approval) entry.approval.kind = 'brand';
    save(root, [entry]);
    expect(() => readVersions(root, 'C-001')).toThrow(/approval does not match/);
    expect(() => approvedIn(readVersions(root, 'C-001'), 'C-001')).toThrow();
  });
  it('rejects duplicate keys and changed membership at the source, not only in the checkout', () => {
    const { root } = fixture();
    put(root, 'plan/roadmap.md', '# Plan\n## M-001: First\n- C-001\n## M-001: Duplicate\n');
    const source = commit(root);
    roadmap(root);
    save(root, [version(source)]);
    expect(() => readVersions(root, 'C-001')).toThrow(/more than once/);
  });
  it('rejects unknown source commits and mismatched roadmap/header membership', () => {
    const { root } = fixture();
    save(root, [version('b'.repeat(40))]);
    expect(() => readVersions(root, 'C-001')).toThrow(/source commit/);
    const source = commit(root);
    save(root, [version(source)]);
    roadmap(root, []);
    expect(() => readVersions(root, 'C-001')).toThrow(/do not agree/);
  });
  it('reads a historical record in a subfolder but resolves the current checkout scope', () => {
    const { root, source } = fixture(['C-001'], 'products/notes');
    const saved = commit(root);
    expect(resolveVersions(root, 'C-001', saved).versions[0]?.commit).toBe(source);
    change(root, 'C-001', 'M-001', 'Edited later.');
    expect(() => resolveVersions(root, 'C-001', saved)).toThrow(/next version/);
    expect(() => approvedIn(readVersions(root, 'C-001'), 'C-001')).toThrow(/next version/);
  });
  it('does not let refs/replace rewrite a frozen source brief into the current brief', () => {
    const { root, source } = fixture();
    legacy(root, source);
    const edited = brief('C-001', 'M-001', 'Unreviewed work.');
    change(root, 'C-001', 'M-001', 'Unreviewed work.');
    const original = git(root, 'rev-parse', `${source}:plan/changes/C-001-notes.md`);
    git(root, 'replace', original, blob(root, edited));
    expect(() => approvedIn(readVersions(root, 'C-001'), 'C-001')).toThrow(/next version/);
  });
});

describe('empty states and milestone history', () => {
  it('reads no versions without inventing approval', () => {
    const { root } = fixture();
    save(root, []);
    expect(readVersions(root, 'C-001')).toEqual({
      change: 'C-001',
      milestone: 'M-001',
      versions: [],
    });
    expect(() => approvedIn(readVersions(root, 'C-001'), 'C-001')).toThrow(/no approved prototype/);
  });
  it('reads an unsigned version and a milestone with no changes', () => {
    const { root, source } = fixture([]);
    save(root, [version(source, [], 1, false)]);
    expect(readMilestoneVersions(root, 'M-001').record.versions[0]?.covers).toEqual([]);
    const one = fixture();
    save(one.root, [version(one.source, ['C-001'], 1, false)]);
    expect(readVersions(one.root, 'C-001').approved).toBeUndefined();
    expect(() => approvedIn(readVersions(one.root, 'C-001'), 'C-001')).toThrow(
      /no approved prototype/,
    );
  });
  it('keeps history and the completed approval when a later version is unsigned or partial', () => {
    const { root, source } = fixture();
    const first = version(source);
    const partial = version(source, ['C-001'], 3);
    if (partial.approval)
      partial.approval.rule = { kind: 'two', of: ['person@example.test', 'other@example.test'] };
    save(root, [first, version(source, ['C-001'], 2, false), partial]);
    expect(readMilestoneVersions(root, 'M-001').record.versions[0]).toEqual(first);
    expect(readVersions(root, 'C-001').versions.at(-1)?.version).toBe(3);
    expect(readVersions(root, 'C-001').approved).toBeUndefined();
    const signer = partial.approval?.signatures[0];
    if (signer) partial.approval?.signatures.push({ ...signer, by: 'other@example.test' });
    save(root, [first, version(source, ['C-001'], 2, false), partial]);
    expect(readVersions(root, 'C-001').approved).toBeUndefined();
    expect(
      readMilestoneVersions(root, 'M-001').record.versions[2]?.approval?.signatures,
    ).toHaveLength(2);
  });
  it('does not copy or write milestone approvals through any legacy write', async () => {
    const { root } = fixture();
    const path = join(root, 'prototype/versions/milestones/M-001.json');
    const before = readFileSync(path, 'utf8');
    expect(() => approveVersion(root, 'C-001', 1, 'person@example.test', new Date(at))).toThrow(
      /AP1.2/,
    );
    await expect(recordVersion(root, 'C-001', 'Draft')).rejects.toThrow(/AP1.2/);
    expect(readFileSync(path, 'utf8')).toBe(before);
    expect(existsSync(join(root, 'prototype/versions/C-001.json'))).toBe(false);
  });
});

describe('legacy compatibility through the shared resolver', () => {
  it.each([
    'none',
    'unsigned',
    'approved',
    'draft',
    'partial',
    'wrong-commit',
    'wrong-fingerprint',
  ])('preserves the %s fixture unchanged', (kind) => {
    const { root, source } = fixture();
    change(root, 'C-001', 'First');
    const raw = legacy(root, source);
    if (kind === 'none') {
      unlinkSync(join(root, 'prototype/versions/C-001.json'));
    } else {
      if (kind === 'unsigned') delete raw.approved;
      const draft = raw.versions[0];
      if (kind === 'draft' && draft) raw.versions.push({ ...draft, version: 2 });
      if (kind === 'partial' && raw.approved?.approval)
        raw.approved.approval.rule = {
          kind: 'two',
          of: ['person@example.test', 'other@example.test'],
        };
      if (kind === 'wrong-commit' && raw.approved?.approval.signatures[0])
        raw.approved.approval.signatures[0].commit = 'b'.repeat(40);
      if (kind === 'wrong-fingerprint' && raw.approved?.approval.signatures[0])
        raw.approved.approval.signatures[0].fingerprint = 'wrong';
      put(root, 'prototype/versions/C-001.json', JSON.stringify(raw));
    }
    const before = existsSync(join(root, 'prototype/versions/C-001.json'))
      ? readFileSync(join(root, 'prototype/versions/C-001.json'), 'utf8')
      : undefined;
    const old = before
      ? prototypeVersionsSchema.parse(JSON.parse(before))
      : { change: 'C-001', versions: [] };
    expect(resolveVersions(root, 'C-001')).toEqual(old);
    const approved = (get: () => unknown) => {
      try {
        return get();
      } catch (error) {
        return (error as Error).message;
      }
    };
    expect(approved(() => approvedIn(readLegacyVersions(root, 'C-001'), 'C-001'))).toEqual(
      approved(() => approvedIn(old, 'C-001')),
    );
    if (before)
      expect(readFileSync(join(root, 'prototype/versions/C-001.json'), 'utf8')).toBe(before);
  });
  it.each(['First', 'Milestone 1'])(
    'does not infer adoption from a roadmap heading (%s)',
    (heading) => {
      const { root, source } = fixture();
      change(root, 'C-001', heading);
      const raw = legacy(root, source);
      expect(readVersions(root, 'C-001')).toEqual(raw);
      expect(readVersions(root, 'C-001').versions.at(-1)?.version).toBe(1);
      expect(git(root, 'status', '--porcelain')).toContain('prototype/');
    },
  );
});
