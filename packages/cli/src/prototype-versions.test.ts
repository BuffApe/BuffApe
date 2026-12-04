import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prototypeVersionsSchema } from '@buffcore/contracts/approvals';
import { themes } from '@buffcore/tokens';
import { Command } from 'commander';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { designState } from './commands/design/state.ts';
import { COMMAND_TOOLS } from './commands/mcp-commands.ts';
import { compareVersions } from './commands/prototype/compare.ts';
import { inferModel } from './commands/prototype/data-model.ts';
import { addPrototypeCommand } from './commands/prototype/index.ts';
import { t } from './commands/prototype/messages.ts';
import { shortCommit } from './commands/prototype/report.ts';
import { readModel } from './commands/prototype/sample-data.ts';
import type { Run } from './commands/prototype/scene.ts';
import { takeSnapshot } from './commands/prototype/snapshot.ts';
import { approve } from './commands/prototype/version-commands.ts';
import {
  approvedVersion,
  approveVersion,
  heldOnly,
  listVersions,
  readVersions,
  recordVersion,
} from './commands/prototype/versions.ts';
import { writeBrand } from './test/brand-fixture.ts';

const state = {
  root: '',
  answer: '',
  prompt: '',
  source: '',
  folder: '',
  snapshots: 0,
  derivations: 0,
  link: '',
};
// A symlink needs a privilege Windows may not give: the one path named here reads as a link.
vi.mock('node:fs', async (original) => {
  const real = await original<typeof import('node:fs')>();
  return {
    ...real,
    lstatSync: (...args: Parameters<typeof real.lstatSync>) =>
      args[0] === state.link ? { isFile: () => false } : real.lstatSync(...args),
  };
});
// The real derivation, counted.
vi.mock('./commands/prototype/record-look-read.ts', async (original) => {
  const real = await original<typeof import('./commands/prototype/record-look-read.ts')>();
  return {
    ...real,
    deriveLook: (...args: Parameters<typeof real.deriveLook>) => {
      state.derivations++;
      return real.deriveLook(...args);
    },
  };
});
// The snapshot's own naming and report writing run for real; only the browser is replaced.
vi.mock('./commands/prototype/snapshot-runner.ts', async (original) => ({
  ...(await original<typeof import('./commands/prototype/snapshot-runner.ts')>()),
  // Each scene photographed in every look its run's matrix photographs (S3b's version check).
  snapAll: async (scenes: readonly { key: string }[], run: Run) => {
    const { drawnLooks } = await import('./commands/prototype/snapshot-matrix.ts');
    const { lookKey, photographed } = await import('./commands/prototype/snapshot-themes.ts');
    const looks = drawnLooks(run)
      .filter(({ theme, mode }) => photographed(theme.key, mode, run.product))
      .map(({ theme, mode }) => lookKey(theme.key, mode));
    return scenes.map(({ key }) => ({
      screenshots: Object.fromEntries(looks.map((look) => [look, `${key}.${look}.png`])),
      problems: [],
    }));
  },
}));
vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  findRoot: () => state.root,
}));
vi.mock('node:readline/promises', () => ({
  createInterface: () => ({
    question: async (prompt: string) => {
      state.prompt = prompt;
      return state.answer;
    },
    close: () => {},
  }),
}));
const inputTTY = Object.getOwnPropertyDescriptor(process.stdin, 'isTTY');
const outputTTY = Object.getOwnPropertyDescriptor(process.stdout, 'isTTY');
const at = '2026-11-03T12:00:00.000Z';
const git = (...args: string[]) =>
  execFileSync('git', args, {
    cwd: state.root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
const commit = () => {
  git('add', '.');
  git('commit', '-qm', 'fixture');
  return git('rev-parse', 'HEAD');
};
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const tty = (input: boolean, output: boolean) => {
  Object.defineProperty(process.stdin, 'isTTY', { configurable: true, value: input });
  Object.defineProperty(process.stdout, 'isTTY', { configurable: true, value: output });
};

/** The snapshot the checked-out commit gives: Record derives its design and data again. */
async function snapshot(
  folder = git('rev-parse', '--short', 'HEAD'),
  field = 'title',
  scenes = ['home'],
  dirty = false,
) {
  const dir = join(state.root, 'prototype', 'snapshots', folder);
  await mkdir(dir, { recursive: true });
  const design = (await designState(state.root))?.hash;
  const report = `${JSON.stringify({ commit: folder, createdAt: new Date(Date.parse(at) + state.snapshots++ * 1000).toISOString(), dirty, design, scenes: scenes.map((key) => ({ key, screenshots: { neutral: `${key}.png` } })), problems: [] })}\n`;
  const model = inferModel({
    'prototype/data/notes.ts': { notes: [{ id: 'n1', [field]: 'Hello' }] },
  });
  const data = `${JSON.stringify(model)}\n`;
  await writeFile(join(dir, 'report.json'), report);
  await writeFile(join(dir, 'data.json'), data);
  return { report, data };
}

async function command(...args: string[]) {
  const chunks: string[] = [];
  const output = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    chunks.push(String(chunk));
    return true;
  });
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const program = new Command().exitOverride();
  addPrototypeCommand(program);
  try {
    await program.parseAsync(['prototype', ...args], { from: 'user' });
  } finally {
    output.mockRestore();
    errors.mockRestore();
  }
  const code = Number(process.exitCode ?? 0);
  process.exitCode = undefined;
  return { code, out: JSON.parse(chunks.join('')) };
}

beforeEach(async () => {
  vi.stubEnv('LANG', 'en');
  vi.stubEnv('LC_ALL', 'en');
  state.root = await mkdtemp(join(tmpdir(), 'ape-versions-'));
  state.answer = 'C-012';
  state.prompt = '';
  state.snapshots = 0;
  state.derivations = 0;
  state.link = '';
  git('init', '-q');
  git('config', 'user.email', 'person@example.test');
  git('config', 'user.name', 'Person');
  git('config', 'core.autocrlf', 'false');
  await mkdir(join(state.root, 'plan', 'changes'), { recursive: true });
  await writeFile(
    join(state.root, 'plan', 'changes', 'C-012-notes.md'),
    '---\nid: C-012\ntitle: Notes\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nNotes.\n',
  );
  await mkdir(join(state.root, 'prototype', 'data'), { recursive: true });
  await writeFile(
    join(state.root, 'prototype', 'data', 'notes.ts'),
    "export const notes = [{id: 'n1', title: 'Hello'}];\n",
  );
  state.source = commit();
  state.folder = git('rev-parse', '--short', 'HEAD');
  await snapshot();
  commit();
});

