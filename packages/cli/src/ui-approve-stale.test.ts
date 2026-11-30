// Approve answers "stale" only for what the version's snapshot really lacks, and names it. Real Git
// repositories, through the studio's real /api/approve route (BC friction 84).
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordVersion } from './commands/prototype/versions.ts';
import { Runner } from './commands/ui/runner.ts';
import { studioSave } from './commands/ui/save-route.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';
import { studioState } from './commands/ui/studio-state.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const folders: string[] = [];
const servers: Server[] = [];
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
  git(root, 'add', '-A', ':/');
  git(root, '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture');
  return git(root, 'rev-parse', 'HEAD');
};
const DATA = '{"records":[],"relationships":[]}';
/** A full snapshot of the commit checked out, as the snapshot command leaves it. */
const snapshotHead = (root: string, createdAt: string, fingerprint?: string) => {
  const head = git(root, 'rev-parse', 'HEAD');
  put(
    root,
    `prototype/snapshots/${head}/report.json`,
    JSON.stringify({
      commit: head,
      createdAt,
      dirty: false,
      scenes: [
        {
          key: 'home',
          screenshots: { light: 'home.png' },
          ...(fingerprint ? { fingerprint } : {}),
        },
      ],
      problems: [],
    }),
  );
  put(root, `prototype/snapshots/${head}/data.json`, DATA);
  return head;
};

/** `sub`: the product's folder inside the repository (its root is the repository's when empty). */
async function fixture(sub = '', fingerprint?: string) {
  const base = mkdtempSync(join(tmpdir(), 'buffcore-l28-'));
  folders.push(base);
  const root = sub ? join(base, sub) : base;
  git(base, 'init', '-b', 'main', '-q');
  git(base, 'config', 'user.email', 'person@example.test');
  git(base, 'config', 'user.name', 'Person');
  git(base, 'config', 'core.autocrlf', 'false');
  put(root, 'buffcore.config.ts', 'export default {};');
  put(root, 'prototype/scenes.ts', 'export default { scenes: [] };\n');
  put(
    root,
    'plan/changes/C-012-notes.md',
    '---\nid: C-012\ntitle: Notes\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nNotes.\n',
  );
  commit(root);
  snapshotHead(root, '2026-11-03T12:00:00.000Z', fingerprint);
  commit(root);
  await recordVersion(root, 'C-012', 'First draft');
  commit(root);
  const options = {
    product: 'Fixture',
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    runner: new Runner(root),
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  };
  const server = createUiServer({
    ...options,
    token: 'person',
    script: async () => '',
    routes: studioRoutes(
      root,
      studioState(root, options, async () => []),
    ),
  });
  servers.push(server);
  const port = await listenLocal(server, 0);
  const approve = async () => {
    const response = await fetch(`http://127.0.0.1:${port}/api/approve`, {
      method: 'POST',
      headers: { 'x-ape-token': 'person' },
      body: JSON.stringify({ kind: 'prototype', change: 'C-012', version: 1 }),
    });
    return {
      status: response.status,
      error: ((await response.json()) as { error?: string }).error ?? '',
    };
  };
  const file = join(root, 'prototype/versions/C-012.json');
  /** Edit the recorded version's hash fields (the record is a working file, committed or not). */
  const tamper = (field: 'report' | 'data' | 'design' | 'commit', value: string) => {
    const record = JSON.parse(readFileSync(file, 'utf8'));
    record.versions[0][field] = value;
    writeFileSync(file, JSON.stringify(record, null, 2));
  };
  return { base, root, approve, file, tamper };
}

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
  for (const root of folders.splice(0)) rmSync(root, { recursive: true, force: true });
});

const approved = (root: string) =>
  JSON.parse(git(root, 'show', 'HEAD:./prototype/versions/C-012.json')).approved?.version;

