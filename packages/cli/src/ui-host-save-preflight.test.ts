import { execFileSync } from 'node:child_process';
import { renameSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { readVersions } from './commands/prototype/versions.ts';
import { brandPreview } from './commands/ui/brand-approval.ts';
import { contentHash, type HostSave, publishSave } from './commands/ui/host-save.ts';
import { savePrototypeApproval, studioSave } from './commands/ui/save-route.ts';
import { commit, git } from './test/autopilot-fixture.ts';
import {
  clearHostSaves,
  hostSaveFixture,
  prototypeRecord,
  viewer,
} from './test/host-save-fixture.ts';

afterEach(clearHostSaves);
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

it.each([false, true])('does not ask for an unchanged level (CRLF: %s)', async (crlf) => {
  const save = vi.fn<HostSave>(async () => ({ status: 'saved', receipt: 'level' }));
  const f = await hostSaveFixture(save);
  // Canonicalize once; the second selection has no bytes or commit to save.
  await f.call('/api/level', { level: 'guide' });
  save.mockClear();
  if (crlf) {
    git(f.root, 'config', 'core.autocrlf', 'true');
    f.put('plan/agents.md', f.read('plan/agents.md').replaceAll('\n', '\r\n'));
    expect(f.read('plan/agents.md')).toContain('\r\n');
  }
  const head = f.head();
  const result = await f.call('/api/level', { level: 'guide' });
  expect(result.body).toMatchObject({ ok: true, files: [] });
  expect(result.body.status).toBeUndefined();
  expect(result.body.commit).toBeUndefined();
  expect(result.body.detail).toContain('nothing to save');
  expect(save).not.toHaveBeenCalled();
  expect(f.head()).toBe(head);
});

it('asks about a changed CRLF level with the bytes Git commits', async () => {
  const save = vi.fn<HostSave>(async () => ({ status: 'saved', receipt: 'level' }));
  const f = await hostSaveFixture(save);
  await f.call('/api/level', { level: 'guide' });
  save.mockClear();
  git(f.root, 'config', 'core.autocrlf', 'true');
  f.put('plan/agents.md', f.read('plan/agents.md').replaceAll('\n', '\r\n'));
  const result = await f.call('/api/level', { level: 'lead' });
  expect(result.body.ok).toBe(true);
  expect(f.read('plan/agents.md')).toContain('level: lead\r\n');
  const committed = execFileSync('git', ['cat-file', 'blob', 'HEAD:plan/agents.md'], {
    cwd: f.root,
  });
  expect(committed.toString()).toContain('level: lead\n');
  expect(committed.toString()).not.toContain('\r');
  expect(save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      step: 'level',
      files: [{ path: 'plan/agents.md', hash: contentHash(committed) }],
    }),
  );
});

const blob = (root: string, path: string) =>
  execFileSync('git', ['cat-file', 'blob', `HEAD:${path}`], { cwd: root });
/** A CRLF agents file; a level change writes Skip permission prompts out (`neverAsk`). */
const crlf = (level: string, neverAsk?: boolean) =>
  `---\r\ndefault: claude\r\nwork: {}\r\nlevel: ${level}\r\n${
    neverAsk === undefined ? '' : `neverAsk: ${neverAsk}\r\n`
  }---\r\n`;

it.each(['core.autocrlf', 'text=auto eol=lf'] as const)(
  'a level change keeps the CRLF that HEAD holds and Git keeps (%s)',
  async (normalize) => {
    const save = vi.fn<HostSave>(async () => ({ status: 'saved', receipt: 'level' }));
    const f = await hostSaveFixture(save);
    f.put('plan/agents.md', crlf('guide'));
    commit(f.root);
    if (normalize === 'core.autocrlf') git(f.root, 'config', 'core.autocrlf', 'true');
    else {
      f.put('.gitattributes', '* text=auto eol=lf\n');
      git(f.root, 'add', '.gitattributes');
      git(f.root, 'commit', '-qm', 'attributes');
    }
    expect(blob(f.root, 'plan/agents.md').toString()).toBe(crlf('guide'));
    const result = await f.call('/api/level', { level: 'lead' });
    expect(result.body.ok).toBe(true);
    const committed = blob(f.root, 'plan/agents.md');
    // On, as a file that never named it is.
    expect(committed.toString()).toBe(crlf('lead', true));
    expect(save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        step: 'level',
        files: [{ path: 'plan/agents.md', hash: contentHash(committed) }],
      }),
    );
  },
);