afterEach(async () => {
  if (inputTTY) Object.defineProperty(process.stdin, 'isTTY', inputTTY);
  else Reflect.deleteProperty(process.stdin, 'isTTY');
  if (outputTTY) Object.defineProperty(process.stdout, 'isTTY', outputTTY);
  else Reflect.deleteProperty(process.stdout, 'isTTY');
  process.exitCode = undefined;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await rm(state.root, { recursive: true, force: true });
});

describe('prototype versions', () => {
  it('numbers versions 1, 2, ... and fingerprints the exact committed bytes', async () => {
    const firstCommit = state.source;
    const first = await recordVersion(state.root, 'C-012', 'First draft', new Date(at));
    const path = join(state.root, 'prototype', 'snapshots', state.folder);
    expect(first.versions[0]).toEqual({
      version: 1,
      commit: firstCommit,
      report: hash(await readFile(join(path, 'report.json'), 'utf8')),
      data: hash(await readFile(join(path, 'data.json'), 'utf8')),
      design: '',
      why: 'First draft',
      at,
    });
    const secondCommit = commit();
    await snapshot();
    commit();
    const second = await recordVersion(state.root, 'C-012', 'Second draft');
    expect(second.versions.map((v) => [v.version, v.commit])).toEqual([
      [1, firstCommit],
      [2, secondCommit],
    ]);
    expect(listVersions(state.root)).toEqual([second]);
    expect(listVersions(state.root, 'C-012')).toEqual([second]);
  });

  it('records and lists through the command with --json', async () => {
    expect(await command('version', 'C-012', '--why', 'First draft', '--json')).toMatchObject({
      code: 0,
      out: { ok: true, record: { change: 'C-012', versions: [{ version: 1 }] } },
    });
    expect(await command('versions', '--json')).toMatchObject({
      code: 0,
      out: { changes: [{ change: 'C-012' }] },
    });
    expect(await command('versions', 'C-012', '--json')).toMatchObject({
      code: 0,
      out: { changes: [{ versions: [{ version: 1 }] }] },
    });
  });

  it.each(['C-999', '../escape'])('refuses unknown or unsafe change %s, exit 1', async (change) => {
    expect(await command('version', change, '--why', 'Draft', '--json')).toMatchObject({
      code: 1,
      out: { ok: false, error: expect.stringMatching(/Unknown change/) },
    });
  });

  it.each(['unstaged', 'staged', 'untracked'])('refuses %s changes, exit 1', async (kind) => {
    await writeFile(
      join(state.root, kind === 'untracked' ? 'new.txt' : 'prototype/data/notes.ts'),
      'changed',
    );
    if (kind === 'staged') git('add', '.');
    expect(await command('version', 'C-012', '--why', 'Draft', '--json')).toMatchObject({
      code: 1,
      out: { error: expect.stringMatching(/Commit first/) },
    });
  });

  it.each(['report.json', 'data.json'])('refuses a commit with no snapshot %s', async (name) => {
    git('rm', `prototype/snapshots/${state.folder}/${name}`);
    commit();
    const result = await command('version', 'C-012', '--why', 'Draft', '--json');
    expect(result.out).toMatchObject({
      ok: false,
      error: expect.stringMatching(/holds no snapshot/),
    });
    expect(result.code).toBe(1);
  });

  it('refuses an empty or multiline explanation', async () => {
    await expect(recordVersion(state.root, 'C-012', ' ')).rejects.toThrow(/one line/);
    await expect(recordVersion(state.root, 'C-012', 'First\nSecond')).rejects.toThrow(/one line/);
  });

  it('does not mistake a stale working copy for the committed snapshot', async () => {
    await recordVersion(state.root, 'C-012', 'Draft');
    await writeFile(join(state.root, 'prototype', 'snapshots', state.folder, 'data.json'), '{}');
    expect(compareVersions(state.root, 'C-012', 1).changes).toEqual([]);
  });

  it('accepts snapshot-only commits and records the real source commit', async () => {
    await writeFile(
      join(state.root, 'prototype', 'snapshots', state.folder, 'review.txt'),
      'Reviewed',
    );
    commit();
    const result = await recordVersion(state.root, 'C-012', 'Full snapshot');
    expect(result.versions[0]?.commit).toBe(state.source);
    expect(result.versions[0]?.commit).not.toBe(git('rev-parse', 'HEAD'));
  });

  it('refuses a stale snapshot after a screen changes, exit 1', async () => {
    await mkdir(join(state.root, 'screens'));
    await writeFile(join(state.root, 'screens', 'Home.tsx'), 'export const Home = () => null;');
    commit();
    expect(await command('version', 'C-012', '--why', 'Stale', '--json')).toMatchObject({
      code: 1,
      out: { error: expect.stringMatching(/snapshot is stale/) },
    });
    expect(readVersions(state.root, 'C-012').versions).toEqual([]);
  });

  it('refuses a partial report, exit 1', async () => {
    const path = join(state.root, 'prototype', 'snapshots', state.folder, 'report.json');
    const report = JSON.parse(await readFile(path, 'utf8'));
    await writeFile(path, JSON.stringify({ ...report, scene: 'home' }));
    commit();
    expect(await command('version', 'C-012', '--why', 'One scene', '--json')).toMatchObject({
      code: 1,
      out: { error: expect.stringMatching(/partial snapshot/) },
    });
  });

  it('is not stopped by the untracked folders a --scene snapshot leaves, but is by a person file', async () => {
    const dir = join(state.root, 'prototype', 'snapshots', 'abcdef0');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'report.json'), '{"scene":"home"}');
    await writeFile(join(dir, 'data.json'), '{}');
    await writeFile(join(state.root, 'notes.txt'), 'mine');
    await expect(recordVersion(state.root, 'C-012', 'Scene run')).rejects.toThrow(/notes\.txt/);
    await rm(join(state.root, 'notes.txt'));
    const result = await recordVersion(state.root, 'C-012', 'Scene run');
    expect(result.versions).toHaveLength(1);
  });

  it.each([
    ['lists a scene with no shots', { scenes: [{ key: 'home', screenshots: {} }] }],
    ['lists a scene twice', { scenes: [{ key: 'home' }, { key: 'home' }] }],
  ])('refuses a report that %s: the snapshot did not finish', async (_name, change) => {
    const path = join(state.root, 'prototype', 'snapshots', state.folder, 'report.json');
    const report = JSON.parse(await readFile(path, 'utf8'));
    await writeFile(path, JSON.stringify({ ...report, ...change }));
    commit();
    await expect(recordVersion(state.root, 'C-012', 'Unfinished')).rejects.toThrow(
      t('prototype.unfinishedSnapshot'),
    );
    expect(readVersions(state.root, 'C-012').versions).toEqual([]);
  });

  it('refuses a report whose folder names another commit: the snapshot did not finish', async () => {
    const dir = join(state.root, 'prototype', 'snapshots');
    git('mv', join(dir, state.folder), join(dir, 'abcdef0'));
    commit();
    await expect(recordVersion(state.root, 'C-012', 'Wrong folder')).rejects.toThrow(
      t('prototype.unfinishedSnapshot'),
    );
  });

  const rewrite = async (change: (report: Record<string, unknown>) => void) => {
    const path = join(state.root, 'prototype', 'snapshots', state.folder, 'report.json');
    const report = JSON.parse(await readFile(path, 'utf8'));
    change(report);
    await writeFile(path, JSON.stringify(report));
    commit();
  };
  it.each([
    [
      'has a contrast problem',
      { problems: [{ check: 'contrast', theme: 'neutral', scene: 'home', detail: 'faint' }] },
    ],
    [
      'has a scene that timed out',
      {
        scenes: [{ key: 'home', screenshots: {} }],
        problems: [{ check: 'render', theme: 'neutral', scene: 'home', detail: 'timed out' }],
      },
    ],
  ])('refuses a report that %s, as a failed snapshot', async (_name, change) => {
    await rewrite((report) => Object.assign(report, change));
    await expect(recordVersion(state.root, 'C-012', 'Failed')).rejects.toThrow(
      t('prototype.failedSnapshot'),
    );
    expect(readVersions(state.root, 'C-012').versions).toEqual([]);
  });

  it.each([
    [
      'no scenes list',
      (report: Record<string, unknown>) => {
        Reflect.deleteProperty(report, 'scenes');
      },
    ],
    [
      'an empty scenes list',
      (report: Record<string, unknown>) => Object.assign(report, { scenes: [] }),
    ],
    [
      'a scenes list that is not a list',
      (report: Record<string, unknown>) => Object.assign(report, { scenes: {} }),
    ],
    [
      'a scene with no screenshots key',
      (report: Record<string, unknown>) => Object.assign(report, { scenes: [{ key: 'home' }] }),
    ],
  ])('refuses a report with %s: the snapshot did not finish', async (_name, change) => {
    await rewrite(change);
    await expect(recordVersion(state.root, 'C-012', 'Unfinished')).rejects.toThrow(
      t('prototype.unfinishedSnapshot'),
    );
  });

  it('refuses a truncated report in plain words, from the command too (exit 1, never a JSON error)', async () => {
    const path = join(state.root, 'prototype', 'snapshots', state.folder, 'report.json');
    const text = await readFile(path, 'utf8');
    await writeFile(path, text.slice(0, Math.floor(text.length / 2)));
    commit();
    await expect(recordVersion(state.root, 'C-012', 'Cut short')).rejects.toThrow(
      t('prototype.unfinishedSnapshot'),
    );
    expect(await command('version', 'C-012', '--why', 'Cut short', '--json')).toMatchObject({
      code: 1,
      out: { error: t('prototype.unfinishedSnapshot') },
    });
  });

  it('records a snapshot named by the snapshot command itself, folder and commit as it writes them', async () => {
    // A clean checkout at a commit, then the same calls `ape prototype snapshot` makes.
    const named = shortCommit(state.root);
    const design = await designState(state.root);
    await takeSnapshot({
      scenes: {
        scenes: [{ key: 'home', title: 'Home', surface: 'app', frame: 'phone' }],
        flows: [],
      } as never,
      locales: ['en'],
      urls: { app: '', admin: '' },
      commit: named,
      dir: join(state.root, 'prototype', 'snapshots'),
      root: state.root,
      design: design?.hash,
      dirty: () => false,
      artifacts: {
        'data.json': await readModel(state.root),
        ...(design ? { 'design.json': design } : {}),
      },
    });
    const report = JSON.parse(
      await readFile(join(state.root, 'prototype', 'snapshots', named, 'report.json'), 'utf8'),
    );
    expect(report.commit).toBe(named);
    commit();
    const result = await recordVersion(state.root, 'C-012', 'Real snapshot');
    expect(result.versions).toHaveLength(1);
  });

  it.each(['another prefix', 'latest', 'the full hash of a short folder'])(
    'refuses a report whose folder is %s, not the name its commit gives',
    async (kind) => {
      const dir = join(state.root, 'prototype', 'snapshots');
      if (kind === 'the full hash of a short folder')
        await rewrite((report) => Object.assign(report, { commit: state.source }));
      else {
        git(
          'mv',
          join(dir, state.folder),
          join(dir, kind === 'latest' ? 'latest' : state.folder.slice(0, 6)),
        );
        commit();
      }
      await expect(recordVersion(state.root, 'C-012', 'Folder')).rejects.toThrow(
        t('prototype.unfinishedSnapshot'),
      );
    },
  );

  it.each(['f'.repeat(40), 'unrelated'])(
    'refuses an invalid or non-ancestor snapshot source %s',
    async (source) => {
      let commitId = source;
      if (source === 'unrelated') {
        const branch = git('branch', '--show-current');
        git('checkout', '--orphan', 'unrelated');
        git('rm', '-rf', '.');
        await writeFile(join(state.root, 'other.txt'), 'Other root');
        commitId = commit();
        git('checkout', branch);
      }
      const path = join(state.root, 'prototype', 'snapshots', state.folder, 'report.json');
      const report = JSON.parse(await readFile(path, 'utf8'));
      await writeFile(path, JSON.stringify({ ...report, commit: commitId }));
      commit();
      await expect(recordVersion(state.root, 'C-012', 'Bad source')).rejects.toThrow(
        /snapshot is stale/,
      );
    },
  );

  it('a leftover lock or temporary file cannot block an approval', async () => {
    await recordVersion(state.root, 'C-012', 'Draft');
    const path = join(state.root, 'prototype', 'versions', 'C-012.json');
    await writeFile(`${path}.lock`, 'crashed writer');
    await writeFile(`${path}.old.tmp`, 'unfinished record');
    expect(
      approveVersion(state.root, 'C-012', 1, 'person@example.test', new Date(at)).approved?.version,
    ).toBe(1);
    expect(await readFile(`${path}.old.tmp`, 'utf8')).toBe('unfinished record');
  });
});

