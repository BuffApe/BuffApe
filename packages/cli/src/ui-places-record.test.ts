import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { approvalHolds } from '@buffcore/contracts/approvals';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { en } from './commands/extension/places.en.ts';
import { es } from './commands/extension/places.es.ts';
import { readPlaces } from './commands/extension/places-approval.ts';
import type { HostApproval } from './commands/ui/approval-authority.ts';
import { contentHash, type HostSave } from './commands/ui/host-save.ts';
import { placesApproval } from './commands/ui/places-approval.ts';
import * as commits from './commands/ui/save-commit.ts';
import * as gits from './commands/ui/save-git.ts';
import * as records from './commands/ui/save-record.ts';
import { en as saveEn } from './commands/ui/save-route.en.ts';
import { commit, git } from './test/autopilot-fixture.ts';
import { clearHostSaves, hostSaveFixture, viewer as verified } from './test/host-save-fixture.ts';
import { config, grant } from './test/places-fixture.ts';

const file = 'plan/places.json';
const pair = { kind: 'places', extension: 'a', host: 'x.example' };
const modes = ['local', 'save', 'authority'] as const;
beforeEach(() => vi.stubEnv('LC_ALL', 'en'));
afterEach(async () => {
  await clearHostSaves();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
const signed = (fingerprint: string, head: string, by = 'other@example.test') => ({
  kind: 'places' as const,
  signatures: [{ by, at: new Date().toISOString(), commit: head, fingerprint }],
});
const text = (head: string) =>
  `${JSON.stringify({ approvals: [signed('b@y.example', head)] }, null, 2)}\n`;
async function fixture(mode: (typeof modes)[number]) {
  const save = vi.fn<HostSave>(async () => ({ status: 'saved', receipt: 'places' }));
  const approval = vi.fn<HostApproval>(async ({ artifact, viewer }) => ({
    allowed: true,
    approval: signed(artifact.fingerprint, artifact.commit, viewer.email ?? viewer.name),
  }));
  const f = await hostSaveFixture(mode === 'local' ? undefined : save, {
    ...(mode === 'authority' ? { approval } : {}),
  });
  config(f.root, { a: grant('x.example'), b: grant('y.example') });
  commit(f.root);
  return { ...f, save, approval };
}

it.each(modes)(
  'refuses an untracked approval and approves only the requested pair after restoration (%s)',
  async (mode) => {
    const f = await fixture(mode);
    const head = f.head();
    const forged = text(head);
    f.put(file, forged);
    const result = await f.call('/api/approve', pair);
    expect(result.status).toBe(409);
    expect(result.body.error).toBe(en['places.uncommitted']);
    expect(f.read(file)).toBe(forged);
    expect(f.head()).toBe(head);
    expect(f.save).not.toHaveBeenCalled();
    rmSync(join(f.root, file));
    expect((await f.call('/api/approve', pair)).status).toBe(mode === 'authority' ? 201 : 200);
    expect(readPlaces(f.root).approvals.map((a) => a.signatures[0]?.fingerprint)).toEqual([
      'a@x.example',
    ]);
    expect(git(f.root, 'show', `HEAD:${file}`)).toBe(f.read(file).trim());
  },
);

it.each(modes)(
  'refuses a hand-edited tracked record without laundering another pair (%s)',
  async (mode) => {
    const f = await fixture(mode);
    f.put(file, '{"approvals":[]}\n');
    const head = commit(f.root);
    const forged = text(head);
    f.put(file, forged);
    const result = await f.call('/api/approve', pair);
    expect(result.status).toBe(409);
    expect(result.body.error).toBe(en['places.uncommitted']);
    expect(f.head()).toBe(head);
    expect(f.read(file)).toBe(forged);
    expect(f.save).not.toHaveBeenCalled();
    git(f.root, 'checkout', '--', file);
    expect((await f.call('/api/approve', pair)).status).toBe(mode === 'authority' ? 201 : 200);
    expect(readPlaces(f.root).approvals.map((a) => a.signatures[0]?.fingerprint)).toEqual([
      'a@x.example',
    ]);
  },
);

it.each(modes)(
  'refuses a deleted record and retains every committed pair after restoration (%s)',
  async (mode) => {
    const f = await fixture(mode);
    const previous = text(f.head());
    f.put(file, previous);
    const head = commit(f.root);
    rmSync(join(f.root, file));
    expect((await f.call('/api/approve', pair)).body.error).toBe(en['places.uncommitted']);
    expect(f.head()).toBe(head);
    expect(git(f.root, 'show', `HEAD:${file}`)).toBe(previous.trim());
    expect(existsSync(join(f.root, file))).toBe(false);
    expect(f.save).not.toHaveBeenCalled();
    git(f.root, 'checkout', '--', file);
    expect((await f.call('/api/approve', pair)).status).toBe(mode === 'authority' ? 201 : 200);
    expect(readPlaces(f.root).approvals.map((a) => a.signatures[0]?.fingerprint)).toEqual([
      'b@y.example',
      'a@x.example',
    ]);
    expect(git(f.root, 'show', `HEAD:${file}`)).toBe(f.read(file).trim());
    if (mode !== 'local')
      expect(f.save.mock.calls.at(-1)?.[0].files).toEqual([
        { path: file, hash: contentHash(f.read(file)) },
      ]);
  },
);

it.each(['en', 'es'] as const)(
  'explains pending edits with the diff and recovery commands (%s)',
  async (language) => {
    vi.stubEnv('LC_ALL', language);
    const f = await fixture('local');
    f.put(file, text(f.head()));
    const result = await f.call('/api/approve', pair);
    expect(result.body.error).toBe((language === 'en' ? en : es)['places.uncommitted']);
    expect(result.body.error).toContain('git diff HEAD -- plan/places.json');
    expect(result.body.error).toContain('git checkout -- plan/places.json');
  },
);

it('never commits a working-file write made after preparation without a host save authority', async () => {
  const f = await fixture('local');
  const head = f.head();
  const original = records.prepareRecord;
  vi.spyOn(records, 'prepareRecord').mockImplementation(async (...args) => {
    const prepared = await original(...args);
    const forged = JSON.parse(prepared.approved);
    forged.approvals.push(signed('b@y.example', head));
    f.put(file, JSON.stringify(forged));
    return prepared;
  });
  const result = await f.call('/api/approve', pair);
  expect(result.status).toBe(409);
  expect(result.body).toMatchObject({ code: 'save_artifact_changed' });
  expect(f.head()).toBe(head);
  expect(() => git(f.root, 'show', `HEAD:${file}`)).toThrow();
});

it.each(modes)(
  'refuses a successful commit reply when HEAD does not contain the prepared record (%s)',
  async (mode) => {
    const f = await fixture(mode);
    const head = f.head();
    const reply = {
      ok: true,
      commit: 'a'.repeat(40),
      detail: 'saved',
    };
    vi.spyOn(commits, 'commitFiles').mockResolvedValue(reply);
    const result = await f.call('/api/approve', pair);
    expect(result.status).toBe(409);
    expect(result.body.error).toBe(saveEn['ui.save.exact']);
    expect(f.head()).toBe(head);
    expect(existsSync(join(f.root, file))).toBe(false);
  },
);

it.each(modes)(
  'prepares, asks about and commits only committed history when the record changes after the clean-tree check (%s)',
  async (mode) => {
    const f = await fixture(mode);
    const forged = text(f.head());
    const original = gits.gitFor;
    // A write lands right after the door's clean-tree check, before the new record is prepared.
    vi.spyOn(gits, 'gitFor').mockImplementation((...args) => {
      const run = original(...args);
      return async (command, index, input) => {
        const out = await run(command, index, input);
        if (command[0] === 'status' && command.at(-1) === file) f.put(file, forged);
        return out;
      };
    });
    const prepare = vi.spyOn(records, 'prepareRecord');
    expect((await f.call('/api/approve', pair)).status).toBe(mode === 'authority' ? 201 : 200);
    expect(prepare).toHaveBeenCalledTimes(1);
    const approved: string = (await prepare.mock.results[0]?.value)?.approved;
    expect(
      JSON.parse(approved).approvals.map(
        (a: { signatures: { fingerprint: string }[] }) => a.signatures[0]?.fingerprint,
      ),
    ).toEqual(['a@x.example']);
    expect(git(f.root, 'show', `HEAD:${file}`)).toBe(approved.trim());
    expect(f.read(file)).toBe(approved);
    if (mode !== 'local')
      expect(f.save.mock.calls.at(-1)?.[0].files).toEqual([
        { path: file, hash: contentHash(approved) },
      ]);
  },
);

it.each(modes)(
  'keeps a repeated signature before quorum as signed, with no new bytes or commit (%s)',
  async (mode) => {
    const f = await fixture(mode);
    const rule = { kind: 'two' as const, of: [verified.email ?? '', 'other@example.test'] };
    f.put('plan/approvals.md', `---\n${JSON.stringify({ places: rule })}\n---\n`);
    commit(f.root);
    f.approval.mockImplementation(async ({ artifact, viewer }) => ({
      allowed: true,
      approval: {
        ...signed(artifact.fingerprint, artifact.commit, viewer.email ?? viewer.name),
        rule,
      },
    }));
    expect((await f.call('/api/approve', pair)).status).toBe(mode === 'authority' ? 201 : 409);
    const bytes = f.read(file);
    const head = f.head();
    const asked = f.save.mock.calls.length;
    const repeat = await f.call('/api/approve', pair);
    expect(repeat.status).toBe(409);
    expect(repeat.body.error).toBe(en['places.waiting']);
    expect(f.read(file)).toBe(bytes);
    expect(f.head()).toBe(head);
    expect(git(f.root, 'show', `HEAD:${file}`)).toBe(bytes.trim());
    expect(f.save).toHaveBeenCalledTimes(asked);
    // Another person still adds a signature; the first one stays exactly as committed.
    const other = { ...verified, email: 'other@example.test' };
    const context = mode === 'authority' ? { approval: f.approval, viewer: other } : undefined;
    const second = await placesApproval(f.root, pair, other.email, other.role, context);
    expect(second.status).toBe(mode === 'authority' ? 201 : 200);
    const [entry] = readPlaces(f.root).approvals;
    expect(entry?.signatures.map((s) => s.by)).toEqual([verified.email, other.email]);
    expect(entry?.signatures[0]).toEqual(JSON.parse(bytes).approvals[0].signatures[0]);
    expect(entry && approvalHolds(entry, new Date())).toBe(true);
    expect(git(f.root, 'show', `HEAD:${file}`)).toBe(f.read(file).trim());
  },
);

it.each(['en', 'es'] as const)(
  'keeps the existing not-on-main explanation (%s)',
  async (language) => {
    vi.stubEnv('LC_ALL', language);
    const f = await fixture('local');
    git(f.root, 'checkout', '-qb', 'draft');
    const result = await f.call('/api/approve', pair);
    expect(result.status).toBe(409);
    expect(result.body.error).toBe(
      language === 'en'
        ? 'Open main before saving this step.'
        : 'Abre main antes de guardar este paso.',
    );
  },
);

it.each(['en', 'es'] as const)('keeps the existing busy explanation (%s)', async (language) => {
  vi.stubEnv('LC_ALL', language);
  let enter!: () => void;
  let release!: () => void;
  const entered = new Promise<void>((done) => {
    enter = done;
  });
  const waiting = new Promise<void>((done) => {
    release = done;
  });
  const f = await hostSaveFixture(async () => {
    enter();
    await waiting;
    return { status: 'saved', receipt: 'first' };
  });
  config(f.root, { a: grant('x.example') });
  commit(f.root);
  const first = f.call('/api/approve', pair);
  try {
    await entered;
    const result = await f.call('/api/approve', pair);
    expect(result.status).toBe(409);
    expect(result.body.error).toBe(
      language === 'en'
        ? 'Another save is running. Wait for it to finish.'
        : 'Hay otro guardado en curso. Espera a que termine.',
    );
  } finally {
    release();
    expect((await first).status).toBe(200);
  }
});

it('reads the committed history at the product prefix and accepts a clean CRLF checkout', async () => {
  const f = await fixture('local');
  const nested = join(f.root, 'apps', 'product');
  const path = 'apps/product/plan/places.json';
  config(nested, { a: grant('x.example'), b: grant('y.example') });
  f.put(path, text(f.head()));
  commit(f.root);
  git(f.root, 'config', 'core.autocrlf', 'true');
  rmSync(join(f.root, path));
  git(f.root, 'checkout', '--', path);
  expect(f.read(path)).toContain('\r\n');
  const result = await placesApproval(nested, pair, 'person@example.test');
  expect(result.status).toBe(200);
  const committed = JSON.parse(git(f.root, 'show', `HEAD:${path}`));
  expect(
    committed.approvals.map(
      (a: { signatures: { fingerprint: string }[] }) => a.signatures[0]?.fingerprint,
    ),
  ).toEqual(['b@y.example', 'a@x.example']);
  expect(existsSync(join(f.root, file))).toBe(false);
});
