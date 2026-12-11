// `--json` and exit codes on the prototype commands, `ape prototype data` against a commit's data
// model, and `ape prototype export` around its builds: a product in a temporary git repository;
// the builds stand in.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const state = {
  /** The repository; the product is at its root, or in a folder (`apps/p`) for one test. */
  repo: '',
  root: '',
  builds: [] as { cwd: string; command: string; env: NodeJS.ProcessEnv }[],
  folder: '',
};
// Nothing answers on port 9: the development servers aren't running.
const env = {
  APE_ENV: 'development',
  APE_ADMIN_URL: 'http://localhost:4301',
  APE_APP_URL: 'http://127.0.0.1:9',
};

vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  findRoot: () => state.root,
  loadEnv: () => env,
}));

// The builds write what Expo and Vite would: each an index.html. Git itself (git-safety's
// first-use probes, the verified reads of turn-check-run.ts, by name or full path) runs for real.
vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof import('node:child_process')>();
  const { mkdirSync, writeFileSync } = await import('node:fs');
  return {
    ...actual,
    spawnSync: (command: string, ...rest: unknown[]) => {
      if (/^git(?:\.exe)?$/i.test(basename(command)))
        return (actual.spawnSync as (...a: unknown[]) => unknown)(command, ...rest);
      const options = rest[0] as { cwd: string; env: NodeJS.ProcessEnv };
      state.builds.push({ cwd: options.cwd, command, env: options.env });
      const out = command.match(/--(?:output-dir|outDir) "([^"]+)"/)?.[1] as string;
      mkdirSync(out, { recursive: true });
      writeFileSync(join(out, 'index.html'), command.includes('expo') ? 'app' : 'admin');
      return { status: command.includes('fail') ? 1 : 0 };
    },
  };
});

const { printJson } = await import('./commands/json.ts');
const { data } = await import('./commands/prototype/data.ts');
const { inferModel } = await import('./commands/prototype/data-model.ts');
const { exportCommit } = await import('./commands/prototype/export.ts');
const { snapshot } = await import('./commands/prototype/snapshot-command.ts');
const { approveVersion, recordVersion } = await import('./commands/prototype/versions.ts');

const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd: state.repo,
    encoding: 'utf8',
  }).trim();
const head = () => git('rev-parse', '--short', 'HEAD');

/** What a command printed on stdout, as JSON, and its exit code. */
async function run(command: () => Promise<void>): Promise<{ out: unknown; code: number }> {
  const written: string[] = [];
  const write = vi
    .spyOn(process.stdout, 'write')
    .mockImplementation((chunk: string | Uint8Array) => written.push(String(chunk)) > 0);
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await command();
  } finally {
    write.mockRestore();
    errors.mockRestore();
  }
  const code = Number(process.exitCode ?? 0);
  process.exitCode = undefined;
  return { out: JSON.parse(written.join('')), code };
}

const NOTES = [{ id: 'n1', title: 'Groceries' }];

/** A product with sample notes and a committed snapshot whose data.json says what they imply. */
async function product(root: string): Promise<void> {
  const at = (...path: string[]) => join(root, ...path);
  await mkdir(at('prototype', 'snapshots', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), {
    recursive: true,
  });
  await mkdir(at('prototype', 'data'), { recursive: true });
  await writeFile(
    at('prototype', 'data', 'notes.ts'),
    `export const notes = ${JSON.stringify(NOTES)};\n`,
  );
  const report = {
    commit: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    createdAt: '2026-10-18T10:00:00.000Z',
    dirty: false,
    scenes: [{ key: 'home', screenshots: { light: 'home.png' } }],
    problems: [],
  };
  await writeFile(
    at('prototype', 'snapshots', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'report.json'),
    JSON.stringify(report),
  );
  const model = inferModel({ 'prototype/data/notes.ts': { notes: NOTES } });
  await writeFile(
    at('prototype', 'snapshots', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'data.json'),
    JSON.stringify(model),
  );
  await mkdir(at('admin'));
  await writeFile(at('admin', 'package.json'), '{}');
  await mkdir(at('plan', 'changes'), { recursive: true });
  await writeFile(
    at('plan', 'changes', 'C-012-notes.md'),
    '---\nid: C-012\ntitle: Notes\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nNotes.\n',
  );
}