describe('one approval', () => {
  it('writes a schema-readable approval once, preserving every signature on a second attempt', async () => {
    const record = await recordVersion(state.root, 'C-012', 'Draft');
    const result = approveVersion(state.root, 'C-012', 1, 'person@example.test', new Date(at));
    const version = record.versions[0];
    expect(prototypeVersionsSchema.parse(result).approved).toEqual({
      version: 1,
      approval: {
        kind: 'prototype',
        signatures: [
          {
            by: 'person@example.test',
            at,
            commit: version?.commit,
            fingerprint: `${version?.report}:${version?.data}:${version?.design}`,
          },
        ],
      },
    });
    const bytes = await readFile(join(state.root, 'prototype', 'versions', 'C-012.json'), 'utf8');
    expect(() =>
      approveVersion(state.root, 'C-012', 1, 'another@example.test', new Date()),
    ).toThrow(/already approved at v1/);
    expect(await readFile(join(state.root, 'prototype', 'versions', 'C-012.json'), 'utf8')).toBe(
      bytes,
    );
  });

  it('keeps the approved version when a later draft is made', async () => {
    await recordVersion(state.root, 'C-012', 'First');
    approveVersion(state.root, 'C-012', 1, 'person@example.test', new Date(at));
    commit();
    await snapshot();
    commit();
    const record = await recordVersion(state.root, 'C-012', 'Later');
    expect(record.versions).toHaveLength(2);
    expect(record.approved?.version).toBe(1);
  }, 15_000);

  it('marks the approved version in the terminal list', async () => {
    await recordVersion(state.root, 'C-012', 'First draft');
    approveVersion(state.root, 'C-012', 1, 'person@example.test', new Date(at));
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const program = new Command();
    addPrototypeCommand(program);
    await program.parseAsync(['prototype', 'versions', 'C-012'], { from: 'user' });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('C-012 v1 (approved):'));
  });

  it.each([
    [false, true],
    [true, false],
    [false, false],
  ])('refuses without both TTYs (%s, %s), exit 2', async (input, output) => {
    tty(input, output);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await approve('C-012');
    expect(process.exitCode).toBe(2);
    expect(errors).toHaveBeenCalledWith(
      "approving is a person's: run this in your own terminal, or approve in the workbench",
    );
    expect(state.prompt).toBe('');
  });

  it('refuses --json even in a TTY, exit 2', async () => {
    tty(true, true);
    expect(await command('approve', 'C-012', '--json')).toEqual({
      code: 2,
      out: {
        ok: false,
        error:
          "approving is a person's: run this in your own terminal, or approve in the workbench",
      },
    });
    expect(state.prompt).toBe('');
  });

  it('confirms the latest version and takes its identity from git', async () => {
    tty(true, true);
    await recordVersion(state.root, 'C-012', 'First');
    commit();
    await snapshot();
    commit();
    await recordVersion(state.root, 'C-012', 'Second');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await approve('C-012');
    expect(state.prompt).toContain('v2');
    expect(readVersions(state.root, 'C-012').approved).toMatchObject({
      version: 2,
      approval: { signatures: [{ by: 'person@example.test' }] },
    });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await approve('C-012', { version: '1' });
    expect(process.exitCode).toBe(1);
    expect(errors).toHaveBeenCalledWith('C-012 already approved at v2.');
  }, 15_000);

  it('replaces a held approval with the newest version, keeping every version recorded', async () => {
    tty(true, true);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await recordVersion(state.root, 'C-012', 'First');
    commit();
    await snapshot();
    commit();
    await recordVersion(state.root, 'C-012', 'Second');
    await approve('C-012', { version: '1' });
    expect(readVersions(state.root, 'C-012').approved?.version).toBe(1);
    commit();
    await snapshot();
    commit();
    await recordVersion(state.root, 'C-012', 'Third');
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await approve('C-012', { version: '2' });
    expect(process.exitCode).toBe(1);
    expect(errors).toHaveBeenCalledWith(
      'C-012 is approved at v1. Only the newest saved version, v3, can replace it.',
    );
    await approve('C-012', { version: '1' });
    expect(errors).toHaveBeenLastCalledWith('C-012 already approved at v1.');
    expect(readVersions(state.root, 'C-012').approved?.version).toBe(1);
    process.exitCode = 0;
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await approve('C-012');
    expect(state.prompt).toContain('v3');
    expect(log).toHaveBeenLastCalledWith('Approved C-012 v3.');
    const record = readVersions(state.root, 'C-012');
    expect(record.approved).toMatchObject({
      version: 3,
      approval: { signatures: [{ by: 'person@example.test' }] },
    });
    expect(record.approved?.approval.signatures).toHaveLength(1);
    expect(record.superseded?.map((entry) => entry.version)).toEqual([1]);
    expect(record.versions.map((entry) => entry.version)).toEqual([1, 2, 3]);
    expect(approvedVersion(state.root, 'C-012').version).toBe(3);
  }, 90_000);

  it('requires the exact change id and refuses a nonexistent version', async () => {
    tty(true, true);
    await recordVersion(state.root, 'C-012', 'First');
    state.answer = 'yes';
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await approve('C-012');
    expect(process.exitCode).toBe(1);
    expect(readVersions(state.root, 'C-012').approved).toBeUndefined();
    await approve('C-012', { version: '99' });
    expect(process.exitCode).toBe(1);
  });

  it('honors an explicit older version', async () => {
    tty(true, true);
    await recordVersion(state.root, 'C-012', 'First');
    commit();
    await snapshot();
    commit();
    await recordVersion(state.root, 'C-012', 'Second');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await approve('C-012', { version: '1' });
    expect(readVersions(state.root, 'C-012').approved?.version).toBe(1);
  }, 15_000);
});