describe('Approve after commits that only write record, approval or plan files', () => {
  it('approves a version when a later full snapshot, another record, the plan, the approval files and an unrelated file were committed', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture();
    put(
      f.root,
      'plan/changes/C-012-notes.md',
      `${readFileSync(join(f.root, 'plan/changes/C-012-notes.md'), 'utf8')}More.\n`,
    );
    put(f.root, 'prototype/versions/C-099.json', '{"change":"C-099","versions":[]}\n');
    put(f.root, 'design/approval.json', '{}\n');
    commit(f.root);
    snapshotHead(f.root, '2026-11-03T13:00:00.000Z');
    commit(f.root);
    expect(await f.approve()).toEqual({ status: 201, error: '' });
    expect(approved(f.root)).toBe(1);
  });

  it("approves after Record's own Save these files commits a second snapshot of the same sources", async () => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture();
    snapshotHead(f.root, '2026-11-03T13:00:00.000Z');
    put(
      f.root,
      'plan/changes/C-012-notes.md',
      `${readFileSync(join(f.root, 'plan/changes/C-012-notes.md'), 'utf8')}More.\n`,
    );
    const before = git(f.root, 'rev-parse', 'HEAD');
    const preview = await studioSave(f.root, { step: 'prototype' });
    expect(preview).toMatchObject({ preview: expect.any(Array), fingerprint: expect.any(String) });
    const saved = await studioSave(f.root, {
      step: 'prototype',
      fingerprint: (preview as unknown as { fingerprint: string }).fingerprint,
    });
    expect(saved.ok).toBe(true);
    expect(git(f.root, 'rev-parse', 'HEAD')).not.toBe(before);
    expect(git(f.root, 'status', '--porcelain', '--', 'prototype/snapshots/')).toBe('');
    expect(await f.approve()).toEqual({ status: 201, error: '' });
    expect(approved(f.root)).toBe(1);
  });
});

describe('Approve still refuses what the snapshot was taken from, and names it', () => {
  it.each([
    ['a scene file', 'prototype/scenes.ts', 'export default { scenes: [{}] };\n'],
    ['a source file', 'src/app.tsx', 'export const a = 1;\n'],
    ['sample data', 'prototype/data/people.ts', 'export const people = [];\n'],
    ['a design file', 'design/theme.ts', 'export const theme = {};\n'],
  ])('refuses a commit that changed %s, naming %s', async (_what, path, text) => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture();
    put(f.root, path, text);
    commit(f.root);
    snapshotHead(f.root, '2026-11-03T13:00:00.000Z');
    commit(f.root);
    const before = readFileSync(f.file, 'utf8');
    const answer = await f.approve();
    expect(answer.status).toBe(409);
    expect(answer.error).toContain('snapshot fingerprint changed');
    expect(answer.error).toContain(path);
    expect(answer.error).toContain('Record a fresh version');
    expect(readFileSync(f.file, 'utf8')).toBe(before);
  });

  it('refuses a source change even when no newer snapshot was taken', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture();
    put(f.root, 'prototype/scenes.ts', 'export default { scenes: [{}] };\n');
    commit(f.root);
    const answer = await f.approve();
    expect(answer.status).toBe(409);
    expect(answer.error).toContain('prototype/scenes.ts');
  });

  it('names uncommitted snapshot files, how many and what to do', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture();
    put(f.root, 'prototype/snapshots/aaaa111/report.json', '{}');
    put(f.root, 'prototype/snapshots/bbbb222/report.json', '{}');
    const answer = await f.approve();
    expect(answer.status).toBe(409);
    expect(answer.error).toContain('2 uncommitted snapshot files');
    expect(answer.error).toContain('prototype/snapshots/aaaa111/');
    expect(answer.error).toMatch(/save them or set them aside/i);
    expect(answer.error).not.toContain('Record a fresh version');
  });

  it('names an edited snapshot file that waits uncommitted by its path', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture();
    const data = git(f.root, 'ls-files', 'prototype/snapshots/*/data.json');
    put(f.root, data, '{"records":[],"relationships":[],"edited":true}');
    const answer = await f.approve();
    expect(answer.status).toBe(409);
    expect(answer.error).toContain(`1 uncommitted snapshot files (${data})`);
  });

  it('names a report that is not the recorded one', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture();
    f.tamper('report', 'f'.repeat(64));
    const answer = await f.approve();
    expect(answer.status).toBe(409);
    expect(answer.error).toContain('snapshot fingerprint changed: the snapshot report');
    expect(answer.error).not.toContain('data differs');
  });

  it('names data that is not the recorded data', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture();
    f.tamper('data', 'f'.repeat(64));
    const answer = await f.approve();
    expect(answer.status).toBe(409);
    expect(answer.error).toContain('snapshot data differs');
    expect(answer.error).not.toContain('snapshot report');
  });

  it('names a design that is not the recorded design', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture();
    f.tamper('design', 'design-two');
    const answer = await f.approve();
    expect(answer.status).toBe(409);
    expect(answer.error).toContain('design differs');
    expect(answer.error).not.toContain('snapshot report');
  });

  it('says in Spanish what differs', async () => {
    vi.stubEnv('LC_ALL', 'es');
    const f = await fixture();
    put(f.root, 'prototype/scenes.ts', 'export default { scenes: [{}] };\n');
    commit(f.root);
    const answer = await f.approve();
    expect(answer.status).toBe(409);
    expect(answer.error).toContain('huella');
    expect(answer.error).toContain('prototype/scenes.ts');
  });
});

