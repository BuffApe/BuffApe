import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { inferModel } from './commands/prototype/data-model.ts';
import { addPrototypeCommand } from './commands/prototype/index.ts';
import * as safeGit from './commands/safe-git.ts';
import { commandT } from './commands/ui/commands.ts';

// The compare command in its two forms, through the program entry: `compare <change> v2` (a
// version against the checkout) and `compare <change> v2 v4`. Offline: only git and files.
const deadline = 60_000;
const state = { root: '' };
let baseline = '';
vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  findRoot: () => state.root,
}));
const git = (...args: string[]) =>
  execFileSync('git', args, {
    cwd: state.root,
    encoding: 'utf8',
    stdio: 'pipe',
    timeout: 20_000,
  }).trim();
const commit = () => {
  git('add', '.');
  git('commit', '-qm', 'fixture');
};

/** Commit only the evidence compare reads, alongside a record with matching fingerprints. */
async function snapshot(version: number, field: string, scenes: string[], finished = true) {
  const source = git('rev-parse', 'HEAD');
  const folder = source.slice(0, 7);
  const dir = join(state.root, 'prototype', 'snapshots', folder);
  await mkdir(dir, { recursive: true });
  const report = {
    commit: folder,
    createdAt: new Date(Date.parse('2026-11-03T12:00:00Z') + version * 1000).toISOString(),
    dirty: false,
    scenes: scenes.map((key) => ({
      key,
      screenshots: finished ? { neutral: `${key}.neutral.png` } : {},
    })),
    problems: [],
  };
  const model = inferModel({
    'prototype/data/notes.ts': { notes: [{ id: 'n1', [field]: 'Hello' }] },
  });
  const reportJson = JSON.stringify(report);
  const dataJson = JSON.stringify(model);
  await writeFile(join(dir, 'report.json'), reportJson);
  await writeFile(join(dir, 'data.json'), dataJson);
  const digest = (text: string) => createHash('sha256').update(text).digest('hex');
  return {
    version,
    commit: source,
    report: digest(reportJson),
    data: digest(dataJson),
    design: '',
    why: 'A look',
    at: report.createdAt,
  };
}

async function editFixture() {
  state.root = await mkdtemp(join(tmpdir(), 'ape-compare-forms-'));
  await cp(baseline, state.root, { recursive: true });
}

const recordPath = () => join(state.root, 'prototype', 'versions', 'C-012.json');

async function ape(...args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    out.push(String(chunk));
    return true;
  });
  const log = vi
    .spyOn(console, 'log')
    .mockImplementation((...v) => void out.push(`${v.join(' ')}\n`));
  const error = vi.spyOn(console, 'error').mockImplementation((...v) => void err.push(v.join(' ')));
  const program = new Command().exitOverride();
  addPrototypeCommand(program);
  try {
    await program.parseAsync(['prototype', ...args], { from: 'user' });
  } finally {
    write.mockRestore();
    log.mockRestore();
    error.mockRestore();
  }
  const code = Number(process.exitCode ?? 0);
  process.exitCode = undefined;
  return { code, out: out.join(''), err: err.join('\n') };
}

beforeAll(async () => {
  baseline = await mkdtemp(join(tmpdir(), 'ape-compare-forms-'));
  state.root = baseline;
  git('init', '-q', '--template=');
  git('config', 'user.email', 'person@example.test');
  git('config', 'user.name', 'Person');
  git('config', 'core.autocrlf', 'false');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'core.hooksPath', '.no-hooks');
  const versions = [];
  for (const version of [1, 2, 3]) {
    git('commit', '--allow-empty', '-qm', `source ${version}`);
    versions.push(
      version === 3
        ? await snapshot(version, 'body', ['home', 'detail'])
        : await snapshot(version, 'title', ['home']),
    );
  }
  await mkdir(join(state.root, 'prototype', 'versions'), { recursive: true });
  await writeFile(recordPath(), JSON.stringify({ change: 'C-012', versions }));
  commit();
}, deadline);
beforeEach(() => {
  vi.stubEnv('LANG', 'en');
  vi.stubEnv('LC_ALL', 'en');
});
afterEach(async () => {
  process.exitCode = undefined;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  if (state.root && state.root !== baseline) await rm(state.root, { recursive: true, force: true });
  state.root = baseline;
}, deadline);
afterAll(async () => {
  if (baseline) await rm(baseline, { recursive: true, force: true });
}, deadline);