// Several real git commits each: past the 5 s default on a loaded machine.
describe('rule signatures at the terminal', { timeout: 15_000 }, () => {
  it('records a signature, allows the next person to sign, and marks approval only when it holds', async () => {
    tty(true, true);
    await recordVersion(state.root, 'C-012', 'Draft');
    await writeFile(
      join(state.root, 'plan/approvals.md'),
      '---\nprototype: {kind: two, of: [person@example.test, other@example.test]}\n---\n',
    );
    commit();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await approve('C-012');
    expect(log).toHaveBeenLastCalledWith('Signature recorded for C-012 v1.');
    log.mockClear();
    const program = new Command();
    addPrototypeCommand(program);
    await program.parseAsync(['prototype', 'versions', 'C-012'], { from: 'user' });
    expect(log).toHaveBeenCalledWith(expect.not.stringContaining('(approved)'));
    git('config', 'user.email', 'other@example.test');
    await approve('C-012');
    expect(log).toHaveBeenLastCalledWith('Approved C-012 v1.');
    expect(readVersions(state.root, 'C-012').approved?.approval.signatures).toHaveLength(2);
  });

  it('says a signature for the newest version is recorded while the held one stays approved', async () => {
    tty(true, true);
    await recordVersion(state.root, 'C-012', 'Draft');
    await writeFile(
      join(state.root, 'plan/approvals.md'),
      '---\nprototype: {kind: two, of: [person@example.test, other@example.test]}\n---\n',
    );
    commit();
    approveVersion(state.root, 'C-012', 1, 'person@example.test', new Date());
    approveVersion(state.root, 'C-012', 1, 'other@example.test', new Date());
    commit();
    await snapshot();
    commit();
    await recordVersion(state.root, 'C-012', 'Second');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await approve('C-012');
    expect(log).toHaveBeenLastCalledWith('Signature recorded for C-012 v2.');
    expect(readVersions(state.root, 'C-012')).toMatchObject({
      approved: { version: 1 },
      pending: { version: 2 },
    });
    git('config', 'user.email', 'other@example.test');
    await approve('C-012');
    expect(log).toHaveBeenLastCalledWith('Approved C-012 v2.');
    expect(readVersions(state.root, 'C-012').superseded?.map((entry) => entry.version)).toEqual([
      1,
    ]);
  }, 90_000);

  it.each(['partial', 'past deadline'])(
    'records a new version after a %s approval and accepts new signatures',
    async (kind) => {
      const time = new Date('2026-11-03T12:00:00Z');
      await recordVersion(state.root, 'C-012', 'First draft');
      const rule =
        kind === 'partial'
          ? { kind: 'two', of: ['person@example.test', 'other@example.test'] }
          : {
              kind: 'majority',
              of: ['person@example.test', 'other@example.test', 'third@example.test'],
              by: '2026-11-03',
            };
      await writeFile(
        join(state.root, 'plan/approvals.md'),
        `---\n${JSON.stringify({ prototype: rule })}\n---\n`,
      );
      commit();
      approveVersion(state.root, 'C-012', 1, 'person@example.test', time);
      await writeFile(
        join(state.root, 'plan/approvals.md'),
        '---\nprototype: {kind: two, of: [person@example.test, other@example.test]}\n---\n',
      );
      commit();
      await snapshot();
      commit();
      const later = new Date('2026-11-04T12:00:00Z');
      const next = await recordVersion(state.root, 'C-012', 'Reviewer changes', later);
      expect(next.approved).toBeUndefined();
      expect(next.versions).toHaveLength(2);
      approveVersion(state.root, 'C-012', 2, 'person@example.test', later);
      const approved = approveVersion(state.root, 'C-012', 2, 'other@example.test', later);
      expect(approved.approved?.version).toBe(2);
      expect(approved.approved?.approval.signatures).toHaveLength(2);
    },
  );

  it('keeps a held approval signed on a clock ahead of this one, and reads out only held ones', async () => {
    await recordVersion(state.root, 'C-012', 'First draft');
    await writeFile(
      join(state.root, 'plan/approvals.md'),
      '---\nprototype: {kind: two, of: [person@example.test, other@example.test]}\n---\n',
    );
    commit();
    const ahead = new Date('2026-11-05T12:00:00Z');
    approveVersion(state.root, 'C-012', 1, 'person@example.test', ahead);
    expect(heldOnly(readVersions(state.root, 'C-012'), ahead).approved).toBeUndefined();
    approveVersion(state.root, 'C-012', 1, 'other@example.test', ahead);
    expect(heldOnly(readVersions(state.root, 'C-012'), ahead).approved?.version).toBe(1);
    commit();
    await snapshot();
    commit();
    const behind = new Date('2026-11-04T12:00:00Z');
    const next = await recordVersion(state.root, 'C-012', 'Later', behind);
    expect(next.approved?.version).toBe(1);
  });
});