async function approved(): Promise<void> {
  await freshSnapshot();
  await recordVersion(state.root, 'C-012', 'Notes');
  approveVersion(state.root, 'C-012', 1, 'person@example.test', new Date());
  git('add', '.');
  git('commit', '-q', '-m', 'approval');
}

/** A snapshot of the checked-out commit, in the folder a run names by it. */
async function freshSnapshot(): Promise<void> {
  const head = git('rev-parse', 'HEAD');
  if (state.folder !== head)
    git(
      'mv',
      join(state.root, 'prototype', 'snapshots', state.folder),
      join(state.root, 'prototype', 'snapshots', head),
    );
  state.folder = head;
  const path = join(state.root, 'prototype', 'snapshots', head, 'report.json');
  const report = JSON.parse(await readFile(path, 'utf8'));
  await writeFile(path, JSON.stringify({ ...report, commit: head }));
  git('add', '.');
  git('commit', '-q', '-m', 'snapshot of source commit');
}

beforeEach(async () => {
  state.repo = await mkdtemp(join(tmpdir(), 'ape-product-'));
  state.root = state.repo;
  state.builds.length = 0;
  state.folder = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  git('init', '-qb', 'main');
  await writeFile(join(state.repo, '.gitignore'), 'dist/\nprototype/snapshots/**/*.png\n');
  await product(state.root);
  git('add', '.');
  git('commit', '-q', '-m', 'snapshot');
  await freshSnapshot();
});
afterEach(() => rm(state.repo, { recursive: true, force: true }));

describe('--json', () => {
  it('prints the result alone on stdout: exit 0 ok, 1 a check failed, 2 could not run', async () => {
    const logged = await run(() =>
      printJson(async () => {
        console.log('progress goes to stderr');
        return { ok: true, n: 1 };
      }),
    );
    expect(logged).toEqual({ out: { ok: true, n: 1 }, code: 0 });
    expect(await run(() => printJson(async () => ({ ok: false })))).toEqual({
      out: { ok: false },
      code: 1,
    });
    const failed = await run(() =>
      printJson(async () => {
        throw new Error('No scene "x".');
      }),
    );
    expect(failed).toEqual({ out: { ok: false, error: 'No scene "x".' }, code: 2 });
  });
});

