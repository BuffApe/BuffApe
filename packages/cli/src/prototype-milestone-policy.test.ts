import { linkSync, mkdirSync, readdirSync, readFileSync, symlinkSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { MilestonePrototypeVersions, Signature } from '@buffcore/contracts/approvals';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  ApprovalRequest,
  ApprovalResult,
  AuthorityPort,
  PreparedApproval,
} from './commands/prototype/approval-contract.ts';
import {
  approvalReads,
  finishApproval,
  finishApprovals,
  prepareApproval,
  refreshApproval,
} from './commands/prototype/final-approval.ts';
import { milestoneBytes } from './commands/prototype/milestone-policy.ts';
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

vi.setConfig({ testTimeout: 30_000 });
afterEach(cleanup);

const local = { mode: 'local', signer: { by: 'second@example.test' } } as const;
const ask = (root: string, extra: Partial<ApprovalRequest> = {}, reads = approvalReads()) =>
  prepareApproval(
    { purpose: 'build', scope: { change: 'C-001' }, root, authority: local, ...extra },
    reads,
  );
const kind = async (root: string, extra: Partial<ApprovalRequest> = {}) =>
  (await ask(root, extra)).result;
const key = (result: ApprovalResult) => ('sentence' in result ? result.sentence.key : result.kind);
const S = 'prototype.scopeChanged';

type Approval = NonNullable<MilestonePrototypeVersions['versions'][number]['approval']>;
/** A milestone record whose newest version is unsigned (or carries `approval`), and sign helpers. */
function unsigned(approval?: (source: string) => Approval) {
  const made = fixture();
  const first = {
    ...version(made.source, ['C-001'], 1, false),
    ...(approval ? { approval: approval(made.source) } : {}),
  };
  const record = save(made.root, [first]);
  const base = JSON.stringify(record);
  const sig = (by: string, extra: Partial<Signature> = {}): Signature => ({
    by,
    at,
    commit: made.source,
    fingerprint: 'r:d:s',
    ...extra,
  });
  const bytes = (signatures: Signature[], extra: object = {}) =>
    milestoneBytes({
      ...record,
      versions: [{ ...first, approval: { kind: 'prototype', signatures, ...extra } }],
    });
  const expected = {
    kind: 'prototype',
    scope: { milestone: 'M-001' },
    version: 1,
    commit: made.source,
    fingerprint: 'r:d:s',
  } as const;
  const sign = (candidate?: string, authority: ApprovalRequest['authority'] = local) =>
    prepareApproval({
      purpose: 'sign',
      scope: { milestone: 'M-001' },
      root: made.root,
      authority,
      expected,
      ...(candidate ? { candidate: { base, bytes: candidate } } : {}),
    });
  return { ...made, record, base, sig, bytes, expected, sign };
}