/** Snapshot over unsaved edits (the data now has `body`), file only the snapshot, set the edits aside. */
async function snapshotOverEdits(dirty: boolean | undefined) {
  await writeFile(
    join(state.root, 'prototype', 'data', 'notes.ts'),
    "export const notes = [{id: 'n1', body: 'Hello'}];\n",
  );
  const { report } = await snapshot(undefined, 'body', ['home'], dirty ?? false);
  const folder = join(state.root, 'prototype', 'snapshots', git('rev-parse', '--short', 'HEAD'));
  if (dirty === undefined) {
    const { dirty: _, ...legacy } = JSON.parse(report);
    await writeFile(join(folder, 'report.json'), `${JSON.stringify(legacy)}\n`);
  }
  git('add', 'prototype/snapshots');
  git('commit', '-qm', 'snapshot files only');
  git('checkout', '--', 'prototype/data/notes.ts');
  expect(git('status', '--porcelain')).toBe('');
}

describe('a snapshot taken over unsaved work', () => {
  it.each([
    ['en', true],
    ['es', true],
    ['en', undefined],
  ] as const)(
    'is refused at Record (%s, dirty %s), even with the edits set aside',
    async (lang, dirty) => {
      vi.stubEnv('LANG', lang);
      vi.stubEnv('LC_ALL', lang);
      await snapshotOverEdits(dirty);
      const sentence = t('prototype.dirtySnapshot');
      expect(sentence).toMatch(lang === 'es' ? /sin guardar/ : /unsaved work/);
      await expect(recordVersion(state.root, 'C-012', 'Over edits')).rejects.toThrow(sentence);
      expect(await command('version', 'C-012', '--why', 'Over edits', '--json')).toMatchObject({
        code: 1,
        out: { error: sentence },
      });
      expect(readVersions(state.root, 'C-012').versions).toEqual([]);
    },
  );

  it('is refused by the recomputed look when a hand-edited report says dirty: false', async () => {
    await snapshotOverEdits(false);
    await expect(recordVersion(state.root, 'C-012', 'Forged')).rejects.toThrow(
      t('prototype.lookMismatch'),
    );
    expect(t('prototype.lookMismatch')).toMatch(/sample data/);
  });

  it('is refused when its data came from a file git ignores; one from the commit records', async () => {
    await writeFile(join(state.root, '.gitignore'), 'prototype/data/hidden.ts\n');
    await writeFile(
      join(state.root, 'prototype', 'data', 'hidden.ts'),
      "export const hidden = [{ id: 'h1' }];\n",
    );
    commit();
    // The snapshot drew the ignored file's rows too; the commit does not hold them.
    await snapshot();
    const folder = join(state.root, 'prototype', 'snapshots', git('rev-parse', '--short', 'HEAD'));
    const drawn = inferModel({
      'prototype/data/hidden.ts': { hidden: [{ id: 'h1' }] },
      'prototype/data/notes.ts': { notes: [{ id: 'n1', title: 'Hello' }] },
    });
    await writeFile(join(folder, 'data.json'), `${JSON.stringify(drawn)}\n`);
    commit();
    expect(git('status', '--porcelain')).toBe('');
    await expect(recordVersion(state.root, 'C-012', 'Hidden')).rejects.toThrow(
      t('prototype.lookMismatch'),
    );
    await snapshot();
    commit();
    expect((await recordVersion(state.root, 'C-012', 'Clean')).versions).toHaveLength(1);
  });
});

