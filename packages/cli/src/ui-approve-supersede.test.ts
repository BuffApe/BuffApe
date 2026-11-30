import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ApprovalRule } from '@buffcore/contracts/approvals';
import type { Chat, Viewer } from '@buffcore/contracts/workbench';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mergeApprovalHolds } from './commands/prototype/merge-approval.ts';
import { approvedVersion, readVersions, recordVersion } from './commands/prototype/versions.ts';
import { hostedVersions, hostMergeAuthority } from './commands/ui/approval-artifact.ts';
import { authorityFor, type HostApproval } from './commands/ui/approval-authority.ts';
import { requireCodingApproval } from './commands/ui/chat/coding-approval.ts';
import { prototypeApproval } from './commands/ui/loop-approve.ts';

const viewer = {
  name: 'Person',
  email: 'person@example.test',
  role: 'owner',
  rights: 'all',
  own: true,
} satisfies Viewer;

const folders: string[] = [];
const git = (root: string, ...args: string[]) =>
  execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
const put = (root: string, path: string, content: string) => {
  mkdirSync(join(root, path, '..'), { recursive: true });
  writeFileSync(join(root, path), content);
};
const commit = (root: string) => {
  git(root, 'add', '.');
  git(root, '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture');
  return git(root, 'rev-parse', 'HEAD');
};

/** Record the next version after a snapshot that differs from the last, as the studio's Record does. */
async function nextVersion(root: string, n: number) {
  put(
    root,
    `prototype/snapshots/${git(root, 'rev-parse', 'HEAD')}/report.json`,
    JSON.stringify({
      commit: git(root, 'rev-parse', 'HEAD'),
      createdAt: `2026-11-03T12:0${n}:00.000Z`,
      dirty: false,
      scenes: [{ key: 'home', screenshots: { light: 'home.png' } }],
      problems: [],
    }),
  );
  put(
    root,
    `prototype/snapshots/${git(root, 'rev-parse', 'HEAD')}/data.json`,
    '{"records":[],"relationships":[]}',
  );
  commit(root);
  await recordVersion(root, 'C-012', `Draft ${n}`);
  commit(root);
}

async function fixture(versions: number, rule?: string) {
  const root = mkdtempSync(join(tmpdir(), 'buffcore-sp25-'));
  folders.push(root);
  git(root, 'init', '-b', 'main', '-q');
  git(root, 'config', 'user.email', 'person@example.test');
  git(root, 'config', 'user.name', 'Person');
  git(root, 'config', 'core.autocrlf', 'false');
  put(root, 'buffcore.config.ts', 'export default {};');
  put(
    root,
    'plan/changes/C-012-notes.md',
    '---\nid: C-012\ntitle: Notes\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nNotes.\n',
  );
  if (rule) put(root, 'plan/approvals.md', `---\nprototype: ${rule}\n---\n`);
  commit(root);
  for (let n = 1; n <= versions; n++) await nextVersion(root, n);
  return { root, file: join(root, 'prototype/versions/C-012.json') };
}
const request = (version: number) => ({ change: 'C-012', version });

afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of folders.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('the studio approves the newest saved version of a change with an approved earlier one', () => {
  it('replaces the approval for a person, keeps both versions recorded and the change reads the new one', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const { root } = await fixture(1);
    expect((await prototypeApproval(root, request(1))).status).toBe(201);
    await nextVersion(root, 2);
    await nextVersion(root, 3);
    expect(readVersions(root, 'C-012').approved?.version).toBe(1);
    const answer = await prototypeApproval(root, request(3));
    expect(answer.status).toBe(201);
    const record = readVersions(root, 'C-012');
    expect(record.versions.map((v) => v.version)).toEqual([1, 2, 3]);
    expect(record.approved?.version).toBe(3);
    expect(record.approved?.approval.signatures).toHaveLength(1);
    expect(record.pending).toBeUndefined();
    expect(record.superseded?.map((entry) => entry.version)).toEqual([1]);
    expect(record.superseded?.[0]?.approval.signatures[0]?.by).toBe('person@example.test');
    expect(approvedVersion(root, 'C-012').version).toBe(3);
    expect(
      JSON.parse(git(root, 'show', 'main:prototype/versions/C-012.json')).approved.version,
    ).toBe(3);
  }, 90_000);

  it('refuses an older version, the approved one again, and an agent, without writing', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const { root, file } = await fixture(1);
    expect((await prototypeApproval(root, request(1))).status).toBe(201);
    await nextVersion(root, 2);
    await nextVersion(root, 3);
    const before = readFileSync(file, 'utf8');
    const older = await prototypeApproval(root, request(2));
    expect(older.status).toBe(409);
    expect(older.body).toEqual({
      error: 'C-012 is approved at v1. Only the newest saved version, v3, can replace it.',
    });
    const again = await prototypeApproval(root, request(1), 'other@example.test');
    expect(again.status).toBe(409);
    expect(again.body).toEqual({ error: 'C-012 already approved at v1.' });
    const agent = await prototypeApproval(
      root,
      request(3),
      'person@example.test',
      undefined,
      'builder',
    );
    expect(agent.status).toBe(409);
    expect(agent.body).toEqual({
      error: 'C-012 is approved at v1. Only a person can replace that approval.',
    });
    expect(readFileSync(file, 'utf8')).toBe(before);
  }, 90_000);

  it('refuses a person the rule does not name, as it refuses a first approval', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const { root, file } = await fixture(1, '{kind: one, of: [person@example.test]}');
    expect((await prototypeApproval(root, request(1))).status).toBe(201);
    await nextVersion(root, 2);
    const before = readFileSync(file, 'utf8');
    const outsider = await prototypeApproval(root, request(2), 'outsider@example.test');
    expect(outsider.status).toBe(409);
    expect(readFileSync(file, 'utf8')).toBe(before);
    expect(readVersions(root, 'C-012').approved?.version).toBe(1);
  }, 90_000);

  it('a change with a single version approves as before, and a second approval is refused', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const { root } = await fixture(1);
    expect((await prototypeApproval(root, request(1))).status).toBe(201);
    const again = await prototypeApproval(root, request(1));
    expect(again.status).toBe(409);
  }, 90_000);
});

const people = ['a@example.test', 'b@example.test', 'c@example.test'];
const two: ApprovalRule = { kind: 'two', of: people };
const run = async (cwd: string, args: string[]) => git(cwd, ...args);
const merges = (root: string) =>
  mergeApprovalHolds(two, root, 'C-012', { git: run, ref: git(root, 'rev-parse', 'main') });
/** True when coding may start, else the refusal's words. */
const codes = (root: string) =>
  requireCodingApproval(root, { work: 'coding', change: 'C-012' } as Chat).then(
    () => true,
    (error: Error) => error.message,
  );
const onMain = (root: string) =>
  JSON.parse(git(root, 'show', 'main:prototype/versions/C-012.json'));
/** v1 approved by two people under a two-person rule, then (unless asked not to) v2 recorded. */
async function twoPeople(record = true) {
  vi.stubEnv('LC_ALL', 'en');
  const f = await fixture(1, `{kind: two, of: [${people.join(', ')}]}`);
  for (const by of people.slice(0, 2))
    expect((await prototypeApproval(f.root, request(1), by)).status).toBe(201);
  if (record) await nextVersion(f.root, 2);
  return f;
}
/** The refusal's words: counted once someone signed v2, as the Work page counts. */
const waits = (signed: number) =>
  signed
    ? `A newer version (v2) is recorded and waits for approval: ${signed} of 2 signed.`
    : 'A newer version (v2) is recorded and waits for approval.';