describe('the approval contract', () => {
  it('a forged history value cannot become a grant', async () => {
    const { root } = fixture();
    const real = await ask(root);
    expect(real.result.kind).toBe('granted');
    expect(finishApproval(real).kind).toBe('granted');
    const forged = JSON.parse(JSON.stringify(real)) as PreparedApproval;
    expect(key(finishApproval(forged))).toBe(S);
    const history = await ask(root, { purpose: 'history' });
    const lifted = { ...history, result: { ...real.result } } as PreparedApproval;
    expect(finishApproval(lifted).kind).toBe('refused');
  });

  it('partial is not a grant, locally or from a pending host or another artifact', async () => {
    const { root, source } = fixture();
    save(root, [version(source, ['C-001'], 1, false)]);
    expect((await kind(root)).kind).toBe('partial');
    const pending: AuthorityPort = async () => ({ allowed: true, approval: null });
    expect((await kind(root, { authority: { mode: 'hosted', port: pending } })).kind).toBe(
      'partial',
    );
    const other = {
      kind: 'prototype' as const,
      signatures: [{ by: 'a@example.test', at, commit: source, fingerprint: 'x:y:z' }],
    };
    const wrong: AuthorityPort = async () => ({ allowed: true, approval: other });
    expect((await kind(root, { authority: { mode: 'hosted', port: wrong } })).kind).toBe('partial');
  });

  it('only sign submits a vote; a refresh or a repeated sign call never votes again', async () => {
    const { root, sign, bytes, sig } = unsigned();
    const actions: string[] = [];
    const approval = { kind: 'prototype' as const, signatures: [sig('second@example.test')] };
    const port: AuthorityPort = async ({ action, artifact }) => {
      actions.push(`${action}:${JSON.stringify(artifact.scope)}`);
      return { allowed: true, approval };
    };
    const hosted = { mode: 'hosted', port } as const;
    const signed = await sign(undefined, hosted);
    expect(signed.result.kind).toBe('granted');
    const refreshed = await refreshApproval(signed);
    expect(refreshed.result).toMatchObject({ kind: 'granted', artifact: { version: 1 } });
    await ask(root, { authority: hosted });
    expect(await sign(bytes([sig('second@example.test')]), hosted)).toBe(signed);
    expect(actions).toEqual([
      'approve:{"milestone":"M-001"}',
      'check:{"milestone":"M-001"}',
      'check:{"milestone":"M-001"}',
    ]);
  });

  it('a repeated local sign by the same signer returns the existing result and writes nothing', async () => {
    const { root, source } = fixture();
    const authority = { mode: 'local', signer: { by: 'Person@example.test' } } as const;
    const expected = {
      kind: 'prototype',
      scope: { milestone: 'M-001' },
      version: 1,
      commit: source,
      fingerprint: 'r:d:s',
    } as const;
    const again = await prepareApproval({
      purpose: 'sign',
      scope: { milestone: 'M-001' },
      root,
      authority,
      expected,
    });
    expect(again.result).toMatchObject({ kind: 'granted', artifact: { commit: source } });
    expect('write' in again.result && again.result.write).toBe(false);
  });

  it('sign without the expected artifact is refused', async () => {
    const { root, base, bytes, sig } = unsigned();
    const request = {
      purpose: 'sign',
      scope: { milestone: 'M-001' },
      root,
      authority: local,
    } as const;
    const candidate = { base, bytes: bytes([sig('second@example.test')]) };
    expect(key((await prepareApproval({ ...request, candidate })).result)).toBe(S);
    const port: AuthorityPort = async () => ({ allowed: true, approval: null });
    const hosted = { ...request, authority: { mode: 'hosted', port } } as const;
    expect(key((await prepareApproval(hosted)).result)).toBe(S);
  });

  it('refuses every purpose and scope pair outside the matrix; a legacy change stays legacy', async () => {
    const { root } = fixture();
    change(root, 'C-002', 'Second');
    const sentence = async (extra: Partial<ApprovalRequest>) => key(await kind(root, extra));
    expect(await sentence({ purpose: 'merge', scope: { milestone: 'M-001' } })).toBe(
      'prototype.chooseMilestone',
    );
    expect(await sentence({ purpose: 'sign', scope: { change: 'C-001' } })).toBe(
      'prototype.milestoneNext',
    );
    expect(await sentence({ purpose: 'record', scope: { change: 'C-001' } })).toBe(
      'prototype.milestoneNext',
    );
    for (const purpose of ['sign', 'record', 'build', 'merge'] as const)
      expect(await kind(root, { purpose, scope: { change: 'C-002' } })).toEqual({
        kind: 'legacy',
        change: 'C-002',
      });
    expect((await kind(root, { purpose: 'merge' })).kind).toBe('granted');
  });

  it('an authorized signature append passes; an unrelated byte change fails the final comparison', async () => {
    const { root, base, bytes, sig, sign } = unsigned();
    const good = bytes([sig('second@example.test')]);
    const prepared = await sign(good);
    expect(prepared.result).toMatchObject({ kind: 'granted', write: { base, bytes: good } });
    expect(finishApproval(prepared, { bytes: good }).kind).toBe('granted');
    const other = good.replace('First journey', 'Other journey');
    expect(finishApproval(prepared, { bytes: other }).kind).toBe('refused');
    expect(finishApproval(prepared).kind).toBe('refused');
    expect(key((await sign(other)).result)).toBe(S);
    put(root, 'plan/changes/C-001-notes.md', brief('C-001', 'M-001', 'Edited.'));
    expect(finishApproval(prepared, { bytes: good }).kind).toBe('refused');
  });

  it('a write is exactly the canonical record: no extra field, other spelling or duplicate key', async () => {
    const { bytes, sig, sign } = unsigned();
    const good = bytes([sig('second@example.test')]);
    const parsed = JSON.parse(good);
    parsed.versions[0].approval.signatures[0].note = 'x';
    const cases = [
      `${JSON.stringify(parsed, null, 2)}\n`,
      JSON.stringify(JSON.parse(good)),
      good.replace('"milestone": "M-001",', '"milestone": "M-001",\n  "milestone": "M-001",'),
    ];
    for (const candidate of cases) expect(key((await sign(candidate)).result)).toBe(S);
    expect((await sign(good)).result.kind).toBe('granted');
  });

  it("the appended signature is the signer's own, at a past time, under today's rule", async () => {
    const { bytes, sig, sign } = unsigned();
    const cases: [string, string][] = [
      [bytes([sig('person@example.test')]), 'another person'],
      [bytes([sig('second@example.test', { role: 'owner' })]), 'a role nobody supplied'],
      [bytes([sig('second@example.test', { agent: 'auto' })]), 'an agent the person is not'],
      [
        bytes([sig('second@example.test')], { rule: { kind: 'one', of: ['second@example.test'] } }),
        'a rule today does not have',
      ],
      [bytes([sig('second@example.test', { at: '2999-01-01T00:00:00.000Z' })]), 'a future time'],
    ];
    for (const [candidate, why] of cases) expect(key((await sign(candidate)).result), why).toBe(S);
  });

  it('a person replaces an agent-only choice; an agent never does, and votes never pool', async () => {
    const choice = (commit: string): Approval => ({
      kind: 'prototype',
      signatures: [
        { by: 'person@example.test', at, commit, fingerprint: 'r:d:s', agent: 'auto-a' },
      ],
    });
    const { bytes, sig, sign } = unsigned(choice);
    const agentSig = sig('person@example.test', { agent: 'auto-a' });
    const agent = {
      mode: 'local',
      signer: { by: 'second@example.test', agent: 'auto-b' },
    } as const;
    expect(
      key((await sign(bytes([sig('second@example.test', { agent: 'auto-b' })]), agent)).result),
    ).toBe(S);
    expect(key((await sign(bytes([agentSig, sig('second@example.test')]))).result)).toBe(S);
    expect((await sign(bytes([sig('second@example.test')]))).result.kind).toBe('granted');
  });

  it('a local signature below the rule is partial, carrying only its write', async () => {
    const { root, repo, bytes, sig, sign } = unsigned();
    const of = ['person@example.test', 'second@example.test'];
    put(root, 'plan/approvals.md', `---\nprototype:\n  kind: two\n  of: [${of.join(', ')}]\n---\n`);
    commit(repo);
    const candidate = bytes([sig('second@example.test')], { rule: { kind: 'two', of } });
    const prepared = await sign(candidate);
    expect(prepared.result).toMatchObject({ kind: 'partial', write: { bytes: candidate } });
    expect(finishApproval(prepared, { bytes: candidate }).kind).toBe('partial');
  });

  it('the scope contract distinguishes history, grant and refusal', async () => {
    const { root } = fixture(['C-001', 'C-002']);
    const history = await prepareApproval({
      purpose: 'history',
      scope: { milestone: 'M-001' },
      root,
      authority: local,
    });
    expect(history.result.kind).toBe('history');
    expect('artifact' in history.result).toBe(false);
    for (const id of ['C-001', 'C-002'])
      expect((await ask(root, { scope: { change: id } })).result).toMatchObject({
        kind: 'granted',
        artifact: { scope: { milestone: 'M-001' } },
      });
    change(root, 'C-003');
    roadmap(root, ['C-001', 'C-002', 'C-003']);
    commit(root);
    expect((await kind(root, { scope: { change: 'C-003' } })).kind).toBe('refused');
    expect((await kind(root, { scope: { change: 'C-001' } })).kind).toBe('granted');
  });

  it('refusals name their own cause: a bad rules file, or a ref and checkout that disagree', async () => {
    const { root, repo } = fixture();
    put(root, 'plan/approvals.md', 'no rules here\n');
    commit(repo);
    expect(key(await kind(root))).toBe('approvals.config');
    const history = { purpose: 'history', scope: { milestone: 'M-001' } } as const;
    expect((await kind(root, history)).kind).toBe('history');
    const other = fixture();
    commit(other.repo);
    put(other.root, 'plan/changes/C-001-notes.md', brief('C-001', 'First'));
    expect(key(await kind(other.root, { ref: 'main' }))).toBe(S);
  });

  it('a refresh never switches scope: a removed header or a new adoption is a scope change', async () => {
    const { root } = fixture();
    const granted = await ask(root);
    put(root, 'plan/changes/C-001-notes.md', brief('C-001', 'First'));
    expect(key((await refreshApproval(granted)).result)).toBe(S);
    change(root, 'C-002', 'Second');
    const legacy = await ask(root, { scope: { change: 'C-002' } });
    expect(legacy.result.kind).toBe('legacy');
    change(root, 'C-002');
    expect(key((await refreshApproval(legacy)).result)).toBe(S);
  });

  it('a change that left its milestone keeps that approval as history only, for every use', async () => {
    const { root } = fixture();
    // The header is gone (the roadmap still lists it, then not), while M-001's record covers it.
    put(root, 'plan/changes/C-001-notes.md', brief('C-001', 'Notes'));
    const only = { kind: 'refused', sentence: { key: 'prototype.historyOnly' } };
    const purposes = ['build', 'merge', 'data', 'attribution', 'sign', 'record'] as const;
    for (const purpose of purposes)
      expect(await kind(root, { purpose }), purpose).toMatchObject(only);
    roadmap(root, []);
    expect(await kind(root, { purpose: 'merge' })).toMatchObject(only);
    expect(await kind(root, { purpose: 'history' })).toEqual({ kind: 'legacy', change: 'C-001' });
    // No-X case: a change no milestone record ever covered keeps its legacy path.
    change(root, 'C-002', 'Second');
    expect(await kind(root, { scope: { change: 'C-002' } })).toEqual({
      kind: 'legacy',
      change: 'C-002',
    });
    // A record that can't be read can't show it never covered the change: no legacy either.
    put(root, 'prototype/versions/milestones/M-002.json', '{');
    expect(key(await kind(root, { scope: { change: 'C-002' } }))).toBe(
      'prototype.milestoneInvalid',
    );
  });

  it('rules belong to each row: mixed purposes and modes share one prepare map and one finish', async () => {
    const one = '  kind: one\n  of: [person@example.test]\n';
    const { root, repo, source } = fixture();
    put(root, 'plan/approvals.md', `---\nprototype:\n${one}merge:\n${one}---\n`);
    commit(repo);
    const signed = {
      kind: 'prototype' as const,
      rule: { kind: 'one' as const, of: ['person@example.test'] },
      signatures: version(source).approval?.signatures ?? [],
    };
    save(root, [{ ...version(source), approval: signed }]);
    const port: AuthorityPort = async () => ({ allowed: true, approval: signed });
    const reads = approvalReads();
    const rows = [
      await ask(root, {}, reads),
      await ask(root, { purpose: 'merge' }, reads),
      await ask(root, { purpose: 'history' }, reads),
      await ask(root, { authority: { mode: 'hosted', port } }, reads),
    ];
    expect(rows.map((row) => row.result.kind)).toEqual([
      'granted',
      'granted',
      'history',
      'granted',
    ]);
    expect(rows.map((row) => finishApproval(row).kind)).toEqual([
      'granted',
      'granted',
      'history',
      'granted',
    ]);
    expect(finishApprovals(rows).map((result) => result.kind)).toEqual([
      'granted',
      'granted',
      'history',
      'granted',
    ]);
    expect(finishApprovals([rows[2], rows[0]] as PreparedApproval[]).map(key)).toEqual([
      'history',
      'granted',
    ]);
  });

  it('the final check rereads afresh; no cached read crosses roots or refs', async () => {
    const { root } = fixture();
    const reads = approvalReads();
    const prepared = await ask(root, {}, reads);
    put(root, 'plan/changes/C-001-notes.md', brief('C-001', 'M-001', 'Edited.'));
    const finishWith = finishApproval as (
      p: PreparedApproval,
      o: object,
      r: unknown,
    ) => ApprovalResult;
    expect(finishWith(prepared, {}, reads).kind).toBe('refused');
    // Two checkouts share one map: each still reads its own record.
    const approved = fixture();
    const pending = fixture();
    save(pending.root, [version(pending.source, ['C-001'], 1, false)]);
    const shared = approvalReads();
    expect((await ask(approved.root, {}, shared)).result.kind).toBe('granted');
    expect((await ask(pending.root, {}, shared)).result.kind).toBe('partial');
    // Main holds the approved record; the checkout's copy is unsigned: the ref reads main's.
    commit(approved.repo);
    save(approved.root, [version(approved.source, ['C-001'], 1, false)]);
    const pinned = approvalReads();
    expect((await ask(approved.root, {}, pinned)).result.kind).toBe('partial');
    expect((await ask(approved.root, { ref: 'main' }, pinned)).result.kind).toBe('granted');
  });

  it('a sealed host answer ages out, and a port that ignores its signal ends at the deadline', async () => {
    const { root, source } = fixture();
    const port: AuthorityPort = async () => ({
      allowed: true,
      approval: version(source).approval ?? null,
    });
    // The answer ages by the wall clock: a door's own fixed `now` never keeps it fresh.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.parse('2026-11-18T00:00:00.000Z'));
      const fixed = new Date();
      const prepared = await ask(root, { authority: { mode: 'hosted', port }, now: () => fixed });
      expect(finishApproval(prepared).kind).toBe('granted');
      vi.setSystemTime(Date.now() + 61_000);
      expect(key(finishApproval(prepared))).toBe(S);
    } finally {
      vi.useRealTimers();
    }
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const silent: AuthorityPort = () => new Promise(() => {});
      const pending = ask(root, { authority: { mode: 'hosted', port: silent } });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(key((await pending).result)).toBe('ui.authority.refused');
    } finally {
      vi.useRealTimers();
    }
  });

  it('Record needs its snapshot proof; the published tree must hold exactly the authorized bytes', async () => {
    const { root, repo } = fixture();
    put(root, 'prototype/home.tsx', 'export const home = 1;\n');
    const next = commit(repo);
    const base = readFileSync(join(root, 'prototype/versions/milestones/M-001.json'), 'utf8');
    const record = JSON.parse(base);
    const added = { ...version(next, ['C-001'], 2, false), report: 'r2' };
    const bytes = milestoneBytes({ ...record, versions: [...record.versions, added] });
    const request = {
      purpose: 'record',
      scope: { milestone: 'M-001' },
      root,
      authority: local,
      candidate: { base, bytes },
    } as const;
    expect(key((await prepareApproval(request)).result)).toBe('prototype.fullSnapshot');
    const proof = { commit: next, report: 'r2', data: 'd', design: 's' };
    const prepared = await prepareApproval({ ...request, proof });
    expect(prepared.result).toMatchObject({ kind: 'granted', write: { bytes } });
    git(
      root,
      'update-index',
      '--add',
      '--cacheinfo',
      `100644,${blob(root, bytes)},prototype/versions/milestones/M-001.json`,
    );
    const tree = git(root, 'write-tree');
    expect(finishApproval(prepared, { bytes, tree }).kind).toBe('granted');
    expect(key(finishApproval(prepared, { bytes, tree: `${next}^{tree}` }))).toBe(S);
  });

  it('Record appends the next number at a past time: a gap or a future time is refused', async () => {
    const { root, repo } = fixture();
    put(root, 'prototype/home.tsx', 'export const home = 1;\n');
    const next = commit(repo);
    const base = readFileSync(join(root, 'prototype/versions/milestones/M-001.json'), 'utf8');
    const record = JSON.parse(base);
    const proof = { commit: next, report: 'r', data: 'd', design: 's' };
    const recorded = (number: number, when = at) =>
      prepareApproval({
        purpose: 'record',
        scope: { milestone: 'M-001' },
        root,
        authority: local,
        proof,
        candidate: {
          base,
          bytes: milestoneBytes({
            ...record,
            versions: [
              ...record.versions,
              { ...version(next, ['C-001'], number, false), at: when },
            ],
          }),
        },
      });
    expect((await recorded(2)).result.kind).toBe('granted');
    expect(key((await recorded(3)).result)).toBe(S);
    expect(key((await recorded(2, '2999-01-01T00:00:00.000Z')).result)).toBe(S);
    expect(key((await recorded(2, '2026-01-01T00:00:00.000Z')).result)).toBe(S);
  });

  it("a merge needs the repository's merge rule too, where it has one", async () => {
    const { root, repo } = fixture();
    expect((await kind(root, { purpose: 'merge' })).kind).toBe('granted');
    put(
      root,
      'plan/approvals.md',
      '---\nmerge:\n  kind: two\n  of: [person@example.test, second@example.test]\n---\n',
    );
    commit(repo);
    expect(key(await kind(root, { purpose: 'merge' }))).toBe('prototype.mergeRuleUnmet');
    // No-X cases: the rule is merge's alone, and two signatures meet it.
    expect((await kind(root)).kind).toBe('granted');
    const record = JSON.parse(
      readFileSync(join(root, 'prototype/versions/milestones/M-001.json'), 'utf8'),
    );
    const first = record.versions[0];
    const second = { ...first.approval.signatures[0], by: 'second@example.test' };
    first.approval.signatures.push(second);
    save(root, [first]);
    expect((await kind(root, { purpose: 'merge' })).kind).toBe('granted');
  });

  it('a host leaves only the newest version partial; an older one it has not approved is refused', async () => {
    const { root, repo, source } = fixture();
    change(root, 'C-002');
    roadmap(root, ['C-001', 'C-002']);
    const later = commit(repo);
    // C-002 joins for v2, then leaves: v2 no longer applies, v1 still does.
    save(root, [
      version(source, ['C-001'], 1, false),
      version(later, ['C-001', 'C-002'], 2, false),
    ]);
    change(root, 'C-002', 'Later');
    roadmap(root, ['C-001']);
    const pending: AuthorityPort = async () => ({ allowed: true, approval: null });
    const hosted = { authority: { mode: 'hosted', port: pending } } as const;
    expect(key(await kind(root, hosted))).toBe('ui.authority.refused');
    // No-X case: with the newest version applying, the host's pending answer is partial.
    change(root, 'C-002');
    roadmap(root, ['C-001', 'C-002']);
    expect(await kind(root, hosted)).toMatchObject({ kind: 'partial', artifact: { version: 2 } });
  });

  it('200 covered changes share their reads; an edit before publication closes every row', async () => {
    const ids = Array.from(
      { length: 200 },
      (_, index) => `C-${String(index + 1).padStart(3, '0')}`,
    );
    const { root } = fixture(ids);
    const reads = approvalReads();
    const rows: PreparedApproval[] = [];
    for (const id of ids) rows.push(await ask(root, { scope: { change: id } }, reads));
    expect(rows.every((row) => row.result.kind === 'granted')).toBe(true);
    expect(reads.size).toBeLessThan(ids.length + 20);
    expect(finishApprovals(rows).every((result) => result.kind === 'granted')).toBe(true);
    put(root, 'plan/changes/C-007-notes.md', brief('C-007', 'M-001', 'Edited.'));
    expect(finishApprovals(rows).every((result) => key(result) === S)).toBe(true);
  });
});

