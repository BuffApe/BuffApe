import { execFileSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { t } from './commands/prototype/messages.ts';
import type { SnapshotReport } from './commands/prototype/report.ts';
import { snapshotSource } from './commands/prototype/review-snapshot.ts';
import { readVersions, recordVersion, recordVersions } from './commands/prototype/versions.ts';
import * as safeGit from './commands/safe-git.ts';
import { prototypeSnapshotRoute } from './commands/ui/prototype-snapshot.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { Runner } from './commands/ui/runner.ts';
import { studioSave } from './commands/ui/save-route.ts';
import * as server from './commands/ui/server.ts';
import { snapshotFailure } from './commands/ui/snapshot-problems.ts';
import type { Stack } from './commands/ui/stack.ts';

const deadline = 120_000;
/** Record's refusal when the source is an ancestor but another file than a version's records changed. */
const stale = (files: string) => t('prototype.staleInputs', { files, more: 'no', count: '0' });
const roots: string[] = [];
const seeds = new Map<string, { repo: string; source: string }>();
function clear(repos: string[]) {
  for (const root of repos) {
    if (!root.startsWith(resolve('.ape-sr1-'))) throw new Error('Unexpected fixture');
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  }
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  clear(roots.splice(0));
});
afterAll(() => clear([...seeds.values()].map(({ repo }) => repo)));

function write(root: string, path: string, text: string) {
  mkdirSync(join(root, path, '..'), { recursive: true });
  writeFileSync(join(root, path), text);
}

const gitIn = (repo: string, ...args: string[]) =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: 'pipe', timeout: 20_000 }).trim();

/** Copy the initial commit locally so every mutation still has its own Git repository. */
function seed(prefix: string) {
  const cached = seeds.get(prefix);
  if (cached) return cached;
  const repo = realpathSync.native(mkdtempSync(resolve('.ape-sr1-')));
  roots.push(repo);
  const root = join(repo, prefix);
  gitIn(repo, 'init', '-qb', 'main', '--template=');
  for (const [key, value] of Object.entries({
    'user.name': 'Fixture',
    'user.email': 'fixture@example.test',
    'commit.gpgsign': 'false',
    'core.hooksPath': '.no-hooks',
    'core.autocrlf': 'false',
  }))
    gitIn(repo, 'config', key, value);
  write(root, 'source.ts', 'export const value = 1;');
  write(
    root,
    'plan/changes/C-001-first.md',
    '---\nid: C-001\ntitle: First\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen:\n  - pnpm verify\n---\nFirst.\n',
  );
  gitIn(repo, 'add', '.');
  gitIn(repo, 'commit', '-qm', 'fixture');
  const initial = { repo, source: gitIn(repo, 'rev-parse', 'HEAD') };
  seeds.set(prefix, initial);
  roots.pop();
  return initial;
}

/** Real Git reads and writes, with the snapshot child replaced by ordinary passing files. */
function fixture(prefix: string, dirty = false) {
  const initial = seed(prefix);
  const repo = realpathSync.native(mkdtempSync(resolve('.ape-sr1-')));
  roots.push(repo);
  cpSync(initial.repo, repo, { recursive: true });
  const root = join(repo, prefix);
  const git = (...args: string[]) => gitIn(repo, ...args);
  const put = (path: string, text: string) => write(root, path, text);
  const readGit = safeGit.hostGitBytes;
  // Exercise authority with real Git without making this fixture test its process deadline.
  vi.spyOn(safeGit, 'hostGitBytes').mockImplementation((cwd, args, options) =>
    readGit(cwd, args, options?.timeout === 2_000 ? { ...options, timeout: 15_000 } : options),
  );
  const commit = () => {
    git('add', '.');
    git('commit', '-qm', 'fixture');
  };
  const source = initial.source;
  const report: SnapshotReport = {
    commit: source.slice(0, 7),
    createdAt: '2026-11-14T00:00:00Z',
    dirty,
    themes: [],
    locales: [],
    scenes: [
      {
        key: 'home',
        title: 'Home',
        surface: 'app',
        frame: 'phone',
        screenshots: { light: 'home.png' },
      },
    ],
    problems: [],
  };
  const folder = `prototype/snapshots/${source.slice(0, 7)}`;
  vi.spyOn(server, 'runPrototypeSnapshot').mockImplementation(async () => {
    put(`${folder}/report.json`, JSON.stringify(report));
    put(`${folder}/data.json`, JSON.stringify({ records: [], relationships: [] }));
    return { state: 'passed', files: [folder], diagnostics: snapshotFailure(root) };
  });
  const route = prototypeSnapshotRoute({
    runner: new Runner(root),
    stack: { info: () => ({ answers: { app: true, admin: true, api: true } }) } as Stack,
  });
  const call = async (action: string, source?: unknown) => {
    const result = await route.handle({
      body: async () => ({ action, change: 'C-001', source }),
    } as UiRequest);
    return result.body as {
      status: string;
      recordable: boolean;
      source: { commit: string };
      proof?: { commit: string };
      output?: string;
    };
  };
  const start = async () => {
    const reply = await call('start', {
      change: 'C-001',
      checkout: realpathSync.native(root),
      commit: source,
    });
    expect(reply, 'Snapshot start').toMatchObject({ status: 'running' });
  };
  return { root, source, report, put, commit, call, start, route, folder, git };
}

