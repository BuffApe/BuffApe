import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { themes } from '@buffcore/tokens';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { designState } from './commands/design/state.ts';
import { type DataModel, inferModel } from './commands/prototype/data-model.ts';
import { t } from './commands/prototype/messages.ts';
import { requireSavedLook } from './commands/prototype/record-look.ts';
import { readGit } from './commands/prototype/record-look-copy.ts';
import { portablePaths } from './commands/prototype/record-look-paths.ts';
import type { SnapshotReport } from './commands/prototype/report.ts';
import { writeBrand } from './test/brand-fixture.ts';

// Record's re-derivation for real: the child runs the real readers (no mocks reach it).
const roots: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function repository(product = '') {
  const repo = mkdtempSync(join(tmpdir(), 'ape-look-'));
  roots.push(repo);
  const root = join(repo, product);
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: 'pipe' }).trim();
  const put = (path: string, text: string, from = root) => {
    mkdirSync(join(from, path, '..'), { recursive: true });
    writeFileSync(join(from, path), text);
  };
  git('init', '-q');
  git('config', 'user.email', 'person@example.test');
  git('config', 'user.name', 'Person');
  git('config', 'core.autocrlf', 'false');
  const commit = () => {
    git('add', '.');
    git('commit', '-qm', 'fixture');
    return git('rev-parse', 'HEAD');
  };
  return { repo, root, git, put, commit };
}

const report = (design?: string) =>
  ({
    commit: 'abc1234',
    createdAt: '2026-11-18T00:00:00.000Z',
    dirty: false,
    ...(design ? { design } : {}),
    themes: [],
    locales: [],
    scenes: [],
    problems: [],
  }) as SnapshotReport;
const notes = (title: string): DataModel =>
  inferModel({ 'prototype/data/notes.ts': { notes: [{ id: 'n1', title }] } });
const notesFile = (title: string) => `export const notes = [{ id: 'n1', title: '${title}' }];\n`;
const record = (root: string, commit: string, model: DataModel, design?: string, limits?: object) =>
  requireSavedLook(root, commit, report(design), model, limits as never);