describe('prototype compare, both forms', () => {
  it.each([
    ['v1', 'v3'],
    ['1', '3'],
  ])(
    'compare C-012 %s %s lists what changed, text and --json',
    { timeout: deadline },
    async (a, b) => {
      const json = await ape('compare', 'C-012', a, b, '--json');
      expect(json.code).toBe(0);
      expect(JSON.parse(json.out)).toMatchObject({
        ok: true,
        from: { version: 1 },
        to: { version: 3 },
        changes: [
          { change: 'added', record: 'notes', field: 'body' },
          { change: 'removed', record: 'notes', field: 'title' },
        ],
        scenes: { added: ['detail'], removed: [] },
      });
      const text = await ape('compare', 'C-012', a, b);
      expect(text.code).toBe(0);
      expect(text.out).toContain('Scenes added: detail; removed: ');
    },
  );

  it.each(['v3', '3', 'V3'])(
    'compare C-012 %s sets a version against the checkout',
    { timeout: deadline },
    async (a) => {
      const json = await ape('compare', 'C-012', a, '--json');
      expect(json.code).toBe(0);
      expect(JSON.parse(json.out)).toMatchObject({
        ok: true,
        from: { version: 3 },
        to: { version: null },
        changes: [],
      });
      const text = await ape('compare', 'C-012', a);
      expect(text.code).toBe(0);
      expect(text.out).toContain('Nothing changed between v3 and the checkout.');
    },
  );

  it('says nothing changed for two versions that look alike (the no-change case)', {
    timeout: deadline,
  }, async () => {
    const text = await ape('compare', 'C-012', 'v1', 'v2');
    expect(text.code).toBe(0);
    expect(text.out).toBe('Nothing changed between v1 and v2.\n');
    const json = await ape('compare', 'C-012', 'v1', 'v2', '--json');
    expect(JSON.parse(json.out)).toMatchObject({ ok: true, changes: [], scenes: { added: [] } });
  });

  it('keeps a change in the text output when something did change', {
    timeout: deadline,
  }, async () => {
    const text = await ape('compare', 'C-012', 'v2', 'v3');
    expect(text.out).toContain('"change": "added"');
    expect(text.out).not.toContain('Nothing changed');
  });
});