describe('approving a version recorded before the dirty flag', () => {
  async function recordedWith(flag: Record<string, boolean>) {
    await recordVersion(state.root, 'C-012', 'Draft');
    const folder = join(state.root, 'prototype', 'snapshots', state.folder);
    const { dirty: _, ...report } = JSON.parse(await readFile(join(folder, 'report.json'), 'utf8'));
    const text = `${JSON.stringify({ ...report, ...flag })}\n`;
    await writeFile(join(folder, 'report.json'), text);
    const path = join(state.root, 'prototype', 'versions', 'C-012.json');
    const record = JSON.parse(await readFile(path, 'utf8'));
    record.versions[0].report = hash(text);
    await writeFile(path, JSON.stringify(record));
    commit();
  }
  const approveNow = () =>
    approveVersion(state.root, 'C-012', 1, 'person@example.test', new Date(at));

  it('still approves a version whose report has no flag', async () => {
    await recordedWith({});
    expect(approveNow().approved?.version).toBe(1);
  });

  it('refuses a version whose report says it was taken over unsaved work', async () => {
    await recordedWith({ dirty: true });
    expect(approveNow).toThrow(t('prototype.dirtySnapshot'));
  });

  it('refuses a dirty newest version beside an approved one, leaving that approval untouched', async () => {
    await recordVersion(state.root, 'C-012', 'First');
    commit();
    approveNow();
    commit();
    await writeFile(
      join(state.root, 'prototype', 'data', 'notes.ts'),
      "export const notes = [{id: 'n1', body: 'Hello'}];\n",
    );
    commit();
    const folder = git('rev-parse', '--short', 'HEAD');
    await snapshot(folder, 'body');
    commit();
    await recordVersion(state.root, 'C-012', 'Second');
    // v2's report then says it was taken over unsaved work, as an older snapshot could.
    const dir = join(state.root, 'prototype', 'snapshots', folder);
    const report = JSON.parse(await readFile(join(dir, 'report.json'), 'utf8'));
    const text = `${JSON.stringify({ ...report, dirty: true })}\n`;
    await writeFile(join(dir, 'report.json'), text);
    const path = join(state.root, 'prototype', 'versions', 'C-012.json');
    const record = JSON.parse(await readFile(path, 'utf8'));
    record.versions[1].report = hash(text);
    await writeFile(path, JSON.stringify(record));
    commit();
    const before = await readFile(path, 'utf8');
    expect(() =>
      approveVersion(state.root, 'C-012', 2, 'other@example.test', new Date(at)),
    ).toThrow(t('prototype.dirtySnapshot'));
    expect(await readFile(path, 'utf8')).toBe(before);
    expect(readVersions(state.root, 'C-012').approved?.version).toBe(1);
    expect(readVersions(state.root, 'C-012').pending).toBeUndefined();
  });
});