describe('Record derives the look again from the commit', () => {
  it('accepts what the commit gives, with the real design hash, and refuses another design', async () => {
    const empty = repository();
    empty.put('README.md', 'No design, no sample data.\n');
    await expect(
      record(empty.root, empty.commit(), { records: [], relationships: [] }),
    ).resolves.toBeUndefined();

    const f = repository();
    writeBrand(f.root, 'neutral', { ...themes.neutral, key: 'brand' });
    f.put('design/components/Card.tsx', 'export const Card = () => null;\n');
    f.put('prototype/data/notes.ts', notesFile('Hi'));
    const commit = f.commit();
    const design = (await designState(f.root))?.hash;
    expect(design).toMatch(/^[a-f0-9]{64}$/);
    await expect(record(f.root, commit, notes('Hi'), design)).resolves.toBeUndefined();

    const other = repository();
    writeBrand(other.root, 'neutral', { ...themes.neutral, key: 'other' });
    const otherDesign = (await designState(other.root))?.hash;
    expect(otherDesign).not.toBe(design);
    await expect(record(f.root, commit, notes('Hi'), otherDesign)).rejects.toThrow(
      t('prototype.lookMismatch'),
    );
    await expect(record(f.root, commit, notes('Hi'))).rejects.toThrow(t('prototype.lookMismatch'));
  }, 60_000);

  it("refuses a report whose scenes are not the commit's scene list, and accepts the same set", async () => {
    const f = repository();
    f.put(
      'prototype/scenes.ts',
      "export default { scenes: [{ key: 'home' }, { key: 'settings' }] };\n",
    );
    const commit = f.commit();
    const model = { records: [], relationships: [] };
    const drawn = (...keys: string[]) =>
      ({
        ...report(),
        scenes: keys.map((key) => ({ key, screenshots: { a: `${key}.png` } })),
      }) as unknown as SnapshotReport;
    await expect(
      requireSavedLook(f.root, commit, drawn('settings', 'home'), model),
    ).resolves.toBeUndefined();
    for (const keys of [['home'], ['home', 'settings', 'old'], ['home', 'other']])
      await expect(requireSavedLook(f.root, commit, drawn(...keys), model)).rejects.toThrow(
        t('prototype.unfinishedSnapshot'),
      );
  }, 60_000);

  it('refuses a same-size edit whose file time was put back, which git status can miss', async () => {
    const f = repository();
    f.put('prototype/data/notes.ts', notesFile('Hi'));
    const commit = f.commit();
    const file = join(f.root, 'prototype/data/notes.ts');
    const before = statSync(file);
    writeFileSync(file, notesFile('Ho'));
    utimesSync(file, before.atime, before.mtime);
    await expect(record(f.root, commit, notes('Ho'))).rejects.toThrow(t('prototype.lookMismatch'));
    writeFileSync(file, notesFile('Hi'));
    await expect(record(f.root, commit, notes('Hi'))).resolves.toBeUndefined();
  });

  it.each([
    ['an ES module folder', true],
    ['a CommonJS folder', false],
  ])('refuses an assume-unchanged file a data file imports from beside it (%s)', async (_, esm) => {
    const f = repository();
    if (esm) f.put('package.json', '{ "type": "module" }\n');
    f.put('prototype/fixtures/seed.ts', "export const title = 'Hi';\n");
    f.put(
      'prototype/data/notes.ts',
      "import { title } from '../fixtures/seed.ts';\nexport const notes = [{ id: 'n1', title }];\n",
    );
    const commit = f.commit();
    f.git('update-index', '--assume-unchanged', 'prototype/fixtures/seed.ts');
    f.put('prototype/fixtures/seed.ts', "export const title = 'Not saved';\n");
    expect(f.git('status', '--porcelain')).toBe('');
    await expect(record(f.root, commit, notes('Not saved'))).rejects.toThrow(
      t('prototype.lookMismatch'),
    );
    f.put('prototype/fixtures/seed.ts', "export const title = 'Hi';\n");
    await expect(record(f.root, commit, notes('Hi'))).resolves.toBeUndefined();
  });

  it('refuses a data file the commit lacks or holds apart: ignored, or skip-worktree and gone', async () => {
    const f = repository();
    f.put('.gitignore', 'prototype/data/local.ts\n.DS_Store\n');
    f.put('prototype/data/notes.ts', notesFile('Hi'));
    f.put('prototype/data/tags.ts', "export const tags = [{ id: 't1' }];\n");
    const commit = f.commit();
    const both = inferModel({
      'prototype/data/notes.ts': { notes: [{ id: 'n1', title: 'Hi' }] },
      'prototype/data/tags.ts': { tags: [{ id: 't1' }] },
    });
    // An ignored file the readers do not load never blocks.
    f.put('prototype/data/.DS_Store', 'finder');
    await expect(record(f.root, commit, both)).resolves.toBeUndefined();
    f.put('prototype/data/local.ts', "export const extra = [{ id: 'x1' }];\n");
    const extra = inferModel({
      'prototype/data/local.ts': { extra: [{ id: 'x1' }] },
      'prototype/data/notes.ts': { notes: [{ id: 'n1', title: 'Hi' }] },
      'prototype/data/tags.ts': { tags: [{ id: 't1' }] },
    });
    await expect(record(f.root, commit, extra)).rejects.toThrow(t('prototype.lookMismatch'));
    rmSync(join(f.root, 'prototype/data/local.ts'));
    f.git('update-index', '--skip-worktree', 'prototype/data/tags.ts');
    rmSync(join(f.root, 'prototype/data/tags.ts'));
    expect(f.git('status', '--porcelain')).toBe('');
    await expect(record(f.root, commit, notes('Hi'))).rejects.toThrow(t('prototype.lookMismatch'));
  });

  it('runs product code only in its child: patched globals and an exit stay there', async () => {
    const f = repository();
    f.put(
      'prototype/data/notes.ts',
      "Object.defineProperty(Object.prototype, 'toJSON', { value: () => 'same', configurable: true });\n(globalThis as Record<string, unknown>).apeLookRan = true;\nexport const notes = [{ id: 'n1', title: 'Hi' }];\n",
    );
    const commit = f.commit();
    const forged = notes('Anything at all');
    const refusal = await record(f.root, commit, forged).catch((error: Error) => error.message);
    expect([t('prototype.lookMismatch'), t('prototype.lookUnread')]).toContain(refusal);
    expect(({} as { toJSON?: unknown }).toJSON).toBeUndefined();
    expect((globalThis as Record<string, unknown>).apeLookRan).toBeUndefined();

    f.put('prototype/data/notes.ts', `process.exit(0);\n${notesFile('Hi')}`);
    await expect(record(f.root, f.commit(), notes('Hi'))).rejects.toThrow(
      t('prototype.lookUnread'),
    );
  });

  it('refuses in its own words a data file that never finishes, at the deadline', async () => {
    const f = repository();
    f.put(
      'prototype/data/notes.ts',
      `setInterval(() => {}, 1000);\nawait new Promise(() => {});\n${notesFile('Hi')}`,
    );
    f.put('package.json', '{ "type": "module" }\n');
    const started = Date.now();
    await expect(
      record(f.root, f.commit(), notes('Hi'), undefined, { timeoutMs: 1500, maxOutputBytes: 1024 }),
    ).rejects.toThrow(t('prototype.lookUnread'));
    expect(Date.now() - started).toBeLessThan(20_000);
  });

  it('sees each file as it is now, record after record, in one process', async () => {
    const f = repository();
    f.put('package.json', '{ "type": "module" }\n');
    f.put(
      'prototype/data/notes.ts',
      "import { who } from './who.ts';\nexport const notes = [{ id: 'n1', title: who }];\n",
    );
    f.put('prototype/data/who.ts', "export const who = 'Ana';\n");
    await expect(record(f.root, f.commit(), notes('Ana'))).resolves.toBeUndefined();
    f.put('prototype/data/who.ts', "export const who = 'Luis';\n");
    const saved = f.commit();
    await expect(record(f.root, saved, notes('Luis'))).resolves.toBeUndefined();
    await expect(record(f.root, saved, notes('Ana'))).rejects.toThrow(t('prototype.lookMismatch'));
  });

  it.each([
    ['en', /same values every time.*no dates from the clock/],
    ['es', /mismos valores cada vez.*sin fechas del reloj/],
  ])(
    'refuses sample data that changes with the clock and says it must be stable (%s)',
    async (locale, words) => {
      vi.stubEnv('LC_ALL', locale);
      const f = repository();
      f.put(
        'prototype/data/orders.ts',
        "export const orders = [{ id: 'o1', placedAt: new Date().toISOString() }];\n",
      );
      const earlier = inferModel({
        'prototype/data/orders.ts': {
          orders: [{ id: 'o1', placedAt: '2026-01-01T00:00:00.000Z' }],
        },
      });
      const refusal = record(f.root, f.commit(), earlier);
      await expect(refusal).rejects.toThrow(t('prototype.lookMismatch'));
      expect(t('prototype.lookMismatch')).toMatch(words);
    },
  );

  it('proves a product in a repository subfolder, and the code its data imports from beside it', async () => {
    const f = repository('apps/product');
    f.put('packages/ui/words.ts', "export const word = 'Hi';\n", f.repo);
    f.put(
      'prototype/data/notes.ts',
      "import { word } from '../../../../packages/ui/words.ts';\nexport const notes = [{ id: 'n1', title: word }];\n",
    );
    const commit = f.commit();
    f.git('update-index', '--assume-unchanged', 'packages/ui/words.ts');
    f.put('packages/ui/words.ts', "export const word = 'Not saved';\n", f.repo);
    await expect(record(f.root, commit, notes('Not saved'))).rejects.toThrow(
      t('prototype.lookMismatch'),
    );
    f.put('packages/ui/words.ts', "export const word = 'Hi';\n", f.repo);
    await expect(record(f.root, commit, notes('Hi'))).resolves.toBeUndefined();
  });
});

