import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { approvalHolds } from '@buffcore/contracts/approvals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { designState } from './commands/design/state.ts';
import { dataResult } from './commands/prototype/data.ts';
import { recordVersion } from './commands/prototype/versions.ts';
import { brandApprovalRoute } from './commands/ui/approve.ts';
import { brandFingerprint } from './commands/ui/brand-approval.ts';
import { writeBrand } from './test/brand-fixture.ts';

let root: string;
const put = (path: string, text: string) => {
  mkdirSync(join(root, path, '..'), { recursive: true });
  writeFileSync(join(root, path), text);
};
const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();
const commit = () => {
  git('add', '.');
  git('-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture');
  return git('rev-parse', 'HEAD');
};
const call = async (name: string, role: string, body: unknown, hosted = true) => {
  const request = body as { kind: string; direction: 'soft' | 'neutral' };
  const prepared =
    request.kind === 'brand'
      ? { ...request, fingerprint: await brandFingerprint(root, request.direction) }
      : body;
  return brandApprovalRoute(root).handle({
    req: {} as IncomingMessage,
    params: {},
    body: async () => prepared,
    hosted,
    identity: { viewer: { name, role, rights: 'all' } },
  });
};
const prototype = { kind: 'prototype', change: 'C-012', version: 1 };
const brand = { kind: 'brand', direction: 'soft' };
const read = (path: string) => JSON.parse(readFileSync(join(root, path), 'utf8'));

beforeEach(async () => {
  vi.stubEnv('LC_ALL', 'en');
  root = mkdtempSync(join(tmpdir(), 'ape-br35d-routes-'));
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'local@example.test');
  git('config', 'user.name', 'Fixture');
  git('config', 'core.autocrlf', 'false');
  put(
    'plan/approvals.md',
    '---\nbrand: {kind: two, of: ["role:maintainer"]}\nprototype: {kind: two, of: ["role:maintainer"]}\n---\n',
  );
  put(
    'plan/changes/C-012-notes.md',
    '---\nid: C-012\ntitle: Notes\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nNotes.\n',
  );
  writeBrand(root, 'soft');
  const source = commit();
  put(
    `prototype/snapshots/${source}/report.json`,
    JSON.stringify({
      commit: source,
      dirty: false,
      design: (await designState(root))?.hash,
      scenes: [{ key: 'home', screenshots: { light: 'home.png' } }],
      problems: [],
    }),
  );
  put(`prototype/snapshots/${source}/data.json`, '{"records":[],"relationships":[]}');
  commit();
  await recordVersion(root, 'C-012', 'Draft');
  commit();
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe('hosted approval rules', { timeout: 30_000 }, () => {
  it.each([
    [prototype, 'prototype/versions/C-012.json'],
    [brand, 'design/approval.json'],
  ])('collects distinct trusted host signatures for %j', async (body, file) => {
    expect(await call('Ada', 'maintainer', body)).toMatchObject({ status: 201 });
    const first = read(file as string);
    const partial = first.approved?.approval ?? first;
    expect(approvalHolds(partial, new Date())).toBe(false);
    if ((body as { kind: string }).kind === 'prototype')
      await expect(dataResult(root, { change: 'C-012', check: true })).rejects.toThrow(
        /no approved/,
      );
    expect(await call('Ada', 'maintainer', body)).toMatchObject({
      status: 409,
      body: { error: expect.stringMatching(/already signed/) },
    });
    expect(await call('Bea', 'reviewer', body)).toMatchObject({
      status: 409,
      body: { error: expect.stringMatching(/not named/) },
    });
    expect(read(file as string)).toEqual(first);
    expect(await call('Bea', 'maintainer', body)).toMatchObject({ status: 201 });
    const last = read(file as string);
    const approval = last.approved?.approval ?? last;
    expect(approvalHolds(approval, new Date())).toBe(true);
    if ((body as { kind: string }).kind === 'prototype') {
      git('branch', 'change/C-012-notes');
      expect(await dataResult(root, { change: 'C-012', check: true })).toMatchObject({ ok: true });
    }
    expect(approval.signatures.map((s: { by: string; role: string }) => [s.by, s.role])).toEqual([
      ['Ada', 'maintainer'],
      ['Bea', 'maintainer'],
    ]);
    expect(await call('Cleo', 'maintainer', body)).toMatchObject({ status: 409 });
    expect(read(file as string)).toEqual(last);
  });

  it.each([prototype, brand])(
    'never gets a role from the request or local identity for %j',
    async (body) => {
      const forged = call('Outsider', 'reviewer', { ...body, role: 'maintainer' });
      if (body.kind === 'prototype') await expect(forged).rejects.toThrow();
      else
        await expect(forged).resolves.toMatchObject({
          status: 409,
          body: { error: expect.stringMatching(/not named/) },
        });
      expect(await call('Ada', 'maintainer', body, false)).toMatchObject({
        status: 409,
        body: { error: expect.stringMatching(/not named/) },
      });
    },
  );

  it('will not combine brand signatures for different directions and preserves the first', async () => {
    expect(await call('Ada', 'maintainer', brand)).toMatchObject({ status: 201 });
    const first = read('design/approval.json');
    expect(await call('Bea', 'maintainer', { ...brand, direction: 'neutral' })).toMatchObject({
      status: 409,
    });
    expect(read('design/approval.json')).toEqual(first);
  });

  it('keeps concurrent brand signatures without a lost update', async () => {
    const answers = await Promise.all([
      call('Ada', 'maintainer', brand),
      call('Bea', 'maintainer', brand),
    ]);
    expect(answers.map((a) => a.status)).toEqual([201, 201]);
    expect(read('design/approval.json').signatures).toHaveLength(2);
  });
  it('records each brand signature at its own HEAD while the fingerprint holds', async () => {
    const first = git('rev-parse', 'HEAD');
    expect(await call('Ada', 'maintainer', brand)).toMatchObject({ status: 201 });
    put('notes.txt', 'Reviewed the same brand');
    const next = commit();
    expect(await call('Bea', 'maintainer', brand)).toMatchObject({ status: 201 });
    const approval = read('design/approval.json');
    expect(approval.signatures.map((s: { commit: string }) => s.commit)).toEqual([first, next]);
    expect(approvalHolds(approval, new Date())).toBe(true);
  });
  it('uses the signed-in email for an email rule', async () => {
    put(
      'plan/approvals.md',
      '---\nbrand: {kind: two, of: [ada@example.test, bea@example.test]}\n---\n',
    );
    commit();
    const route = brandApprovalRoute(root);
    for (const email of ['ada@example.test', 'bea@example.test']) {
      expect(
        await route.handle({
          req: {} as IncomingMessage,
          params: {},
          body: async () => ({ ...brand, fingerprint: await brandFingerprint(root, 'soft') }),
          hosted: true,
          identity: { viewer: { name: 'Display name', email, role: 'maintainer', rights: 'all' } },
        }),
      ).toMatchObject({ status: 201 });
    }
    expect(read('design/approval.json').signatures.map((s: { by: string }) => s.by)).toEqual([
      'ada@example.test',
      'bea@example.test',
    ]);
  });
});