describe('comparison and MCP', () => {
  it('names data and design changes and scenes added or removed, also defaulting to HEAD', async () => {
    await recordVersion(state.root, 'C-012', 'First');
    commit();
    await writeFile(
      join(state.root, 'prototype', 'data', 'notes.ts'),
      "export const notes = [{id: 'n1', body: 'Hello'}];\n",
    );
    writeBrand(state.root, 'neutral', { ...themes.neutral, key: 'brand' });
    commit();
    await snapshot(undefined, 'body', ['detail']);
    commit();
    await recordVersion(state.root, 'C-012', 'Second');
    const design = (await designState(state.root))?.hash;
    expect(design).toMatch(/^[a-f0-9]{64}$/);
    const result = await command('compare', 'C-012', '1', '2', '--json');
    expect(result).toMatchObject({
      code: 0,
      out: {
        changes: [
          { change: 'added', record: 'notes', field: 'body' },
          { change: 'removed', record: 'notes', field: 'title' },
        ],
        design: { before: '', after: design, changed: true },
        scenes: { added: ['detail'], removed: ['home'] },
      },
    });
    expect(compareVersions(state.root, 'C-012', 1).changes).toEqual(result.out.changes);
    expect(await command('compare', 'C-012', '99', '--json')).toMatchObject({ code: 1 });
  }, 15_000);

  it('offers version, versions, compare and change-based data, with no approve tool', () => {
    const args = (name: string, input: Record<string, unknown>) => COMMAND_TOOLS[name]?.args(input);
    expect(args('prototype_version', { change: 'C-012', why: 'New draft' })).toEqual([
      'prototype',
      'version',
      'C-012',
      '--why',
      'New draft',
    ]);
    expect(args('prototype_versions', {})).toEqual(['prototype', 'versions']);
    expect(args('prototype_versions', { change: 'C-012' })).toEqual([
      'prototype',
      'versions',
      'C-012',
    ]);
    expect(args('prototype_compare', { change: 'C-012', a: 1, b: 2 })).toEqual([
      'prototype',
      'compare',
      'C-012',
      '1',
      '2',
    ]);
    expect(args('prototype_compare', { change: 'C-012', a: 1 })).toEqual([
      'prototype',
      'compare',
      'C-012',
      '1',
    ]);
    expect(args('prototype_data', { change: 'C-012' })).toEqual([
      'prototype',
      'data',
      '--change',
      'C-012',
    ]);
    expect(COMMAND_TOOLS).not.toHaveProperty('prototype_approve');
    expect(COMMAND_TOOLS.prototype_version?.readOnly).toBe(false);
    expect(COMMAND_TOOLS.prototype_version?.input.why?.safeParse('one\ntwo').success).toBe(false);
  });

  it('has Spanish messages and localized version numbers', () => {
    vi.stubEnv('LC_ALL', 'es_US.UTF-8');
    expect(t('prototype.noApproval', { change: 'C-012' })).toBe(
      'C-012 no tiene una versión del prototipo aprobada.',
    );
  });
});

// A record read as loose JSON, for the hand edits below.
type Waiting = ReturnType<typeof JSON.parse>;