describe('ape prototype data', () => {
  beforeEach(() => {
    git('switch', '-qc', 'change/C-012-notes');
  });

  it('prints the model alone without --change: no database, no commit needed', async () => {
    const { out, code } = await run(() => data({ json: true }));
    expect(code).toBe(0);
    expect(out).toMatchObject({
      ok: true,
      records: [{ name: 'notes', file: 'prototype/data/notes.ts' }],
      relationships: [],
      against: null,
      changes: [],
    });
  });

  it('--check passes while what is built matches the commit’s data model', async () => {
    const commit = head();
    await approved();
    const { out, code } = await run(() => data({ change: 'C-012', check: true, json: true }));
    expect(code).toBe(0);
    expect(out).toMatchObject({
      ok: true,
      against: { commit, snapshot: state.folder },
    });
    expect((out as { changes: unknown[] }).changes).toEqual([]);
  });

  it('--check fails on a mismatch with the commit’s data model, and says what', async () => {
    const commit = head();
    await approved();
    // Planted: a field the approved commit's model doesn't have, and a title that may be empty.
    const notes = [{ id: 'n1', pinned: true }];
    await writeFile(
      join(state.root, 'prototype', 'data', 'notes.ts'),
      `export const notes = ${JSON.stringify(notes)};\n`,
    );
    git('commit', '-q', '-am', 'built');
    const { out, code } = await run(() => data({ change: 'C-012', check: true, json: true }));
    expect(code).toBe(1);
    expect(out).toMatchObject({
      ok: false,
      against: { commit, snapshot: state.folder },
      ownFiles: ['prototype/data/notes.ts'],
      mainFiles: [],
      changes: [
        { change: 'added', record: 'notes', field: 'pinned' },
        { change: 'removed', record: 'notes', field: 'title' },
      ],
    });
    // Without --check, the same changes are listed and nothing fails.
    expect((await run(() => data({ change: 'C-012', json: true }))).code).toBe(0);
  });

  it('reads the commit from git when the product is a folder of the repository', async () => {
    state.root = join(state.repo, 'apps', 'p');
    await product(state.root);
    state.folder = 'a'.repeat(40);
    git('add', '.');
    git('commit', '-q', '-m', 'a product in a folder');
    await approved();
    const { out, code } = await run(() => data({ change: 'C-012', check: true, json: true }));
    expect(code).toBe(0);
    expect(out).toMatchObject({
      ok: true,
      against: { snapshot: state.folder },
      changes: [],
    });
  });

  it('refuses --check alone and changes without an approved version, exit 2', async () => {
    const refused = async (flags: object) => {
      const { out, code } = await run(() => data({ ...flags, json: true }));
      expect(code).toBe(2);
      return (out as { error: string }).error;
    };
    expect(await refused({ check: true })).toMatch(/--check needs --change/);
    expect(await refused({ change: 'C-999', check: true })).toMatch(/C-999 has no approved/);
    await recordVersion(state.root, 'C-012', 'Unapproved');
    expect(await refused({ change: 'C-012', check: true })).toMatch(/C-012 has no approved/);
  });

  it('also returns exit 2 without --json when no version is approved', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await data({ change: 'C-012', check: true });
      expect(process.exitCode).toBe(2);
      expect(errors).toHaveBeenCalledWith(
        'Prototype data status is unknown for C-012. C-012 has no approved prototype version.',
      );
    } finally {
      errors.mockRestore();
      process.exitCode = undefined;
    }
  });

  it.each(['unknown', 'no-data'])(
    'refuses an approved version with %s commit data, exit 2',
    async (kind) => {
      await approved();
      if (kind === 'no-data') {
        git('rm', '-q', `prototype/snapshots/${state.folder}/data.json`);
        git('commit', '-q', '-m', 'commit without a data model');
      }
      const commit = kind === 'unknown' ? 'f'.repeat(40) : git('rev-parse', 'HEAD');
      const path = join(state.root, 'prototype', 'versions', 'C-012.json');
      const record = JSON.parse(await readFile(path, 'utf8'));
      record.versions[0].commit = commit;
      record.approved.approval.signatures[0].commit = commit;
      await writeFile(path, JSON.stringify(record));
      const { out, code } = await run(() => data({ change: 'C-012', check: true, json: true }));
      expect(code).toBe(2);
      expect((out as { error: string }).error).toMatch(
        kind === 'unknown' ? /There is no commit/ : /holds no snapshot.*data model/,
      );
    },
  );
});

describe('ape prototype snapshot --json, when it can’t run', () => {
  beforeEach(async () => {
    await writeFile(
      join(state.root, 'buffcore.config.ts'),
      "export default { locales: ['en'] };\n",
    );
    const scene =
      "{ key: 'home', title: 'Home', surface: 'app', frame: 'phone', view: 'V', props: {} }";
    await writeFile(
      join(state.root, 'prototype', 'scenes.ts'),
      `export default { scenes: [${scene}], flows: [] };\n`,
    );
  });

  it('refuses a scene that doesn’t exist before anything runs, exit 2', async () => {
    expect(await run(() => snapshot({ scene: 'nope', json: true }))).toEqual({
      out: {
        ok: false,
        error: 'Snapshot failed; fix the listed problems and take it again.',
        output: 'Snapshot failed; fix the listed problems and take it again.',
        problems: [
          { path: 'prototype/scenes.ts', line: 1, message: 'No scene matches pattern "nope".' },
        ],
        problemCount: 1,
        diagnostics: {
          findings: [
            { path: 'prototype/scenes.ts', line: 1, message: 'No scene matches pattern "nope".' },
          ],
          total: 1,
          sentence: 'ui.snapshot.failed.problems',
        },
      },
      code: 2,
    });
  });

  it('says which development server isn’t answering, exit 2', async () => {
    const { out, code } = await run(() => snapshot({ scene: 'home', json: true }));
    expect(code).toBe(2);
    expect(out).toEqual({
      ok: false,
      error: 'Start the development servers, then take the snapshot again.',
      output: 'Start the development servers, then take the snapshot again.',
      problems: [],
      problemCount: 0,
      diagnostics: { findings: [], total: 0, sentence: 'ui.snapshot.failed.servers' },
    });
  });
});