describe('Approve names every changed file that is not one of the version records', () => {
  const newer = (f: { root: string }) => {
    commit(f.root);
    snapshotHead(f.root, '2026-11-03T13:00:00.000Z');
    commit(f.root);
  };

  it('refuses a commit that mixes a record file with a source file, naming only the source file', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture();
    put(f.root, 'plan/changes/C-012-notes.md', 'Edited.\n');
    put(f.root, 'prototype/versions/C-099.json', '{"change":"C-099","versions":[]}\n');
    put(f.root, 'src/app.tsx', 'export const a = 1;\n');
    commit(f.root);
    const answer = await f.approve();
    expect(answer.status).toBe(409);
    expect(answer.error).toContain('1 files it was taken from changed since (src/app.tsx)');
    expect(answer.error).not.toContain('plan/changes');
  });

  it.each([
    ['a file outside the product folder', 'pnpm-lock.yaml'],
    ['a package beside the product', 'packages/ui/src/Button.tsx'],
  ])('refuses %s when the product lives in a subfolder', async (_what, path) => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture('apps/playground');
    put(f.base, path, 'changed\n');
    newer(f);
    const answer = await f.approve();
    expect(answer.status).toBe(409);
    expect(answer.error).toContain(`(${path})`);
  });

  it('still approves a record-only commit when the product lives in a subfolder', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture('apps/playground');
    put(f.root, 'plan/changes/C-012-notes.md', 'Edited.\n');
    put(f.root, 'design/approval.json', '{}\n');
    newer(f);
    expect(await f.approve()).toEqual({ status: 201, error: '' });
    expect(approved(f.root)).toBe(1);
  });

  it('refuses a changed content file a data file imports, after a newer snapshot', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture();
    put(f.root, 'content/lessons/a.json', '{"title":"A"}\n');
    newer(f);
    const answer = await f.approve();
    expect(answer.status).toBe(409);
    expect(answer.error).toContain('(content/lessons/a.json)');
  });

  it('refuses a changed helper file with no newer snapshot', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture();
    put(f.root, 'lib/format.ts', 'export const format = () => 1;\n');
    commit(f.root);
    const answer = await f.approve();
    expect(answer.status).toBe(409);
    expect(answer.error).toContain('(lib/format.ts)');
  });

  it('approves a version whose first snapshot carried scene fingerprints after a newer one without', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture('', 'b'.repeat(64));
    snapshotHead(f.root, '2026-11-03T13:00:00.000Z');
    commit(f.root);
    expect(await f.approve()).toEqual({ status: 201, error: '' });
    expect(approved(f.root)).toBe(1);
  });
});

describe('Approve answers an unexpected error as itself, never as stale', () => {
  it('logs it and refuses plainly when the snapshot cannot be checked', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture();
    f.tamper('commit', 'a'.repeat(40));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const before = readFileSync(f.file, 'utf8');
    const answer = await f.approve();
    expect(answer.status).toBe(409);
    expect(answer.error).toMatch(/^Could not check the snapshot \(/);
    expect(answer.error).not.toMatch(/fingerprint|stale/i);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0]?.join(' '))).toContain('C-012');
    expect(readFileSync(f.file, 'utf8')).toBe(before);
  });
});

describe('Approve names an unexpected error before the snapshot check as itself too', () => {
  it('answers an unreadable record plainly, not as stale', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const f = await fixture();
    writeFileSync(f.file, '{ not json');
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const answer = await f.approve();
    expect(answer.status).toBe(409);
    expect(answer.error).toMatch(/^The approval stopped on an unexpected error \(/);
    expect(answer.error).not.toMatch(/fingerprint|stale/i);
    expect(log).toHaveBeenCalledTimes(1);
  });
});