describe('prototype compare, a failure names its cause', () => {
  const sentences = (key: string) =>
    ['en', 'es'].map((locale) => {
      vi.stubEnv('LANG', locale);
      vi.stubEnv('LC_ALL', locale);
      return commandT(key as never);
    });
  const cases: [string, string[], string][] = [
    ['notVersion', ['compare', 'C-012', 'four'], 'notVersion'],
    ['noVersion', ['compare', 'C-012', 'v9'], 'noVersion'],
    ['unknownChange', ['compare', '../escape', 'v1'], 'unknownChange'],
  ];
  it.each(cases)(
    '%s: one fixed sentence, en and es, text and --json',
    { timeout: deadline },
    async (_n, args, reason) => {
      for (const locale of ['en', 'es']) {
        vi.stubEnv('LANG', locale);
        vi.stubEnv('LC_ALL', locale);
        const sentence = commandT(`ui.compare.${reason}` as never);
        expect(sentence).not.toMatch(/try (comparing )?again|vuelve a intentar|[<>]/i);
        const text = await ape(...args);
        expect(text.code).toBe(1);
        expect(text.err).toBe(sentence);
        const json = await ape(...args, '--json');
        expect(json.code).toBe(1);
        expect(JSON.parse(json.out)).toMatchObject({ ok: false, reason, error: sentence });
      }
      expect(new Set(sentences(`ui.compare.${reason}`)).size).toBe(2);
    },
  );

  it('names the first version when its snapshot is gone, in both forms and both languages', {
    timeout: deadline,
  }, async () => {
    await editFixture();
    git('rm', '-q', '-r', 'prototype/snapshots');
    commit();
    for (const locale of ['en', 'es']) {
      vi.stubEnv('LC_ALL', locale);
      for (const { version, to } of [
        { version: 1, to: ['v3'] },
        { version: 3, to: [] },
      ]) {
        const args = ['compare', 'C-012', `v${version}`, ...to];
        const text = await ape(...args);
        expect(text.err).toContain(
          locale === 'en' ? `Snapshot for v${version}` : `captura de v${version}`,
        );
        const json = await ape(...args, '--json');
        expect(json.code).toBe(1);
        expect(JSON.parse(json.out)).toMatchObject({
          ok: false,
          reason: 'noFromSnapshot',
          error: text.err,
          diagnostics: { version },
        });
      }
    }
  });

  it('names the second version when only its snapshot was changed after it was recorded', {
    timeout: deadline,
  }, async () => {
    await editFixture();
    const recorded = JSON.parse(readFileSync(recordPath(), 'utf8'));
    const folder = recorded.versions[2].commit.slice(0, 7);
    await writeFile(join(state.root, 'prototype', 'snapshots', folder, 'report.json'), '{}\n');
    commit();
    for (const locale of ['en', 'es']) {
      vi.stubEnv('LANG', locale);
      vi.stubEnv('LC_ALL', locale);
      const text = await ape('compare', 'C-012', 'v1', 'v3');
      expect(text.err).toContain(locale === 'en' ? 'Snapshot for v3' : 'captura de v3');
      const json = await ape('compare', 'C-012', 'v1', 'v3', '--json');
      expect(json.code).toBe(1);
      expect(JSON.parse(json.out)).toMatchObject({
        reason: 'noToSnapshot',
        error: text.err,
        diagnostics: { version: 3 },
      });
    }
    // The older version still compares with the one beside it.
    expect((await ape('compare', 'C-012', 'v1', 'v2')).code).toBe(0);
  });

  it('refuses a recorded snapshot that was not finished, naming which version', {
    timeout: deadline,
  }, async () => {
    await editFixture();
    // A version recorded before the finished-report rule: a scene with no shots, recorded by hand.
    const record = JSON.parse(readFileSync(recordPath(), 'utf8'));
    record.versions.push(await snapshot(4, 'title', ['home'], false));
    await writeFile(recordPath(), JSON.stringify(record));
    commit();
    const first = await ape('compare', 'C-012', 'v4', 'v3', '--json');
    expect(JSON.parse(first.out)).toMatchObject({ ok: false, reason: 'noFromSnapshot' });
    const second = await ape('compare', 'C-012', 'v3', 'v4', '--json');
    expect(second.code).toBe(1);
    expect(JSON.parse(second.out)).toMatchObject({ ok: false, reason: 'noToSnapshot' });
    // The checkout's newest snapshot is that unfinished one, too.
    const checkout = await ape('compare', 'C-012', 'v3', '--json');
    expect(JSON.parse(checkout.out)).toMatchObject({ ok: false, reason: 'noCheckoutSnapshot' });
  });

  it('a malformed committed report blocks checkout selection even when readable snapshots exist', {
    timeout: deadline,
  }, async () => {
    await editFixture();
    expect((await ape('compare', 'C-012', 'v3', '--json')).code).toBe(0);
    const dir = join(state.root, 'prototype', 'snapshots', 'zzz-broken');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'report.json'), '{broken');
    await writeFile(join(dir, 'data.json'), '{}');
    commit();
    expect((await ape('compare', 'C-012', 'v1', 'v3', '--json')).code).toBe(0);
    for (const locale of ['en', 'es']) {
      vi.stubEnv('LANG', locale);
      vi.stubEnv('LC_ALL', locale);
      const sentence = commandT('ui.compare.noCheckoutSnapshot');
      const json = await ape('compare', 'C-012', 'v3', '--json');
      expect(json.code).toBe(1);
      expect(JSON.parse(json.out)).toMatchObject({
        ok: false,
        reason: 'noCheckoutSnapshot',
        error: sentence,
      });
      const text = await ape('compare', 'C-012', 'v3');
      expect(text.code).toBe(1);
      expect(text.err).toBe(sentence);
      expect
        .soft(text.err)
        .toContain(
          locale === 'en'
            ? 'could not select a usable snapshot from the checked-out commit'
            : 'no pudo seleccionar una captura utilizable del commit actual',
        );
      expect
        .soft(text.err)
        .toContain(
          locale === 'en'
            ? 'repair or remove it and commit the change before retrying'
            : 'repáralo o elimínalo y guarda el cambio en un commit antes de volver a comparar',
        );
      expect(text.err).not.toMatch(/[<>]/);
    }
  });

  it.each([
    { versions: ['v1', 'v3'], command: /^rev-parse --verify .*\^\{commit\}$/ },
    { versions: ['v1', 'v3'], command: /^ls-tree -r --name-only HEAD / },
    { versions: ['v1', 'v3'], command: /^show HEAD:\.\/prototype\/snapshots\// },
    { versions: ['v1'], command: /^rev-parse --short --verify / },
    { versions: ['v1'], command: /^ls-tree -r --name-only [0-9a-f]+ / },
  ])(
    'names an unreadable Git $command when comparing $versions',
    { timeout: deadline },
    async ({ versions, command }) => {
      const original = safeGit.hostGitBytes;
      const failRead = vi.fn((_timeout?: number) => {
        throw Object.assign(new Error('private Git failure'), { code: 'ETIMEDOUT' });
      });
      vi.spyOn(safeGit, 'hostGitBytes').mockImplementation((cwd, args, options) => {
        if (command.test(args.join(' '))) return failRead(options?.timeout);
        return original(cwd, args, options);
      });
      const result = await ape('compare', 'C-012', ...versions, '--json');
      expect(failRead).toHaveBeenCalledExactlyOnceWith(30_000);
      expect(result.code).toBe(1);
      expect(JSON.parse(result.out)).toMatchObject({
        ok: false,
        reason: 'noGit',
        error: commandT('ui.compare.noGit'),
      });
      expect(result.out).not.toContain('private Git failure');
    },
  );

  it('an unreadable record is unexpected: it names the command, never says to try again', {
    timeout: deadline,
  }, async () => {
    await editFixture();
    await writeFile(recordPath(), '{not json');
    for (const locale of ['en', 'es']) {
      vi.stubEnv('LC_ALL', locale);
      const json = await ape('compare', 'C-012', 'v1', '--json');
      expect(json.code).toBe(2);
      const sentence = commandT('ui.compare.unexpected');
      expect(JSON.parse(json.out)).toMatchObject({
        ok: false,
        reason: 'unexpected',
        error: sentence,
      });
      expect((await ape('compare', 'C-012', 'v1')).err).toBe(sentence);
      expect(sentence).toContain('pnpm ape prototype versions --json');
      expect(sentence).toContain('prototype/versions/');
      expect(sentence).not.toMatch(/try again|vuelve a intentar|[<>]/i);
    }
  });
});