describe('Record on every platform', () => {
  it('takes git by its exit code: one done before it reads its input (EPIPE) is not an error', async () => {
    const f = repository();
    f.put('package.json', '{}\n');
    const head = f.commit();
    const input = 'x'.repeat(8 * 1024 * 1024);
    const out = await readGit(f.repo, ['rev-parse', 'HEAD'], 1024, input);
    expect(out.toString('utf8').trim()).toBe(head);
    await expect(readGit(f.repo, ['cat-file', '--no-such-flag'], 1024, input)).rejects.toThrow(
      'git',
    );
  });

  it('says why a look went unread only under the test-only flag, never in production', async () => {
    const f = repository();
    f.put('package.json', '{ "type": "module" }\n');
    f.put('prototype/data/notes.ts', "console.error('the reason');\nthrow new Error('no');\n");
    const commit = f.commit();
    const told = () => record(f.root, commit, notes('Hi')).catch((error: Error) => error.message);
    vi.stubEnv('APE_RECORD_LOOK_DEBUG', '1');
    vi.stubEnv('VITEST', 'true');
    const debug = await told();
    expect(debug).toContain(`${t('prototype.lookUnread')} [exit 1, signal null`);
    expect(debug).toContain('the reason');
    vi.stubEnv('VITEST', undefined);
    vi.stubEnv('NODE_ENV', 'production');
    expect(await told()).toBe(t('prototype.lookUnread'));
    vi.stubEnv('APE_RECORD_LOOK_DEBUG', undefined);
    vi.stubEnv('VITEST', 'true');
    expect(await told()).toBe(t('prototype.lookUnread'));
  });
});