describe('R2: what keeps a completed approval usable', () => {
  /** A prototype of `files`, approved at their commit, then `edit` applied live. */
  const after = async (
    files: Record<string, string>,
    edit: [string, string],
    committed = false,
  ) => {
    const { root, repo } = fixture();
    for (const [path, text] of Object.entries(files)) put(root, path, text);
    const source = commit(repo);
    save(root, [version(source)]);
    put(root, edit[0], edit[1]);
    if (committed) commit(repo);
    return key(await kind(root));
  };
  const helper = {
    'prototype/home.tsx': "import { helper } from '../src/helper';\nexport const home = helper;\n",
    'src/helper.ts': 'export const helper = 1;\n',
    'src/api.ts': 'export const api = 1;\n',
  };
  const P = 'prototype.fullSnapshot';
  const U = 'prototype.inputsUnavailable';

  it('a backend-only change keeps the older version eligible, committed or live', async () => {
    expect(await after(helper, ['src/api.ts', 'export const api = 2;\n'])).toBe('granted');
    expect(await after(helper, ['docs/notes.md', 'More.\n'], true)).toBe('granted');
  });

  it('a protected prototype input, an imported helper or an unknown path does not', async () => {
    expect(await after(helper, ['prototype/home.tsx', 'export const home = 2;\n'])).toBe(P);
    expect(await after(helper, ['src/helper.ts', 'export const helper = 2;\n'])).toBe(P);
    expect(await after(helper, ['misc/data.bin', 'x'])).toBe(P);
  });

  /** A lockfile entry: its key and resolution, as pnpm 9 writes them. */
  const lockfile = (entries: [key: string, resolution: string][]) =>
    [
      "lockfileVersion: '9.0'",
      'packages:',
      ...entries.map(([key, resolution]) => `  '${key}':\n    resolution: ${resolution}`),
      'snapshots:',
      ...entries.map(([key]) => `  '${key}': {}`),
      '',
    ].join('\n');
  /**
   * `name` installed in pnpm's store folder `folder` (or hoisted as a real folder when `folder` is
   * empty), imported by the prototype, with `lock` committed; then a backend edit.
   */
  const installed = async (name: string, folder: string, lock?: string) => {
    const { root, repo } = fixture();
    const real = folder
      ? `node_modules/.pnpm/${folder}/node_modules/${name}`
      : `node_modules/${name}`;
    put(root, '.gitignore', 'node_modules/\n');
    put(root, `${real}/index.js`, 'module.exports = 1;\n');
    put(root, `${real}/package.json`, `{"name":"${name}","main":"index.js"}\n`);
    if (lock !== undefined) put(root, 'pnpm-lock.yaml', lock);
    put(root, 'prototype/home.tsx', `import value from '${name}';\nexport const home = value;\n`);
    if (folder) {
      mkdirSync(join(root, 'node_modules', name, '..'), { recursive: true });
      symlinkSync(join(root, real), join(root, 'node_modules', name), 'junction');
    }
    save(root, [version(commit(repo))]);
    put(root, 'src/api.ts', 'export const api = 2;\n');
    return key(await kind(root));
  };
  const registry = '{integrity: sha512-AAAA}';

  it('a registry install in the approved lockfile is external, also on Windows paths', {
    timeout: 90_000,
  }, async () => {
    const lock = lockfile([['fixture-pkg@1.0.0', registry]]);
    expect(await installed('fixture-pkg', 'fixture-pkg@1.0.0', lock)).toBe('granted');
    const peers = lockfile([
      ['@s/ui@1.0.0(react@18.0.0)', registry],
      ['@s/ui@1.0.0', registry],
    ]);
    expect(await installed('@s/ui', '@s+ui@1.0.0_react@18.0.0', peers)).toBe('granted');
  });

  it('any other installed package reaches beyond the product: every edit counts', {
    timeout: 180_000,
  }, async () => {
    const dir = (path: string) => `{directory: ${path}, type: directory}`;
    const cases: [string, string, string, string | undefined][] = [
      [
        'file:',
        '@p+money@file+src+money',
        '@p/money',
        lockfile([['@p/money@file:src/money', dir('src/money')]]),
      ],
      [
        'injected workspace',
        '@p+lib@file+packages+lib',
        '@p/lib',
        lockfile([['@p/lib@file:packages/lib', dir('packages/lib')]]),
      ],
      [
        'copy from outside the product',
        '@p+money@file+..+packages+money',
        '@p/money',
        lockfile([['@p/money@file:../packages/money', dir('../packages/money')]]),
      ],
      [
        'git',
        'pkg@git+https+++example.test+pkg.git#abc',
        'pkg',
        lockfile([
          [
            'pkg@git+https://example.test/pkg.git#abc',
            '{commit: abc, repo: https://example.test/pkg.git, type: git}',
          ],
        ]),
      ],
      [
        'tarball',
        'pkg@1.0.0',
        'pkg',
        lockfile([
          ['pkg@1.0.0', '{integrity: sha512-AAAA, tarball: https://example.test/pkg.tgz}'],
        ]),
      ],
      [
        'a file: key with an integrity',
        '@p+money@file+product+src+money',
        '@p/money',
        lockfile([['@p/money@file:product/src/money', registry]]),
      ],
      ['no lockfile entry', 'pkg@1.0.0', 'pkg', lockfile([['other@1.0.0', registry]])],
      [
        'a folder name that is not the key',
        'pkg@1.0.0_x',
        'pkg',
        lockfile([['pkg@1.0.0', registry]]),
      ],
      ['a hoisted real folder', '', 'pkg', lockfile([['pkg@1.0.0', registry]])],
      ['no lockfile', 'pkg@1.0.0', 'pkg', undefined],
      ['an unreadable lockfile', 'pkg@1.0.0', 'pkg', 'packages: [\n'],
    ];
    for (const [name, folder, pkg, lock] of cases)
      expect.soft(await installed(pkg, folder, lock), name).toBe(P);
  });

  /**
   * `ms` installed from the registry with its `index.js` hard linked to `src/helper.ts`, the
   * prototype importing `imports`; then `changed` is edited in place.
   */
  const hardLinked = async (imports: string, changed: string) => {
    const { root, repo } = fixture();
    const real = 'node_modules/.pnpm/ms@2.1.3/node_modules/ms';
    put(root, '.gitignore', 'node_modules/\n');
    put(root, `${real}/index.js`, 'export const helper = 1;\n');
    put(root, `${real}/package.json`, '{"name":"ms","main":"index.js"}\n');
    put(root, 'pnpm-lock.yaml', lockfile([['ms@2.1.3', registry]]));
    put(root, 'prototype/home.tsx', `${imports}export const home = 1;\n`);
    put(root, 'src/api.ts', 'export const api = 1;\n');
    linkSync(join(root, real, 'index.js'), join(root, 'src/helper.ts'));
    symlinkSync(join(root, real), join(root, 'node_modules/ms'), 'junction');
    save(root, [version(commit(repo))]);
    put(root, changed, 'export const changed = 2;\n');
    return key(await kind(root));
  };

  it('an edit in place to a file with another hard link is a design edit', {
    timeout: 90_000,
  }, async () => {
    expect(await hardLinked("import ms from 'ms';\n", 'src/helper.ts')).toBe(P);
    expect(await hardLinked("import { helper } from '../src/helper';\n", 'src/helper.ts')).toBe(P);
    expect(await hardLinked("import ms from 'ms';\n", 'src/api.ts')).toBe('granted');
  });

  const edit = (path: string): [string, string] => [path, 'changed\n'];
  const home = (text: string, more: Record<string, string> = {}) => ({
    'prototype/home.tsx': text,
    ...more,
  });
  const each = async (cases: [Record<string, string>, [string, string], string][]) => {
    for (const [files, change, expected] of cases)
      expect(await after(files, change), JSON.stringify(Object.values(files))).toBe(expected);
  };

  it('every import form the scan cannot follow blocks', { timeout: 120_000 }, async () => {
    // A form or configuration the scan can't follow names its file (the table test checks which).
    const R = 'prototype.inputsResolver';
    await each([
      [home("export const all = import.meta.glob('../src/*.ts');\n"), edit('src/api.ts'), R],
      [home('export const here = import.meta.url;\n'), edit('src/api.ts'), R],
      [
        home(
          "import { createRequire } from 'node:module';\nexport const x = createRequire(import.meta.url)('../src/x.cjs');\n",
        ),
        edit('src/api.ts'),
        R,
      ],
      [home("const r = require;\nexport const x = r('../src/x.cjs');\n"), edit('src/api.ts'), R],
      [
        home("export const name = './x';\nexport const x = () => import(name);\n"),
        edit('src/api.ts'),
        R,
      ],
      [
        home("import '../src/lib';\n", {
          'src/lib/package.json': '{"main":"impl.js"}\n',
          'src/lib/index.ts': '\n',
          'src/lib/impl.js': '\n',
        }),
        edit('src/lib/impl.js'),
        // A package folder blocks by name: the file that names it.
        R,
      ],
      [
        home("import 'node:fs';\n", {
          'tsconfig.json': '{"compilerOptions":{"paths":{"x":["./src/x.ts"]}}}\n',
        }),
        edit('src/api.ts'),
        R,
      ],
      [
        home("import 'node:fs';\n", {
          'vite.config.ts': "export default { resolve: { alias: { x: './src/x.ts' } } };\n",
        }),
        edit('src/api.ts'),
        R,
      ],
      [
        home('export const big = 1;\n', {
          'prototype/big.ts': `export const big = '${'x'.repeat(2_200_000)}';\n`,
        }),
        edit('src/api.ts'),
        U,
      ],
    ]);
  });

  it('styles, pages and literal URLs are followed into backend files', {
    timeout: 90_000,
  }, async () => {
    await each([
      [
        home("export const data = new URL('../src/data.json', import.meta.url);\n", {
          'src/data.json': '{}\n',
        }),
        edit('src/data.json'),
        P,
      ],
      [
        home("import './home.css';\n", {
          'prototype/home.css': "@import '../src/theme.css';\n",
          'src/theme.css': 'a{}\n',
        }),
        edit('src/theme.css'),
        P,
      ],
      [
        home("import './home.css';\n", {
          'prototype/home.css': 'a { background: url(../src/bg.png); }\n',
          'src/bg.png': 'x',
        }),
        edit('src/bg.png'),
        P,
      ],
      [
        home('\n', {
          'prototype/index.html': '<script type="module" src="../src/main.ts"></script>\n',
          'src/main.ts': '\n',
        }),
        edit('src/main.ts'),
        P,
      ],
      [
        home("import './home.css';\n", {
          'prototype/home.css': 'a { background: url(../src/bg.png); }\n',
          'src/bg.png': 'x',
        }),
        edit('src/api.ts'),
        'granted',
      ],
      // No-X cases: the word inside a string is no import; a literal URL naming nothing reads nothing.
      [home("export const field = ['from', `x`, 'import'];\n"), edit('src/api.ts'), 'granted'],
      [
        home("export const out = new URL('../out/', import.meta.url);\n"),
        edit('src/api.ts'),
        'granted',
      ],
    ]);
  });

  it('a symlinked protected file blocks rather than hiding its target', async () => {
    const { root, repo } = fixture();
    git(repo, 'config', 'core.symlinks', 'false');
    put(root, 'src/home.tsx', 'export const home = 1;\n');
    commit(repo);
    put(root, 'prototype/scenes/home.tsx', '../../src/home.tsx');
    git(
      root,
      'update-index',
      '--add',
      '--cacheinfo',
      `120000,${blob(root, '../../src/home.tsx')},prototype/scenes/home.tsx`,
    );
    git(root, 'commit', '-qm', 'link');
    const source = git(root, 'rev-parse', 'HEAD');
    save(root, [version(source)]);
    put(root, 'src/home.tsx', 'export const home = 2;\n');
    expect(key(await kind(root))).toBe(U);
  });

  it('a linked workspace package or a relative import beyond the product makes every edit count', {
    timeout: 90_000,
  }, async () => {
    const outcome = async (spec: string, path: string) => {
      const { root, repo } = fixture(['C-001'], 'product');
      put(repo, '.gitignore', 'node_modules/\n');
      put(repo, 'packages/lib/index.ts', 'export const lib = 1;\n');
      put(root, 'prototype/home.tsx', `import { lib } from '${spec}';\nexport const home = lib;\n`);
      mkdirSync(join(root, 'node_modules/@fixture'), { recursive: true });
      symlinkSync(join(repo, 'packages/lib'), join(root, 'node_modules/@fixture/lib'), 'junction');
      const source = commit(repo);
      save(root, [version(source)]);
      put(repo, path, 'changed\n');
      return key(await kind(root));
    };
    for (const spec of ['@fixture/lib', '../../packages/lib/index.ts']) {
      expect(await outcome(spec, 'packages/lib/index.ts')).toBe(P);
      expect(await outcome(spec, 'packages/other/x.ts')).toBe(P);
      expect(await outcome(spec, 'product/src/api.ts')).toBe(P);
    }
  });

  it('a linked workspace package that re-exports a product file protects that file', {
    timeout: 90_000,
  }, async () => {
    const { root } = fixture();
    put(root, '.gitignore', 'node_modules/\n');
    put(root, 'apps/api/package.json', '{ "name": "@p/api" }\n');
    put(root, 'apps/api/format.ts', "export { money } from '../../src/money.ts';\n");
    put(root, 'src/money.ts', 'export const money = 1;\n');
    put(
      root,
      'admin/orders.tsx',
      "import { money } from '@p/api/format';\nexport const o = money;\n",
    );
    mkdirSync(join(root, 'node_modules/@p'), { recursive: true });
    symlinkSync(join(root, 'apps/api'), join(root, 'node_modules/@p/api'), 'junction');
    const source = commit(root);
    save(root, [version(source)]);
    put(root, 'src/money.ts', 'export const money = 2;\n');
    expect(key(await kind(root))).toBe(P);
  });

  it('a file beyond the product that imports back into it protects the product file', async () => {
    const { root, repo } = fixture(['C-001'], 'apps/shop');
    put(repo, 'lib/a.ts', "export { helper } from '../apps/shop/src/helper.ts';\n");
    put(root, 'src/helper.ts', 'export const helper = 1;\n');
    put(
      root,
      'prototype/home.tsx',
      "import { helper } from '../../../lib/a.ts';\nexport const h = helper;\n",
    );
    const source = commit(repo);
    save(root, [version(source)]);
    put(root, 'src/helper.ts', 'export const helper = 2;\n');
    expect(key(await kind(root))).toBe(P);
  });

  it('between two recorded versions an imported helper counts, even when later reverted', async () => {
    const { root, repo } = fixture();
    for (const [path, text] of Object.entries(helper)) put(root, path, text);
    const first = commit(repo);
    put(root, 'src/helper.ts', 'export const helper = 2;\n');
    const second = commit(repo);
    put(root, 'src/helper.ts', helper['src/helper.ts']);
    commit(repo);
    save(root, [version(first), version(second, ['C-001'], 2, false)]);
    expect(key(await kind(root))).toBe(P);
  });
});

