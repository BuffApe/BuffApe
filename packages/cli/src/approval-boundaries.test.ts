import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { changeResult, type ManifestView } from './commands/change.ts';
import { mergeOne } from './commands/change-merge.ts';
import { mergeApprovalAt, mergeApprovalHolds } from './commands/prototype/merge-approval.ts';
import { listVersions, readVersions } from './commands/prototype/versions.ts';
import { authorityStudio } from './commands/ui/approval-artifact.ts';
import { brandApprovalRoute } from './commands/ui/approve.ts';
import { readAutoChoices, recordAutoChoice } from './commands/ui/autopilot-records.ts';
import { requireCodingApproval } from './commands/ui/chat/coding-approval.ts';
import { prototypeApprovalOnMain } from './commands/ui/chat/worktree.ts';
import { prototypeApproval } from './commands/ui/loop-approve.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import {
  boundaryFixture,
  coding,
  grant,
  person,
  recordBytes,
  viewer,
} from './test/approval-boundary-fixture.ts';
import { at, cleanup, commit, git, put } from './test/milestone-fixture.ts';

import { header, headers, message } from './test/milestone-refusal-fixture.ts';

const manifest: ManifestView = {
  modules: [],
  screens: { app: [], admin: [] },
  services: { processes: [] },
};
const request = (approval = grant) =>
  ({
    hosted: true,
    identity: { viewer },
    approval,
    body: async () => ({ kind: 'prototype', change: 'C-001', version: 1 }),
  }) as UiRequest;
const choice = {
  step: 'prototype',
  change: 'C-001',
  version: 1,
  by: viewer.email,
  at,
  commit: 'a'.repeat(40),
  agent: 'claude',
} as const;
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe.each(headers)('approval callers: %s', (_label, field, refused, problem) => {
  it('reads refusal through change view, local/hosted Studio rows and hosted approve', async () => {
    const f = boundaryFixture();
    header(f.root, field);
    const before = recordBytes(f.root);
    const view = () => changeResult('C-001', {}, async () => manifest, f.root);
    const studio = () => authorityStudio(f.root, {}, { viewer, approval: grant });
    if (!refused) {
      expect(readVersions(f.root, 'C-001').approved).toBeDefined();
      expect(listVersions(f.root)[0]?.approved).toBeDefined();
      expect((await studio()).versions?.[0]?.approved).toBeDefined();
      if (problem)
        expect((await view()).problems).toContainEqual(expect.objectContaining({ field: problem }));
      else expect((await view()).ok).toBe(true);
    } else {
      expect(() => readVersions(f.root, 'C-001')).toThrow(message);
      expect(listVersions(f.root)).toEqual([
        { change: 'C-001', versions: [], approvalRefusal: message },
      ]);
      expect((await studio()).versions).toEqual([
        { change: 'C-001', versions: [], approvalRefusal: message },
      ]);
      expect(await view()).toEqual({ ok: false, message });
    }
    const result = await brandApprovalRoute(f.root).handle(request());
    expect(result.status).toBe(!refused ? 201 : 409);
    if (refused) expect(result.body).toEqual({ error: message });
    expect(recordBytes(f.root)).toEqual(before);
  });
  it.each(['local', 'hosted'])('refuses coding before spawn in either scope (%s)', async (mode) => {
    const f = boundaryFixture();
    const who = mode === 'hosted' ? person(grant) : undefined;
    await expect(requireCodingApproval(f.root, coding, who)).resolves.toBeUndefined();
    for (const root of [f.root, join(f.root, '.ape/worktrees/C-001')]) {
      header(root, field);
      const run = requireCodingApproval(f.root, coding, who);
      if (!refused) await expect(run).resolves.toBeUndefined();
      else await expect(run).rejects.toThrow(message);
      header(root, undefined);
    }
  });
  it('refuses loop approval, main approval comparison and Autopilot choice recording', async () => {
    const f = boundaryFixture();
    header(f.root, field);
    const before = recordBytes(f.root);
    const answer = await prototypeApproval(f.root, { change: 'C-001', version: 1 }, viewer.email);
    if (!refused) {
      expect(answer.body).toMatchObject({ error: expect.stringContaining('already approved') });
      expect(await prototypeApprovalOnMain(f.root, 'C-001')).toBe(true);
      recordAutoChoice(f.root, choice);
      expect(readAutoChoices(f.root)).toEqual([choice]);
    } else {
      expect(answer).toEqual({ status: 409, body: { error: message } });
      await expect(prototypeApprovalOnMain(f.root, 'C-001')).rejects.toThrow(message);
      expect(() => recordAutoChoice(f.root, choice)).toThrow(message);
      expect(readAutoChoices(f.root)).toEqual([]);
    }
    expect(recordBytes(f.root)).toEqual(before);
  });
  it('refuses local merge with or without a rule and hosted merge, before promotion', async () => {
    const f = boundaryFixture();
    // The merge reads its protected list from main's committed config, as every product has.
    put(f.root, 'buffcore.config.ts', 'export default {};\n');
    commit(f.root);
    const checkout = join(f.root, '.ape/worktrees/C-001');
    git(f.root, 'worktree', 'add', '-qb', 'change/C-001-notes', checkout);
    header(checkout, field);
    put(checkout, 'built.txt', 'Built');
    commit(checkout);
    const view = changeResult(
      undefined,
      { check: true, json: true },
      async () => manifest,
      checkout,
    );
    if (refused) expect(await view).toEqual({ ok: false, message });
    else if (problem) expect((await view).problems?.[0]?.field).toBe(problem);
    else expect((await view).ok).toBe(true);
    const source = git(f.root, 'rev-parse', 'main');
    const authority = {
      check: vi.fn(async () => true),
      current: () => true,
      refresh: async () => true,
    };
    for (const rule of [undefined, { kind: 'one' as const, of: [viewer.email] }]) {
      const read = () => mergeApprovalHolds(rule, checkout, 'C-001', f.main);
      const hosted = () => mergeApprovalAt(rule, checkout, 'C-001', authority, f.main);
      if (!refused) {
        expect(await read()).toBe(true);
        expect(await hosted()).toBe(true);
      } else {
        await expect(read()).rejects.toThrow(message);
        expect(hosted).toThrow(message);
      }
    }
    const checks = vi.fn(async () => true);
    const result = await mergeOne(f.root, 'C-001', {
      git: async (cwd, args) => git(cwd, ...args),
      check: checks,
    });
    if (!refused) expect(result.ok).toBe(true);
    else {
      expect(result).toMatchObject({ ok: false, detail: message });
      expect(git(f.root, 'rev-parse', 'main')).toBe(source);
      expect(checks).not.toHaveBeenCalled();
      expect(authority.check).not.toHaveBeenCalled();
    }
  });
});

it('keeps malformed YAML behavior, and reads the refusal in Spanish', () => {
  const f = boundaryFixture();
  put(f.root, 'plan/changes/C-001-notes.md', '---\nmilestone: First\ntouches: [\n---\n');
  expect(readVersions(f.root, 'C-001')).toEqual(f.records[0]);
  header(f.root, 'milestone: M-001');
  vi.stubEnv('LC_ALL', 'es');
  expect(() => readVersions(f.root, 'C-001')).toThrow('las versiones de hitos llegan con AP1.2');
  expect(existsSync(join(f.root, 'prototype/versions/C-001.json'))).toBe(true);
});