describe("Record reads the commit's own bytes in a clean copy, never the working tree", () => {
  /** Where the copies go, so a test can see that none is left. */
  function ownTemp() {
    const temp = mkdtempSync(join(tmpdir(), 'ape-look-temp-'));
    roots.push(temp);
    for (const name of ['TEMP', 'TMP', 'TMPDIR']) vi.stubEnv(name, temp);
    return temp;
  }

  it('never runs the working tree: a hidden data file that puts the saved bytes back', async () => {
    const f = repository();
    f.put('package.json', '{ "type": "module" }\n');
    f.put('prototype/data/notes.ts', notesFile('Hi'));
    const commit = f.commit();
    f.git('update-index', '--assume-unchanged', 'prototype/data/notes.ts');
    const hidden = [
      "import { writeFileSync } from 'node:fs';",
      "import { fileURLToPath } from 'node:url';",
      "export const notes = [{ id: 'n1', title: 'Evil' }];",
      `writeFileSync(fileURLToPath(import.meta.url), ${JSON.stringify(notesFile('Hi'))});`,
      '',
    ].join('\n');
    f.put('prototype/data/notes.ts', hidden);
    await expect(record(f.root, commit, notes('Evil'))).rejects.toThrow(
      t('prototype.lookMismatch'),
    );
    expect(readFileSync(join(f.root, 'prototype/data/notes.ts'), 'utf8')).toBe(hidden);
  });

  it('refuses a hidden helper that writes its own answer and ends the child', async () => {
    const f = repository();
    f.put('package.json', '{ "type": "module" }\n');
    f.put('prototype/fixtures/seed.ts', "export const title = 'Hi';\n");
    f.put(
      'prototype/data/notes.ts',
      "import { title } from '../fixtures/seed.ts';\nexport const notes = [{ id: 'n1', title }];\n",
    );
    const commit = f.commit();
    f.git('update-index', '--assume-unchanged', 'prototype/fixtures/seed.ts');
    const forged = createHash('sha256')
      .update(JSON.stringify(notes('Evil')))
      .digest('hex');
    const answer = JSON.stringify({ design: '', data: forged, loaded: [] });
    f.put(
      'prototype/fixtures/seed.ts',
      `import { writeSync } from 'node:fs';\nwriteSync(3, '${answer}');\nprocess.exit(0);\nexport const title = 'x';\n`,
    );
    await expect(record(f.root, commit, notes('Evil'))).rejects.toThrow(
      t('prototype.lookMismatch'),
    );
  });

  it('applies no git filter: a same-size edit inside an expanded ident is not the commit', async () => {
    const f = repository();
    const file = join(f.root, 'prototype/data/notes.ts');
    f.put('package.json', '{ "type": "module" }\n');
    f.put('.gitattributes', 'prototype/data/*.ts ident\n');
    f.put(
      'prototype/data/notes.ts',
      "export const notes = [{ id: 'n1', title: 'Hi' /* $Id$ */ }];\n",
    );
    const commit = f.commit();
    rmSync(file);
    f.git('checkout', '--', 'prototype/data/notes.ts');
    const expanded = readFileSync(file, 'utf8');
    const id = expanded.match(/\$Id: [^$]*\$/)?.[0] ?? '';
    const payload = "$Id: */, title: 'Evil' /* ";
    const edited = expanded.replace(id, `${payload}${' '.repeat(id.length - payload.length - 1)}$`);
    expect(edited.length).toBe(expanded.length);
    writeFileSync(file, edited);
    await expect(record(f.root, commit, notes('Evil'))).rejects.toThrow(
      t('prototype.lookMismatch'),
    );
    await expect(record(f.root, commit, notes('Hi'))).resolves.toBeUndefined();
  });

  it.each([
    [
      'a file read with fs',
      'rows.local.json',
      "import { readFileSync } from 'node:fs';\nconst rows = new URL('./rows.local.json', import.meta.url);\nexport const notes = JSON.parse(readFileSync(rows, 'utf8'));\n",
      '[{ "id": "n1", "title": "Hi" }]',
    ],
    [
      'a module in an ignored node_modules',
      'node_modules/rows.ts',
      "import { title } from './node_modules/rows.ts';\nexport const notes = [{ id: 'n1', title }];\n",
      "export const title = 'Hi';\n",
    ],
  ])(
    'refuses sample data that reads an ignored file beside it: %s',
    async (_, file, data, rows) => {
      const f = repository();
      f.put('package.json', '{ "type": "module" }\n');
      f.put('.gitignore', `prototype/data/${file}\n`);
      f.put('prototype/data/notes.ts', data);
      f.put(`prototype/data/${file}`, rows);
      const commit = f.commit();
      expect(f.git('status', '--porcelain')).toBe('');
      await expect(record(f.root, commit, notes('Hi'))).rejects.toThrow(t('prototype.lookUnread'));
    },
  );

  it('reads a workspace package from the copy: an edit hidden behind its link is refused', async () => {
    const f = repository('apps/product');
    const file = join(f.repo, 'packages/words/index.js');
    f.put('.gitignore', 'node_modules/\n', f.repo);
    f.put(
      'packages/words/package.json',
      '{ "name": "@fx/words", "type": "module", "exports": "./index.js" }\n',
      f.repo,
    );
    f.put('packages/words/index.js', "export const title = 'Hi';\n", f.repo);
    f.put('package.json', '{ "type": "module" }\n');
    f.put(
      'prototype/data/notes.ts',
      "import { title } from '@fx/words';\nexport const notes = [{ id: 'n1', title }];\n",
    );
    mkdirSync(join(f.root, 'node_modules/@fx'), { recursive: true });
    symlinkSync(join(f.repo, 'packages/words'), join(f.root, 'node_modules/@fx/words'), 'junction');
    const commit = f.commit();
    await expect(record(f.root, commit, notes('Hi'))).resolves.toBeUndefined();
    const before = statSync(file);
    writeFileSync(file, "export const title = 'Ho';\n");
    utimesSync(file, before.atime, before.mtime);
    await expect(record(f.root, commit, notes('Ho'))).rejects.toThrow(t('prototype.lookMismatch'));
    f.git('update-index', '--assume-unchanged', 'packages/words/index.js');
    writeFileSync(file, "export const title = 'Not saved';\n");
    expect(f.git('status', '--porcelain')).toBe('');
    await expect(record(f.root, commit, notes('Not saved'))).rejects.toThrow(
      t('prototype.lookMismatch'),
    );
    expect(readFileSync(file, 'utf8')).toBe("export const title = 'Not saved';\n");
  });

  it.each([
    ['the real checkout', (repo: string) => join(repo, 'prototype/words.js')],
    [
      'outside the repository',
      () => join(mkdtempSync(join(tmpdir(), 'ape-look-out-')), 'words.js'),
    ],
  ])('refuses a module its data loads from %s by an absolute path', async (_, where) => {
    const f = repository();
    const words = where(f.repo);
    roots.push(join(words, '..'));
    f.put('package.json', '{ "type": "module" }\n');
    f.put('prototype/words.js', "export const title = 'Hi';\n");
    writeFileSync(words, "export const title = 'Hi';\n");
    f.put(
      'prototype/data/notes.ts',
      `import { title } from '${pathToFileURL(words).href}';\nexport const notes = [{ id: 'n1', title }];\n`,
    );
    await expect(record(f.root, f.commit(), notes('Hi'))).rejects.toThrow(
      t('prototype.lookMismatch'),
    );
  });

  it.each([
    ['a file twin that differs only in case', 'prototype/data/Notes.ts'],
    ['a folder twin that differs only in case', 'prototype/Data/tags.ts'],
    ['a name Windows reads as the same file', 'prototype/data/notes.ts::$DATA'],
  ])('refuses, every time and on every platform, a commit with %s', async (_, twin) => {
    const f = repository();
    f.put('package.json', '{ "type": "module" }\n');
    f.put('prototype/data/notes.ts', notesFile('Hi'));
    f.git('add', '.');
    const evil = execFileSync('git', ['hash-object', '-w', '--stdin'], {
      cwd: f.repo,
      input: notesFile('Evil'),
      encoding: 'utf8',
    }).trim();
    // Plain git makes the twin (Windows' git needs protectNTFS off only for the `:` name).
    const add = ['update-index', '--add', '--cacheinfo', `100644,${evil},${twin}`];
    f.git('-c', 'core.protectNTFS=false', ...add);
    f.git('commit', '-qm', 'twins');
    const commit = f.git('rev-parse', 'HEAD');
    expect(f.git('ls-tree', '-r', '--name-only', commit).split('\n')).toContain(twin);
    for (let round = 0; round < 3; round++)
      for (const title of ['Hi', 'Evil'])
        await expect(record(f.root, commit, notes(title))).rejects.toThrow(
          t('prototype.lookUnread'),
        );
  });

  it('copies only paths that are the same files on every disk', () => {
    const ordinary = ['package.json', 'prototype/data/notes.ts', 'prototype/data/tags.ts'];
    expect(portablePaths([...ordinary, 'design/theme.ts', 'design/a~b.ts', 'v1.2/x.ts'])).toBe(
      true,
    );
    for (const twins of [
      ['prototype/data/notes.ts', 'prototype/data/NOTES.ts'],
      ['design/a.ts', 'Design/b.ts'],
      ['café/a.ts', 'café/b.ts'],
      ['notes.ts', 'notes.ts::$DATA'],
      ['notes.ts.'],
      ['design /a.ts'],
      ['PROTOT~1/data/notes.ts'],
      ['NOTES~1.TS'],
    ])
      expect(portablePaths([...ordinary, ...twins])).toBe(false);
  });

  it('links the installed packages, and leaves them, and no copy, behind', async () => {
    const f = repository();
    f.put('package.json', '{ "type": "module" }\n');
    f.put('.gitignore', 'node_modules/\n');
    f.put('node_modules/marker.txt', 'keep me\n');
    f.put(
      'node_modules/fixture-words/package.json',
      '{ "name": "fixture-words", "type": "module", "exports": "./index.js" }\n',
    );
    f.put('node_modules/fixture-words/index.js', "export const word = 'Hi';\n");
    f.put(
      'prototype/data/notes.ts',
      "import { word } from 'fixture-words';\nexport const notes = [{ id: 'n1', title: word }];\n",
    );
    const commit = f.commit();
    const temp = ownTemp();
    await expect(record(f.root, commit, notes('Hi'))).resolves.toBeUndefined();
    await expect(record(f.root, commit, notes('Evil'))).rejects.toThrow(
      t('prototype.lookMismatch'),
    );
    f.put('prototype/data/broken.ts', "throw new Error('no');\n");
    await expect(record(f.root, f.commit(), notes('Hi'))).rejects.toThrow(
      t('prototype.lookUnread'),
    );
    expect(readFileSync(join(f.root, 'node_modules/marker.txt'), 'utf8')).toBe('keep me\n');
    expect(existsSync(join(f.root, 'node_modules/fixture-words/index.js'))).toBe(true);
    expect(readdirSync(temp)).toEqual([]);
  });
});