// Several real git commits each: past the 5 s default on a loaded machine.
describe('several changes from one snapshot', { timeout: 15_000 }, () => {
  const file = (change: string) => join(state.root, 'prototype', 'versions', `${change}.json`);
  const record = (...changes: string[]) =>
    command('version', ...changes, '--why', 'One snapshot', '--json');
  const nothingWritten = () => expect(git('status', '--porcelain')).toBe('');
  const refused = (error: unknown) => ({ code: 1, out: { ok: false, error } });
  const waits = (name: string) =>
    refused(expect.stringMatching(new RegExp(`^Commit first.*: ${name}\\.$`)));
  const first = 'prototype/versions/C-012.json';
  const rewrite = async (edit: (written: Waiting) => void) => {
    const written = JSON.parse(await readFile(file('C-012'), 'utf8'));
    edit(written);
    await writeFile(file('C-012'), `${JSON.stringify(written, null, 2)}\n`);
  };

  beforeEach(async () => {
    for (const id of ['C-013', 'C-014'])
      await writeFile(
        join(state.root, 'plan', 'changes', `${id}-more.md`),
        `---\nid: ${id}\ntitle: More\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nMore.\n`,
      );
    commit();
  });

  it('records each change named, deriving the look once', async () => {
    const result = await record('C-013', 'C-012', 'C-014');
    expect(result.code).toBe(0);
    // With no critique on file the answer carries a note: recorded, not refused.
    expect(Object.keys(result.out)).toEqual(['ok', 'records', 'note']);
    expect(result.out.records.map((r: Waiting) => r.change)).toEqual(['C-013', 'C-012', 'C-014']);
    expect(state.derivations).toBe(1);
    const [version] = readVersions(state.root, 'C-012').versions;
    expect(version).toMatchObject({ version: 1, commit: state.source, why: 'One snapshot' });
    for (const change of ['C-013', 'C-014'])
      expect(readVersions(state.root, change).versions).toEqual([version]);
    expect(result.out.records[1]).toEqual(readVersions(state.root, 'C-012'));
  });

  it('answers one change with the shape it always had', async () => {
    const result = await record('C-012');
    expect(result.out).toEqual({
      ok: true,
      record: readVersions(state.root, 'C-012'),
      note: expect.stringMatching(/^No critique on file/),
    });
  });

  it('prints one line for each change recorded', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((line) => lines.push(String(line)));
    const program = new Command().exitOverride();
    addPrototypeCommand(program);
    await program.parseAsync(['prototype', 'version', 'C-012', 'C-013', '--why', 'Two'], {
      from: 'user',
    });
    process.exitCode = undefined;
    expect(lines).toEqual([
      'Recorded C-012 v1.',
      'Recorded C-013 v1.',
      expect.stringMatching(/^No critique on file/),
    ]);
  });

  it.each([
    [['C-012', 'C-099'], 'prototype.unknown', 'C-099'],
    [['C-012', 'nope'], 'prototype.unknown', 'nope'],
    [['C-012', 'C-013', 'C-012'], 'prototype.duplicateChange', 'C-012'],
  ] as const)('writes nothing when one of %j is refused', async (changes, key, change) => {
    expect(await record(...changes)).toMatchObject(refused(t(key, { change })));
    expect(state.derivations).toBe(0);
    nothingWritten();
  });

  it.each(['{', '{"change":"C-014","versions":[]}\n'])(
    'writes nothing when one record cannot be read (%j), naming it',
    async (text) => {
      await mkdir(join(state.root, 'prototype', 'versions'), { recursive: true });
      await writeFile(file('C-013'), text);
      commit();
      const unreadable = t('prototype.unreadableRecord', { change: 'C-013' });
      expect(await record('C-012', 'C-013')).toMatchObject(refused(unreadable));
      expect(state.derivations).toBe(0);
      nothingWritten();
    },
  );

  it('writes nothing when the review proof names another change', async () => {
    const proof = { change: 'C-012', checkout: state.root, commit: state.source, fingerprint: '' };
    vi.stubEnv('APE_PROTOTYPE_REVIEW_PROOF', JSON.stringify(proof));
    const mismatch = t('prototype.snapshotMismatch');
    expect(await record('C-012', 'C-013')).toMatchObject(refused(`C-012: ${mismatch}`));
    nothingWritten();
  });

  it.each([
    ['dirty', 'title', true, ['home'], 'prototype.dirtySnapshot'],
    ['mismatched', 'forged', false, ['home'], 'prototype.lookMismatch'],
    ['empty', 'title', false, [], 'prototype.unfinishedSnapshot'],
  ] as const)('writes nothing from a %s snapshot', async (_kind, field, dirty, scenes, key) => {
    await snapshot(state.folder, field, [...scenes], dirty);
    commit();
    expect(await record('C-012', 'C-013')).toMatchObject(refused(t(key)));
    nothingWritten();
  });

  it('records one after another without a commit between them', async () => {
    for (const change of ['C-012', 'C-013', 'C-014'])
      expect(await record(change)).toMatchObject({ code: 0 });
    expect(readVersions(state.root, 'C-014').versions[0]?.commit).toBe(state.source);
  });

  it('records again over a committed record while another change waits', async () => {
    await record('C-012', 'C-013');
    commit();
    expect(await record('C-012')).toMatchObject({ code: 0 });
    expect(await record('C-013')).toMatchObject({ code: 0 });
    expect(readVersions(state.root, 'C-013').versions.map((v) => v.version)).toEqual([1, 2]);
  });

  it('still asks for a commit before recording the same change again', async () => {
    await record('C-012');
    expect(await record('C-012')).toMatchObject(waits(first));
    expect(await record('C-013', 'C-012')).toMatchObject(waits(first));
    expect(readVersions(state.root, 'C-013').versions).toEqual([]);
  });

  it('still names any other unsaved file beside a waiting record', async () => {
    await record('C-012');
    await writeFile(join(state.root, 'new.txt'), 'unsaved');
    expect(await record('C-013')).toMatchObject(waits('new.txt'));
  });

  it.each<[string, (written: Waiting) => void]>([
    ['an added approval', (r) => (r.approved = { version: 1, approval: {} })],
    ['another field', (r) => (r.note = 'by hand')],
    ['another source', (r) => (r.versions[0].commit = 'f'.repeat(40))],
    ['another report', (r) => (r.versions[0].report = 'f'.repeat(64))],
    ['other data', (r) => (r.versions[0].data = 'f'.repeat(64))],
    ['another design', (r) => (r.versions[0].design = 'forged')],
    ['a second version', (r) => r.versions.push({ ...r.versions[0], version: 2 })],
    ['another number', (r) => (r.versions[0].version = 7)],
    ['no version', (r) => (r.versions = [])],
    ['another change', (r) => (r.change = 'C-014')],
    ['a padded why', (r) => (r.versions[0].why = ' padded ')],
    ['a two-line why', (r) => (r.versions[0].why = 'one\ntwo')],
    ['an empty why', (r) => (r.versions[0].why = '')],
  ])('does not record over a waiting record with %s', async (_name, edit) => {
    await record('C-012');
    await rewrite(edit);
    expect(await record('C-013')).toMatchObject(waits(first));
  });

  it('does not record over the waiting record of a change with no change file', async () => {
    await record('C-012');
    const text = await readFile(file('C-012'), 'utf8');
    await writeFile(file('C-099'), text.replace('"C-012"', '"C-099"'));
    await rm(file('C-012'));
    expect(await record('C-013')).toMatchObject(waits('prototype/versions/C-099.json'));
  });

  it('does not record over a waiting record of a change Record now refuses', async () => {
    await record('C-012');
    const plan = join(state.root, 'plan', 'changes', 'C-012-notes.md');
    const header = await readFile(plan, 'utf8');
    await writeFile(plan, header.replace('milestone: First', 'milestone: M-001'));
    git('add', 'plan');
    git('commit', '-qm', 'a milestone key');
    expect(await record('C-013')).toMatchObject(waits(first));
  });

  it('does not read a waiting record through a link', async () => {
    await record('C-012');
    state.link = file('C-012');
    expect(await record('C-013')).toMatchObject(waits(first));
  });

  it('does not record over a waiting record that rewrote a committed version', async () => {
    await record('C-012');
    commit();
    await record('C-012');
    await rewrite((written) => (written.versions[0].why = 'rewritten'));
    expect(await record('C-013')).toMatchObject(waits(first));
  });

  it.each(['staged', 'deleted'])('does not record over a %s record', async (kind) => {
    await record('C-012');
    if (kind === 'staged') git('add', 'prototype/versions');
    else {
      commit();
      await rm(file('C-012'));
    }
    expect(await record('C-013')).toMatchObject(waits(first));
  });

  it('does not record over a record waiting from an earlier snapshot', async () => {
    await record('C-012');
    await snapshot();
    git('add', 'prototype/snapshots');
    git('commit', '-qm', 'a later snapshot');
    expect(await record('C-013')).toMatchObject(waits(first));
  });

  it('keeps the studio doors to a checkout with nothing waiting', async () => {
    await record('C-012');
    await expect(recordVersion(state.root, 'C-013', 'Studio')).rejects.toThrow(/Commit first/);
    vi.stubEnv('APE_PROTOTYPE_REVIEW_PROOF', '{}');
    expect(await record('C-013')).toMatchObject(waits(first));
  });
});