describe.each(['', 'products/notes/'])('recordability in product prefix "%s"', (prefix) => {
  it('agrees with Record before and after the studio commits the reviewed snapshot files', {
    timeout: deadline,
  }, async () => {
    const f = fixture(prefix);
    await f.start();
    expect((await f.call('read')).recordable).toBe(false);
    expect(() => f.route.record('C-001')).toThrow('Unsaved review');
    const body = { step: 'prototype' as const, change: 'C-001' };
    const listed = await studioSave(f.root, body);
    const files = z.array(z.string()).parse('candidates' in listed ? listed.candidates : undefined);
    const review = await studioSave(f.root, { ...body, files });
    const fingerprint = z.string().parse('fingerprint' in review ? review.fingerprint : undefined);
    const saved = await studioSave(f.root, {
      ...body,
      files,
      fingerprint,
    });
    expect(saved.ok).toBe(true);
    expect((await f.call('read')).recordable).toBe(true);
    const proof = f.route.record('C-001');
    vi.stubEnv('APE_PROTOTYPE_REVIEW_PROOF', JSON.stringify(proof));
    expect((await recordVersion(f.root, 'C-001', 'Saved snapshot')).versions).toHaveLength(1);
  });

  type Fixture = ReturnType<typeof fixture>;
  it.each([
    [
      'lists no scene',
      (f: Fixture) => {
        f.report.scenes = [];
      },
    ],
    [
      'lists a scene with no shots',
      (f: Fixture) => {
        f.report.scenes = f.report.scenes.map((scene) => ({ ...scene, screenshots: {} }));
      },
    ],
    [
      'lists a scene twice',
      (f: Fixture) => {
        f.report.scenes = [...f.report.scenes, ...f.report.scenes];
      },
    ],
    [
      'is not filed under its commit',
      (f: Fixture) => {
        f.report.commit = f.source;
      },
    ],
  ])(
    'a run whose report %s ends passed, but is never recordable',
    { timeout: deadline },
    async (_name, unfinish) => {
      const f = fixture(prefix);
      unfinish(f);
      await f.start();
      expect(await f.call('read')).toMatchObject({ status: 'passed', recordable: false });
      f.commit();
      expect(await f.call('read')).toMatchObject({
        status: 'passed',
        recordable: false,
        output: t('prototype.unfinishedSnapshot'),
      });
      expect(() => f.route.record('C-001')).toThrow(t('prototype.unfinishedSnapshot'));
      await expect(recordVersion(f.root, 'C-001', 'Unfinished')).rejects.toThrow(
        t('prototype.unfinishedSnapshot'),
      );
      expect(readVersions(f.root, 'C-001').versions).toHaveLength(0);
    },
  );

  it('refuses a source file renamed into snapshots in both the studio and CLI', {
    timeout: deadline,
  }, async () => {
    const f = fixture(prefix);
    await f.start();
    f.commit();
    expect((await f.call('read')).recordable).toBe(true);
    f.git('-C', f.root, 'mv', 'source.ts', `${f.folder}/source.ts`);
    f.commit();
    expect(() => snapshotSource(f.root, f.report)).toThrow(stale(`${prefix}source.ts`));
    expect(await f.call('read')).toMatchObject({
      recordable: false,
      output: stale(`${prefix}source.ts`),
    });
    expect(() => f.route.record('C-001')).toThrow(stale(`${prefix}source.ts`));
    await expect(recordVersion(f.root, 'C-001', 'Renamed source')).rejects.toThrow(
      stale(`${prefix}source.ts`),
    );
  });

  it('accepts an identical source tree after an edit was committed and restored', {
    timeout: deadline,
  }, async () => {
    const f = fixture(prefix);
    await f.start();
    f.commit();
    f.put('source.ts', 'export const value = 2;');
    f.commit();
    expect((await f.call('read')).recordable).toBe(false);
    f.put('source.ts', 'export const value = 1;');
    f.commit();
    expect(snapshotSource(f.root, f.report)).toBe(f.source);
    expect((await f.call('read')).recordable).toBe(true);
    expect(f.route.record('C-001').commit).toBe(f.source);
    expect((await recordVersion(f.root, 'C-001', 'Restored source')).versions).toHaveLength(1);
  });

  it.each(['report.json', 'data.json'])(
    'revalidates deleted and changed %s before and after saving, with HEAD unmoved',
    { timeout: deadline },
    async (name) => {
      vi.stubEnv('LC_ALL', name === 'report.json' ? 'en' : 'es');
      const f = fixture(prefix);
      await f.start();
      const path = `${f.folder}/${name}`;
      const bytes = readFileSync(join(f.root, path), 'utf8');
      for (const saved of [false, true]) {
        if (saved) f.commit();
        const head = f.git('rev-parse', 'HEAD');
        for (const change of ['delete', 'edit']) {
          expect((await f.call('read')).recordable).toBe(saved);
          if (saved) expect(f.route.record('C-001').commit).toBe(f.source);
          else expect(() => f.route.record('C-001')).toThrow();
          if (change === 'delete') rmSync(join(f.root, path));
          else f.put(path, `${bytes}\n`);
          expect(await f.call('read')).toMatchObject({
            recordable: false,
            output: t('prototype.staleSnapshot'),
            source: { commit: head },
          });
          expect(() => f.route.record('C-001')).toThrow();
          f.put(path, bytes);
        }
        expect((await f.call('read')).recordable).toBe(saved);
      }
    },
  );

  it.each(['en', 'es'])(
    'shares the CLI source rule through saved and stale states (%s)',
    { timeout: deadline },
    async (locale) => {
      vi.stubEnv('LC_ALL', locale);
      const f = fixture(prefix);
      expect((await f.call('read')).recordable).toBe(false);
      await f.start();
      const passing = await f.call('read');
      expect(passing.status).toBe('passed');
      expect(passing.recordable).toBe(false);
      expect(() => f.route.record('C-001')).toThrow('Unsaved review');
      expect(snapshotSource(f.root, f.report)).toBe(f.source);
      f.commit();
      const saved = f.git('rev-parse', 'HEAD');
      expect(saved).not.toBe(f.source);
      const reply = await f.call('read');
      expect(reply).toMatchObject({
        status: 'passed',
        recordable: true,
        source: { commit: saved },
        proof: { commit: f.source },
      });
      expect(snapshotSource(f.root, f.report)).toBe(f.source);
      const proof = f.route.record('C-001');
      vi.stubEnv('APE_PROTOTYPE_REVIEW_PROOF', JSON.stringify(proof));
      const recorded = await recordVersion(f.root, 'C-001', 'Review');
      expect(recorded.versions).toHaveLength(1);
      expect(recorded.versions[0]?.commit).toBe(f.source);
      expect(readVersions(f.root, 'C-001')).toEqual(recorded);
      // Keep C about a source edit alone, after proving the version was really written.
      rmSync(join(f.root, 'prototype', 'versions', 'C-001.json'));
      f.put('source.ts', 'export const value = 2;');
      f.commit();
      expect(() => snapshotSource(f.root, f.report)).toThrow(stale(`${prefix}source.ts`));
      expect(await f.call('read')).toMatchObject({
        recordable: false,
        output: stale(`${prefix}source.ts`),
      });
      expect(() => f.route.record('C-001')).toThrow(stale(`${prefix}source.ts`));
      await expect(recordVersion(f.root, 'C-001', 'Stale')).rejects.toThrow(
        stale(`${prefix}source.ts`),
      );
    },
  );

  it.each(['en', 'es'])(
    'refuses a snapshot taken over unsaved work, saved or not, with its own sentence (%s)',
    { timeout: deadline },
    async (locale) => {
      vi.stubEnv('LC_ALL', locale);
      const f = fixture(prefix, true);
      await f.start();
      f.commit();
      const reply = await f.call('read');
      expect(reply).toMatchObject({ status: 'passed', recordable: false });
      expect(reply.output).toBe(t('prototype.dirtySnapshot'));
      expect(() => f.route.record('C-001')).toThrow(t('prototype.dirtySnapshot'));
      await expect(recordVersion(f.root, 'C-001', 'Over edits')).rejects.toThrow(
        t('prototype.dirtySnapshot'),
      );
      expect(t('prototype.dirtySnapshot')).toMatch(
        locale === 'es' ? /sin guardar/ : /unsaved work/,
      );
    },
  );

  it.each(['prototype/snapshots-beside/file.ts', '../other/prototype/snapshots/file.ts'])(
    'refuses changes beside the permitted product snapshots: %s',
    { timeout: deadline },
    async (path) => {
      // The second path stays inside the test repository in both product layouts.
      const f = fixture(prefix || 'product/');
      await f.start();
      f.commit();
      expect((await f.call('read')).recordable).toBe(true);
      f.put(path, 'export const other = 1;');
      f.commit();
      expect(() => snapshotSource(f.root, f.report)).toThrow(
        stale(posix.join(prefix || 'product/', path)),
      );
      expect(await f.call('read')).toMatchObject({
        recordable: false,
        output: stale(posix.join(prefix || 'product/', path)),
      });
      await expect(recordVersion(f.root, 'C-001', 'Stale')).rejects.toThrow(
        stale(posix.join(prefix || 'product/', path)),
      );
    },
  );

  it('records a second change after the first was recorded, approved and committed', {
    timeout: deadline,
  }, async () => {
    const f = fixture(prefix);
    await f.start();
    f.commit();
    expect((await recordVersion(f.root, 'C-001', 'First')).versions).toHaveLength(1);
    // What an approved first change leaves behind, committed before the second one is recorded.
    f.put('design/approval.json', '{}');
    f.put('plan/approvals.md', '# Approvals\n');
    f.put(
      'plan/changes/C-002-second.md',
      '---\nid: C-002\ntitle: Second\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen:\n  - pnpm verify\n---\nSecond.\n',
    );
    f.commit();
    expect(snapshotSource(f.root, f.report)).toBe(f.source);
    expect((await f.call('read')).recordable).toBe(true);
    const second = await recordVersion(f.root, 'C-002', 'Second');
    expect(second.versions).toHaveLength(1);
    expect(second.versions[0]?.commit).toBe(f.source);
  });

  it('records a second change while the first record waits uncommitted', {
    timeout: deadline,
  }, async () => {
    const f = fixture(prefix);
    await f.start();
    f.put(
      'plan/changes/C-002-second.md',
      '---\nid: C-002\ntitle: Second\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen:\n  - pnpm verify\n---\nSecond.\n',
    );
    f.commit();
    await recordVersions(f.root, ['C-001'], 'First', { standing: true });
    const [second] = await recordVersions(f.root, ['C-002'], 'Second', { standing: true });
    expect(second?.versions[0]?.commit).toBe(f.source);
  });

  it.each(['source.ts', 'data/seed.json', 'pnpm-lock.yaml'])(
    'refuses Record after %s changed beside the version records, naming only it',
    { timeout: deadline },
    async (name) => {
      const f = fixture(prefix);
      await f.start();
      f.commit();
      await recordVersion(f.root, 'C-001', 'First');
      f.put(name, 'changed after the snapshot');
      f.put('design/approval.json', '{}');
      f.commit();
      const refusal = stale(`${prefix}${name}`);
      expect(refusal).not.toContain('approval.json');
      expect(() => snapshotSource(f.root, f.report)).toThrow(refusal);
      expect(await f.call('read')).toMatchObject({ recordable: false, output: refusal });
      await expect(recordVersion(f.root, 'C-001', 'Again')).rejects.toThrow(refusal);
    },
  );

  it.each([' ', '　', ' '])(
    'takes a record path led by %j for no record, and names it with its whitespace',
    { timeout: deadline },
    async (lead) => {
      const f = fixture(prefix);
      await f.start();
      f.commit();
      const name = `${lead}prototype/versions/C-009.json`;
      f.put(name, '{}');
      f.commit();
      const refusal = stale(`${prefix}${name}`);
      expect(() => snapshotSource(f.root, f.report)).toThrow(refusal);
      expect(await f.call('read')).toMatchObject({ recordable: false, output: refusal });
    },
  );

  it('names three files and counts the rest', { timeout: deadline }, async () => {
    const f = fixture(prefix);
    await f.start();
    f.commit();
    for (const name of ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts']) f.put(name, 'x');
    f.commit();
    const refusal = t('prototype.staleInputs', {
      files: ['a', 'b', 'c'].map((name) => `${prefix}${name}.ts`).join(', '),
      more: 'yes',
      count: '2',
    });
    expect(refusal).toMatch(/\(and 2 more\)/);
    expect(() => snapshotSource(f.root, f.report)).toThrow(refusal);
  });

  it('still refuses a source that is not an ancestor of HEAD with the older sentence', {
    timeout: deadline,
  }, async () => {
    const f = fixture(prefix);
    await f.start();
    f.commit();
    f.git('checkout', '-q', '-b', 'side', f.source);
    f.put('other.ts', 'export const other = 1;');
    f.commit();
    const side = f.git('rev-parse', 'HEAD');
    f.git('checkout', '-q', 'main');
    expect(() => snapshotSource(f.root, { ...f.report, commit: side })).toThrow(
      t('prototype.staleSnapshot'),
    );
    expect(() => snapshotSource(f.root, { ...f.report, commit: 'f'.repeat(40) })).toThrow(
      t('prototype.staleSnapshot'),
    );
  });
});
