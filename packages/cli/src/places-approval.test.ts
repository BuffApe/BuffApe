import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type ApprovalRule, approvalHolds, approvalSchema } from '@buffcore/contracts/approvals';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApprovalRefusal } from './commands/approval-rules.ts';
import { readGrants } from './commands/extension/grants.ts';
import {
  approvePlaces,
  placesHeld,
  placesMissing,
  readPlaces,
  withPlacesApproval,
} from './commands/extension/places-approval.ts';
import { cleanup, commit, config, git, grant, product, put } from './test/places-fixture.ts';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});
const person = 'person@example.test';
const a = { extension: 'a', host: 'x.example' };
const policy = (root: string, rule: ApprovalRule) =>
  put(root, 'plan/approvals.md', `---\n${JSON.stringify({ places: rule })}\n---\n`);

describe('places approval record and grants', () => {
  it('merges a host signature into the committed partial entry instead of replacing its first signer', async () => {
    const root = product();
    policy(root, { kind: 'two', of: [person, 'other@example.test'] });
    commit(root);
    git(root, 'branch', 'main');
    await approvePlaces(root, person);
    commit(root);
    const previous = readPlaces(root).approvals[0];
    const merged = withPlacesApproval(root, {
      kind: 'places',
      rule: previous?.rule,
      signatures: [
        {
          by: 'other@example.test',
          at: new Date().toISOString(),
          commit: git(root, 'rev-parse', 'HEAD'),
          fingerprint: 'a@x.example',
        },
      ],
    });
    expect(merged.approvals[0]?.signatures.map((s) => s.by)).toEqual([
      person,
      'other@example.test',
    ]);
    expect(merged.approvals[0] && approvalHolds(merged.approvals[0], new Date())).toBe(true);
  });
  it.each(['two', 'majority'] as const)(
    'completes a %s rule across committed HEADs without counting a person twice',
    async (kind) => {
      const root = product();
      policy(root, {
        kind,
        of: [person, 'other@example.test', 'third@example.test'],
        ...(kind === 'majority' ? { by: '2099-01-01' } : {}),
      } as ApprovalRule);
      commit(root);
      git(root, 'branch', 'main');
      await approvePlaces(root, person);
      expect(placesMissing(root, await readGrants(root))).toEqual([a]);
      commit(root);
      await approvePlaces(root, person);
      expect(readPlaces(root).approvals[0]?.signatures).toHaveLength(1);
      expect(placesMissing(root, await readGrants(root))).toEqual([a]);
      await approvePlaces(root, 'other@example.test');
      const signed = readPlaces(root).approvals[0]?.signatures;
      expect(signed).toHaveLength(2);
      expect(signed?.[0]?.commit).not.toBe(signed?.[1]?.commit);
      expect(placesMissing(root, await readGrants(root))).toEqual([]);
    },
  );
  it('reads the current grants even when two reads share a clock tick', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(123);
    const root = product();
    expect((await readGrants(root)).a?.places).toEqual(['x.example']);
    config(root, { a: grant('y.example') });
    expect((await readGrants(root)).a?.places).toEqual(['y.example']);
  });
  it('round-trips the common schema, identity, fingerprint and current commit, idempotently', async () => {
    const root = product();
    const signed = await approvePlaces(root, person, undefined, [a]);
    expect(signed.approvals).toHaveLength(1);
    expect(approvalSchema.parse(signed.approvals[0])).toEqual(signed.approvals[0]);
    expect(readPlaces(root)).toEqual(signed);
    expect(signed.approvals[0]?.signatures).toEqual([
      {
        by: person,
        at: expect.any(String),
        commit: git(root, 'rev-parse', 'HEAD'),
        fingerprint: 'a@x.example',
      },
    ]);
    const before = readFileSync(join(root, 'plan/places.json'), 'utf8');
    await approvePlaces(root, person, undefined, [a]);
    expect(readFileSync(join(root, 'plan/places.json'), 'utf8')).toBe(before);
    expect(await placesHeld(root)).toMatchObject([{ ...a, by: person }]);
  });

  it.each([
    '{',
    '{}',
    '{"approvals":null}',
    JSON.stringify({
      approvals: [
        {
          kind: 'brand',
          signatures: [
            {
              by: person,
              at: '2026-11-13T12:00:00Z',
              commit: 'a'.repeat(40),
              fingerprint: 'a@x.example',
            },
          ],
        },
      ],
    }),
  ])('refuses malformed or wrong-kind records without changing their bytes: %s', async (text) => {
    const root = product();
    put(root, 'plan/places.json', text);
    expect(() => readPlaces(root)).toThrow(ApprovalRefusal);
    expect(() => placesMissing(root, { a: grant('x.example') })).toThrow(ApprovalRefusal);
    await expect(placesHeld(root)).rejects.toThrow(ApprovalRefusal);
    await expect(approvePlaces(root, person)).rejects.toThrow(ApprovalRefusal);
    expect(readFileSync(join(root, 'plan/places.json'), 'utf8')).toBe(text);
  });

  it('never counts a signature for another extension or host, or an agent signature', async () => {
    const root = product({ a: grant('x.example', 'y.example'), b: grant('x.example') });
    await approvePlaces(root, person, undefined, [a]);
    expect(placesMissing(root, await readGrants(root))).toEqual([
      { extension: 'a', host: 'y.example' },
      { extension: 'b', host: 'x.example' },
    ]);
    const record = readPlaces(root);
    const signature = record.approvals[0]?.signatures[0];
    if (!signature) throw new Error('fixture');
    signature.agent = 'codex';
    put(root, 'plan/places.json', JSON.stringify(record));
    expect(() => readPlaces(root)).toThrow(ApprovalRefusal);
  });

  it('has nothing to approve without places, and ignores removed extensions without deleting history', async () => {
    const empty = product({ a: grant() });
    expect(placesMissing(empty, await readGrants(empty))).toEqual([]);
    expect(await placesHeld(empty)).toEqual([]);
    await approvePlaces(empty, '');
    expect(existsSync(join(empty, 'plan/places.json'))).toBe(false);
    const root = product();
    expect(placesMissing(root, await readGrants(root))).toEqual([a]);
    await approvePlaces(root, person);
    config(root, {});
    expect(placesMissing(root, await readGrants(root))).toEqual([]);
    expect(await placesHeld(root)).toEqual([]);
    expect(readPlaces(root).approvals).toHaveLength(1);
  });

  it('keeps approval across versions and commits; only an added grant place is missing', async () => {
    const root = product();
    await approvePlaces(root, person);
    put(root, 'version.txt', '2.0.0');
    commit(root);
    config(root, { a: grant('x.example', 'y.example') });
    expect(placesMissing(root, await readGrants(root))).toEqual([
      { extension: 'a', host: 'y.example' },
    ]);
    await approvePlaces(root, person);
    expect(placesMissing(root, await readGrants(root))).toEqual([]);
    expect(readPlaces(root).approvals).toHaveLength(2);
  });

  it('refuses undeclared pairs and blank identity without creating a file', async () => {
    const root = product();
    await expect(
      approvePlaces(root, person, undefined, [{ extension: 'b', host: a.host }]),
    ).rejects.toThrow(/No grant/);
    await expect(approvePlaces(root, ' ')).rejects.toThrow(/user.email/);
    expect(existsSync(join(root, 'plan/places.json'))).toBe(false);
  });

  it('requires the rule quorum and membership, and never upgrades a partial signature to a holding approval', async () => {
    const root = product();
    policy(root, { kind: 'two', of: [person, 'other@example.test'] });
    await expect(approvePlaces(root, 'stranger@example.test')).rejects.toThrow(ApprovalRefusal);
    expect(existsSync(join(root, 'plan/places.json'))).toBe(false);
    const first = await approvePlaces(root, person);
    const approval = first.approvals[0];
    if (!approval) throw new Error('fixture');
    expect(approvalHolds(approval, new Date())).toBe(false);
    expect(placesMissing(root, await readGrants(root))).toEqual([a]);
    await approvePlaces(root, person);
    expect(readPlaces(root).approvals[0]?.signatures).toHaveLength(1);
    await approvePlaces(root, 'other@example.test');
    expect(placesMissing(root, await readGrants(root))).toEqual([]);
    expect(await placesHeld(root)).toHaveLength(2);
  });

  it('refuses expired rules, unmet rules, changed rules and unverified role membership', async () => {
    const root = product();
    policy(root, { kind: 'majority', of: [person], by: '2000-01-01' });
    await expect(approvePlaces(root, person)).rejects.toThrow(ApprovalRefusal);
    expect(existsSync(join(root, 'plan/places.json'))).toBe(false);
    policy(root, { kind: 'one', of: ['role:owner'] });
    await expect(approvePlaces(root, person)).rejects.toThrow(ApprovalRefusal);
    await approvePlaces(root, person, 'owner');
    expect(placesMissing(root, await readGrants(root))).toEqual([]);
    policy(root, { kind: 'two', of: [person, 'other@example.test'] });
    expect(placesMissing(root, await readGrants(root))).toEqual([a]);
  });

  it('reads rules from main instead of a branch’s loosened policy', async () => {
    const root = product();
    policy(root, { kind: 'one', of: ['other@example.test'] });
    commit(root);
    git(root, 'branch', 'main');
    policy(root, { kind: 'one', of: [person] });
    await expect(approvePlaces(root, person)).rejects.toThrow(ApprovalRefusal);
  });
});