it('census: only final-approval and its named helpers read or write raw milestone records', () => {
  const folder = fileURLToPath(new URL('./', import.meta.url));
  const names =
    'milestone-versions|load-versions|resolve-versions|milestone-history|milestone-source|milestone-inputs|milestone-policy|final-approval[\\w-]*';
  const raw = new RegExp(
    `(['"\`])\\.{1,2}/(?:[^'"\`\\n]*/)?(${names})(?:\\.[cm]?[jt]sx?)?\\1`,
    'g',
  );
  const write =
    /\b(?:writeFile|appendFile|rename|copyFile|cp|symlink|truncate)(?:Sync)?\s*\(|\b(?:hash-object|update-index|update-ref)\b/;
  const found: Record<string, Set<string>> = {};
  const paths: string[] = [];
  const writers: string[] = [];
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.[cm]?tsx?$/.test(entry.name) || entry.name.includes('.test.'))
      continue;
    const path = join(entry.parentPath, entry.name);
    const file = relative(folder, path).replaceAll('\\', '/');
    if (file.startsWith('test/')) continue;
    const text = readFileSync(path, 'utf8');
    for (const match of text.matchAll(raw)) {
      const name = match[2] as string;
      found[name] = new Set([...(found[name] ?? []), file]);
    }
    if (!text.includes('versions/milestones')) continue;
    paths.push(file);
    if (write.test(text)) writers.push(file);
  }
  const p = (name: string) => `commands/prototype/${name}.ts`;
  expect(
    Object.fromEntries(Object.entries(found).map(([name, set]) => [name, [...set].sort()])),
  ).toEqual({
    'final-approval-grant': [
      p('final-approval-read'),
      p('final-approval-write'),
      p('final-approval'),
    ],
    'final-approval-read': [p('final-approval')],
    'final-approval-write': [p('final-approval-read')],
    'milestone-history': [p('final-approval-grant'), p('milestone-membership')],
    'milestone-inputs': [p('milestone-source')],
    'milestone-policy': [
      p('final-approval-grant'),
      p('final-approval-read'),
      p('final-approval-write'),
      p('final-approval'),
    ],
    'milestone-source': [p('final-approval-grant'), p('final-approval-write')],
    'milestone-versions': [
      p('final-approval-read'),
      p('final-approval-write'),
      p('load-versions'),
      p('milestone-policy'),
    ],
    'resolve-versions': [p('load-versions')],
  });
  expect(paths.sort()).toEqual([
    p('final-approval-read'),
    p('final-approval-write'),
    p('milestone-versions'),
  ]);
  // No module both names the milestone records and writes files: a writer must be registered here.
  expect(writers).toEqual([]);
});