describe('under a two-person rule the earlier approval stays in force until the newest holds', () => {
  it('recording v2 pauses coding with its reason; one of two signatures keeps it paused and changes nothing else; the second grants coding and merge on v2', async () => {
    const { root } = await twoPeople(false);
    expect(await codes(root)).toBe(true);
    await nextVersion(root, 2);
    expect(await codes(root)).toBe(waits(0));
    expect(await merges(root)).toBe(true);
    const before = onMain(root);
    expect((await prototypeApproval(root, request(2), people[2])).status).toBe(201);
    const after = onMain(root);
    expect({ ...after, pending: undefined }).toEqual({ ...before, pending: undefined });
    expect(after.pending.version).toBe(2);
    expect(readVersions(root, 'C-012')).toMatchObject({
      approved: { version: 1 },
      pending: { version: 2 },
    });
    expect(approvedVersion(root, 'C-012').version).toBe(1);
    expect(await merges(root)).toBe(true);
    expect(await codes(root)).toBe(waits(1));
    expect((await prototypeApproval(root, request(2), people[0])).status).toBe(201);
    const record = JSON.parse(git(root, 'show', 'main:prototype/versions/C-012.json'));
    expect(record.approved.version).toBe(2);
    expect(record.pending).toBeUndefined();
    expect(record.superseded.map((entry: { version: number }) => entry.version)).toEqual([1]);
    expect(approvedVersion(root, 'C-012').version).toBe(2);
    expect(await merges(root)).toBe(true);
    expect(await codes(root)).toBe(true);
  }, 120_000);

  it('a newer recorded version lapses the partial round: v1 stays, and the next round starts afresh', async () => {
    const { root } = await twoPeople();
    expect((await prototypeApproval(root, request(2), people[2])).status).toBe(201);
    await nextVersion(root, 3);
    expect(readVersions(root, 'C-012').pending).toBeUndefined();
    expect(approvedVersion(root, 'C-012').version).toBe(1);
    expect(await merges(root)).toBe(true);
    const old = await prototypeApproval(root, request(2), people[0]);
    expect(old.body).toEqual({
      error: 'C-012 is approved at v1. Only the newest saved version, v3, can replace it.',
    });
    expect((await prototypeApproval(root, request(3), people[2])).status).toBe(201);
    const record = readVersions(root, 'C-012');
    expect(record.approved?.version).toBe(1);
    expect(record.pending?.approval.signatures.map((s) => s.by)).toEqual([people[2]]);
  }, 120_000);

  it('hosted: a partial newest grant displaces nothing; v1 stays in force for Studio, merge and coding', async () => {
    const { root } = await twoPeople();
    expect((await prototypeApproval(root, request(2), people[2])).status).toBe(201);
    // The host answers as the record stands: v1 holds, v2 has one of two signatures.
    const host: HostApproval = async ({ artifact }) => {
      const record = readVersions(root, 'C-012');
      const round = [record.approved, record.pending].find(
        (entry) => entry?.version === artifact.version?.version,
      );
      return { allowed: true, approval: round?.approval ?? null };
    };
    const person = { hosted: true, identity: { viewer }, approval: host } as const;
    const context = authorityFor(person);
    assert(context);
    const shown = await hostedVersions(root, readVersions(root, 'C-012'), context);
    expect(shown.approved?.version).toBe(1);
    // The Work page counts the newest version's signatures from the host's partial round.
    expect(shown.pending?.version).toBe(2);
    expect(shown.pending?.approval.signatures.map((s) => s.by)).toEqual([people[2]]);
    // Nothing signed for the newest version: no round to count.
    const unsigned: HostApproval = async (input) =>
      input.artifact.version?.version === 2 ? { allowed: true, approval: null } : host(input);
    const quiet = authorityFor({ ...person, approval: unsigned });
    assert(quiet);
    expect(
      (await hostedVersions(root, readVersions(root, 'C-012'), quiet)).pending,
    ).toBeUndefined();
    // Merge authority reads v1, whose snapshot is no longer the newest: no merge on v2's say.
    expect(await hostMergeAuthority(context).check(root, 'C-012')).toBe(false);
    const coding = { work: 'coding', change: 'C-012' } as Chat;
    await expect(requireCodingApproval(root, coding, person)).rejects.toThrow(waits(1));
  }, 120_000);

  it('an agent cannot sign the newest version beside a held approval under the rule', async () => {
    const { root, file } = await twoPeople();
    const before = readFileSync(file, 'utf8');
    const agent = await prototypeApproval(root, request(2), people[2], undefined, 'builder');
    expect(agent).toEqual({
      status: 409,
      body: { error: 'C-012 is approved at v1. Only a person can replace that approval.' },
    });
    expect(readFileSync(file, 'utf8')).toBe(before);
  }, 120_000);
});