it('a level change in a product subfolder is asked with the bytes Git commits', async () => {
  const save = vi.fn<HostSave>(async () => ({ status: 'saved', receipt: 'level' }));
  const f = await hostSaveFixture(save);
  const sub = join(f.root, 'app');
  f.put('app/plan/agents.md', crlf('guide'));
  commit(f.root);
  git(f.root, 'config', 'core.autocrlf', 'true');
  const source = { save, hosted: true, identity: { viewer } };
  const result = await studioSave(sub, { step: 'level' }, viewer, undefined, {
    source,
    prepare: () => publishSave(sub, 'level', 'plan/agents.md', crlf('lead'), source),
  });
  expect(result.ok).toBe(true);
  const committed = blob(f.root, 'app/plan/agents.md');
  expect(committed.toString()).toBe(crlf('lead'));
  expect(save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      step: 'level',
      files: [{ path: 'plan/agents.md', hash: contentHash(committed) }],
    }),
  );
});

it('refuses a level and approval off main before asking the host or publishing', async () => {
  const save = vi.fn<HostSave>();
  const f = await hostSaveFixture(save);
  await prototypeRecord(f.root);
  git(f.root, 'checkout', '-qb', 'change/off-main');
  const before = f.read('plan/agents.md');
  const record = f.read('prototype/versions/C-001.json');
  const prepare = vi.fn(() =>
    publishSave(f.root, 'level', 'plan/agents.md', before, {
      identity: { viewer },
      hosted: true,
      save,
    }),
  );
  expect(
    (await studioSave(f.root, { step: 'level' }, viewer, undefined, { prepare })).detail,
  ).toContain('main');
  expect(prepare).not.toHaveBeenCalled();
  const result = await f.call('/api/approve', { kind: 'prototype', change: 'C-001', version: 1 });
  expect(result.status).toBe(409);
  expect(result.body.error).toContain('main');
  expect(f.read('plan/agents.md')).toBe(before);
  expect(f.read('prototype/versions/C-001.json')).toBe(record);
  expect(save).not.toHaveBeenCalled();
});

it('refuses busy level and approval saves before asking the host', async () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const save = vi.fn<HostSave>(async () => {
    entered.resolve();
    await release.promise;
    return { status: 'saved', receipt: 'first' };
  });
  const f = await hostSaveFixture(save);
  await prototypeRecord(f.root);
  f.put('plan/brief.md', 'draft\n');
  const first = f.reviewed({ step: 'brief' });
  await entered.promise;
  try {
    const before = f.read('plan/agents.md');
    const record = f.read('prototype/versions/C-001.json');
    expect((await f.call('/api/level', { level: 'guide' })).body.detail).toContain('Another save');
    const result = await f.call('/api/approve', { kind: 'prototype', change: 'C-001', version: 1 });
    expect(result.status).toBe(409);
    expect(f.read('plan/agents.md')).toBe(before);
    expect(f.read('prototype/versions/C-001.json')).toBe(record);
    expect(save).toHaveBeenCalledTimes(1);
  } finally {
    release.resolve();
    await first;
  }
});

it('does not ask for a prototype approval whose exact bytes are already committed', async () => {
  const save = vi.fn<HostSave>();
  const f = await hostSaveFixture(save);
  await prototypeRecord(f.root);
  commit(f.root);
  const head = f.head();
  const before = f.read('prototype/versions/C-001.json');
  await expect(
    savePrototypeApproval(
      f.root,
      'C-001',
      () => readVersions(f.root, 'C-001'),
      viewer.email ?? viewer.name,
      undefined,
      { save, hosted: true, identity: { viewer } },
    ),
  ).rejects.toThrow('staged files differ');
  expect(save).not.toHaveBeenCalled();
  expect(f.head()).toBe(head);
  expect(f.read('prototype/versions/C-001.json')).toBe(before);
});

it.each(['level', 'brand'] as const)(
  'turns an unsafe %s write into a sentence before asking the host',
  async (step) => {
    const save = vi.fn<HostSave>();
    const f = await hostSaveFixture(save);
    const brand = step === 'brand' ? await brandPreview(f.root) : undefined;
    const folder = step === 'level' ? 'plan' : 'design';
    const target = join(f.root, `${folder}-real`);
    renameSync(join(f.root, folder), target);
    symlinkSync(target, join(f.root, folder), 'junction');
    const result = await f.call(
      step === 'level' ? '/api/level' : '/api/approve',
      step === 'level'
        ? { level: 'guide' }
        : { kind: 'brand', direction: brand?.direction, fingerprint: brand?.fingerprint },
    );
    expect(result.status).toBe(409);
    expect(result.body.error ?? result.body.detail).toMatch(/link/i);
    expect(save).not.toHaveBeenCalled();
  },
);