describe('ape prototype export', () => {
  it('builds the commit checked out and lays it out as one static site', async () => {
    await mkdir(join(state.root, 'apps', 'app'), { recursive: true });
    await writeFile(join(state.root, 'apps', 'app', 'package.json'), '{}');
    git('add', '.');
    git('commit', '-q', '-m', 'app');
    const out = join(state.root, 'dist', 'site');
    await exportCommit(undefined, { out });

    expect(state.builds.map((b) => [b.cwd, b.command.split(' --')[0]])).toEqual([
      [join(state.root, 'apps', 'app'), 'pnpm exec expo export'],
      [join(state.root, 'admin'), 'pnpm exec vite build'],
    ]);
    // A development build keeps the prototype; the app's scenes are on the same site.
    expect(state.builds[0]?.command).toContain('--dev');
    expect(state.builds[1]?.command).toContain('--base /prototype/');
    expect(state.builds[1]?.env).toMatchObject({ NODE_ENV: 'development', VITE_APP_URL: '' });

    const read = (path: string) => readFile(join(out, path), 'utf8');
    expect(await read('_scene/index.html')).toBe('app');
    expect(await read('prototype/index.html')).toBe('admin');
    expect(await read('prototype/_scene/index.html')).toBe('admin');
    expect(await read('index.html')).toContain('url=prototype/');
    expect(JSON.parse(await read('export.json'))).toEqual({
      commit: head(),
      exportedAt: expect.any(String),
    });
  });

  it('builds for another base path when asked, and refuses one that is not a plain path', async () => {
    const out = join(state.root, 'dist', 'site');
    await expect(exportCommit(undefined, { out, base: '/s/$(id)/' })).rejects.toThrow(
      /not a plain path/,
    );
    expect(state.builds).toEqual([]);
    await exportCommit(undefined, { out, base: '/s/abc/' });
    expect(state.builds[0]?.command).toContain('--base /s/abc/prototype/ ');
    expect(await readFile(join(out, 'prototype', '_scene', 'index.html'), 'utf8')).toBe('admin');
    await exportCommit(undefined, { out, base: './' });
    expect(state.builds[1]?.command).toContain('--base ./ ');
  });

  it('names the commit by hash or branch, and writes to dist/prototype-<commit>', async () => {
    const branch = git('branch', '--show-current');
    await exportCommit(branch, {});
    expect(existsSync(join(state.root, 'dist', `prototype-${head()}`, 'export.json'))).toBe(true);
  });

  it('writes only over an earlier export', async () => {
    await expect(exportCommit(undefined, { out: state.root })).rejects.toThrow(
      /isn't empty or an earlier export/,
    );
    expect(existsSync(join(state.root, '.git'))).toBe(true);
    const out = join(state.root, 'dist', 'site');
    await exportCommit(undefined, { out });
    await exportCommit(head(), { out });
    expect(state.builds).toHaveLength(2);
  });

  it('refuses unless the commit is checked out, unchanged', async () => {
    const first = head();
    git('commit', '-q', '--allow-empty', '-m', 'next');
    await expect(exportCommit(first, {})).rejects.toThrow(
      new RegExp(`Commit ${first} isn't checked out`),
    );
    await expect(exportCommit('nope', {})).rejects.toThrow(/There is no commit "nope"/);
    await writeFile(join(state.root, 'admin', 'new.ts'), '');
    await expect(exportCommit(undefined, {})).rejects.toThrow(/Commit first/);
    expect(state.builds).toEqual([]);
    expect(existsSync(join(state.root, 'dist'))).toBe(false);
  });
});
