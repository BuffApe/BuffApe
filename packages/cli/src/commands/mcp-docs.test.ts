import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { searchDocs } from './mcp-docs.ts';

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof fs>();
  return { ...actual, readFile: vi.fn(actual.readFile), readdir: vi.fn(actual.readdir) };
});
const actualFs = await vi.importActual<typeof fs>('node:fs/promises');

describe("ape mcp's search_docs", () => {
  let fixture: string;
  let product: string;

  const put = (path: string, text: string) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  const install = (name = 'cli', version = '0.8.12', workspace = product) => {
    const dir = join(workspace, 'node_modules', '@buffcore', name);
    put(join(dir, 'package.json'), JSON.stringify({ name: `@buffcore/${name}`, version }));
    return dir;
  };

  beforeEach(() => {
    vi.mocked(fs.readFile).mockImplementation(actualFs.readFile);
    vi.mocked(fs.readdir).mockImplementation(actualFs.readdir);
    fixture = mkdtempSync(join(tmpdir(), 'ape-docs-'));
    product = join(fixture, 'projects', 'product');
    put(join(product, 'pnpm-workspace.yaml'), '');
  });
  afterEach(() => {
    vi.resetAllMocks();
    rmSync(fixture, { recursive: true, force: true });
  });

  it('deduplicates canonical files, keeping the product path and label first', async () => {
    const cli = install();
    put(join(cli, 'docs', 'guide.md'), 'shared-marker guide');
    symlinkSync(join(cli, 'docs'), join(product, 'docs'), 'junction');
    expect(await searchDocs(product, 'shared-marker')).toBe(
      'docs/guide.md:1: [product] shared-marker guide',
    );
  });

  it.each(['EACCES', 'ERR_FS_FILE_TOO_LARGE'])('skips a file that fails with %s', async (code) => {
    const bad = join(product, 'docs', 'bad.md');
    put(bad, 'read-marker unavailable');
    put(join(product, 'docs', 'good.md'), 'read-marker readable');
    vi.mocked(fs.readFile).mockImplementation((path, options) =>
      String(path).endsWith('bad.md')
        ? Promise.reject(Object.assign(new Error(code), { code }))
        : actualFs.readFile(path, options),
    );
    expect(await searchDocs(product, 'read-marker')).toBe(
      'docs/good.md:1: [product] read-marker readable',
    );
  });

  it.each(['docs/blocked', '.claude/skills', 'node_modules/@buffcore/cli/docs'])(
    'skips an unreadable directory (%s) and keeps readable docs',
    async (dir) => {
      install();
      const bad = join(product, dir);
      put(join(bad, 'hidden', 'SKILL.md'), 'read-marker unavailable');
      put(join(product, 'docs', 'good.md'), 'read-marker readable');
      vi.mocked(fs.readdir).mockImplementation((path, options) =>
        String(path).replaceAll('\\', '/').endsWith(`/${dir}`)
          ? Promise.reject(Object.assign(new Error('unreadable'), { code: 'EACCES' }))
          : actualFs.readdir(path, options),
      );
      expect(await searchDocs(product, 'read-marker')).toBe(
        'docs/good.md:1: [product] read-marker readable',
      );
    },
  );

  it('keeps product docs when the installed package scope cannot be listed', async () => {
    install();
    put(join(product, 'docs', 'good.md'), 'read-marker readable');
    vi.mocked(fs.readdir).mockRejectedValueOnce(
      Object.assign(new Error('unreadable'), { code: 'EACCES' }),
    );
    expect(await searchDocs(product, 'read-marker')).toBe(
      'docs/good.md:1: [product] read-marker readable',
    );
  });

  it('skips files over 2 MiB before reading them', async () => {
    const large = join(product, 'docs', 'large.md');
    put(large, 'read-marker oversized'.padEnd(2 * 1024 * 1024 + 1, 'x'));
    put(join(product, 'docs', 'good.md'), 'read-marker readable');
    const read = vi.mocked(fs.readFile);
    const result = await searchDocs(product, 'read-marker');
    expect(read.mock.calls.some(([path]) => String(path).endsWith('large.md'))).toBe(false);
    expect(result).toBe('docs/good.md:1: [product] read-marker readable');
  });

  it('labels product docs and skills, with their relative path and line number', async () => {
    put(join(product, 'docs', 'guides', 'start.md'), '# Guide\n  Searchable product docs  \n');
    put(join(product, '.claude', 'skills', 'start', 'SKILL.md'), 'Searchable product skill');
    expect((await searchDocs(product, 'SEARCHABLE')).split('\n')).toEqual([
      'docs/guides/start.md:2: [product] Searchable product docs',
      '.claude/skills/start/SKILL.md:1: [product] Searchable product skill',
    ]);
  });

  it('never searches a sibling checkout or grandparent docs', async () => {
    put(join(product, '..', 'BuffCore', 'docs', 'guide.md'), 'outside-marker sibling checkout');
    put(join(fixture, 'docs', 'guide.md'), 'outside-marker grandparent docs');
    put(join(product, 'docs', 'guide.md'), 'outside-marker product docs');
    expect(await searchDocs(product, 'outside-marker')).toBe(
      'docs/guide.md:1: [product] outside-marker product docs',
    );
    expect(await searchDocs(product, 'sibling checkout')).toBe('No matches.');
    expect(await searchDocs(product, 'grandparent docs')).toBe('No matches.');
  });

  it('labels installed package Markdown with each installed name and version', async () => {
    const cli = install();
    const modules = install('modules', '0.8.10');
    put(join(cli, 'docs', 'guide.md'), 'release-marker guide');
    put(join(cli, 'skills', 'start', 'SKILL.md'), 'release-marker skill');
    put(join(cli, 'CHANGELOG.md'), 'release-marker upgrade notes');
    put(join(modules, 'README.md'), 'release-marker module');
    expect((await searchDocs(product, 'release-marker')).split('\n')).toEqual(
      expect.arrayContaining([
        'node_modules/@buffcore/cli/docs/guide.md:1: [@buffcore/cli@0.8.12] release-marker guide',
        'node_modules/@buffcore/cli/skills/start/SKILL.md:1: [@buffcore/cli@0.8.12] release-marker skill',
        'node_modules/@buffcore/cli/CHANGELOG.md:1: [@buffcore/cli@0.8.12] release-marker upgrade notes',
        'node_modules/@buffcore/modules/README.md:1: [@buffcore/modules@0.8.10] release-marker module',
      ]),
    );
  });

  it.each(['apps/api', 'packages/shared'])(
    'searches installed package docs in %s with the release label',
    async (workspace) => {
      const dir = install('server', '0.8.12', join(product, workspace));
      put(join(dir, 'docs', 'guide.md'), 'workspace-marker server guide');
      expect(await searchDocs(join(product, workspace), 'workspace-marker')).toBe(
        `${workspace}/node_modules/@buffcore/server/docs/guide.md:1: [@buffcore/server@0.8.12] workspace-marker server guide`,
      );
    },
  );

  it('searches the same package and version only once across two apps', async () => {
    for (const app of ['api', 'worker']) {
      const dir = install('server', '0.8.12', join(product, 'apps', app));
      put(join(dir, 'README.md'), 'duplicate-marker server guide');
    }
    expect((await searchDocs(product, 'duplicate-marker')).split('\n')).toEqual([
      'apps/api/node_modules/@buffcore/server/README.md:1: [@buffcore/server@0.8.12] duplicate-marker server guide',
    ]);
  });

  it('keeps the root install first and searches a different workspace version too', async () => {
    for (const [workspace, version] of [
      [product, '0.8.11'],
      [join(product, 'apps', 'api'), '0.8.12'],
      [join(product, 'packages', 'shared'), '0.8.11'],
    ]) {
      put(join(install('server', version, workspace), 'README.md'), 'version-marker guide');
    }
    expect((await searchDocs(product, 'version-marker')).split('\n')).toEqual([
      'node_modules/@buffcore/server/README.md:1: [@buffcore/server@0.8.11] version-marker guide',
      'apps/api/node_modules/@buffcore/server/README.md:1: [@buffcore/server@0.8.12] version-marker guide',
    ]);
  });

  it.each([
    'apps',
    'apps/linked',
    'packages/linked/node_modules/@buffcore',
    'apps/api/node_modules/@buffcore/cli',
  ])('ignores workspace links outside the product (%s)', async (link) => {
    const outside = join(fixture, 'outside');
    for (const at of ['', 'api/node_modules/@buffcore/cli', 'node_modules/@buffcore/cli', 'cli']) {
      put(
        join(outside, at, 'package.json'),
        JSON.stringify({ name: '@buffcore/cli', version: '9.0.0' }),
      );
      put(join(outside, at, 'README.md'), 'link-marker outside');
    }
    mkdirSync(dirname(join(product, link)), { recursive: true });
    symlinkSync(outside, join(product, link), 'junction');
    put(
      join(install('server', '0.8.12', join(product, 'packages', 'safe')), 'README.md'),
      'link-marker inside',
    );
    expect(await searchDocs(product, 'link-marker')).toBe(
      'packages/safe/node_modules/@buffcore/server/README.md:1: [@buffcore/server@0.8.12] link-marker inside',
    );
  });

  it('finds skills without a docs folder and labels BuffCore itself as product', async () => {
    const repo = join(fixture, 'BuffCore');
    put(join(repo, '.git'), '');
    put(join(repo, '.claude', 'skills', 'start', 'SKILL.md'), 'snapshot it');
    expect(await searchDocs(repo, 'snapshot')).toBe(
      '.claude/skills/start/SKILL.md:1: [product] snapshot it',
    );
  });

  it('keeps product hits first and caps matching lines across sources', async () => {
    put(join(product, 'docs', 'guide.md'), 'needle first\nneedle second\nneedle third');
    put(join(install(), 'README.md'), 'needle release');
    expect((await searchDocs(product, 'needle', 2)).split('\n')).toEqual([
      'docs/guide.md:1: [product] needle first',
      'docs/guide.md:2: [product] needle second',
    ]);
    expect((await searchDocs(product, 'needle', 4)).split('\n')).toHaveLength(4);
    expect(await searchDocs(product, 'absent')).toBe('No matches.');
  });

  it('ignores other scopes, nested dependencies and packages without usable metadata', async () => {
    put(join(product, 'node_modules', '@other', 'cli', 'docs', 'guide.md'), 'excluded marker');
    const cli = install();
    put(join(cli, 'README.md'), 'included marker');
    put(join(cli, 'node_modules', 'dependency', 'docs', 'guide.md'), 'excluded marker');
    put(
      join(product, 'node_modules', '@buffcore', 'missing', 'docs', 'guide.md'),
      'excluded marker',
    );
    put(join(install('invalid'), 'package.json'), '{');
    put(join(install('unnamed'), 'package.json'), JSON.stringify({ version: '0.8.12' }));
    put(
      join(install('unversioned'), 'package.json'),
      JSON.stringify({ name: '@buffcore/unversioned' }),
    );
    for (const name of ['invalid', 'unnamed', 'unversioned'])
      put(join(product, 'node_modules', '@buffcore', name, 'docs', 'guide.md'), 'excluded marker');
    expect(await searchDocs(product, 'marker')).toBe(
      'node_modules/@buffcore/cli/README.md:1: [@buffcore/cli@0.8.12] included marker',
    );
  });

  it('does not follow package or documentation links outside the product', async () => {
    const outside = join(fixture, 'outside');
    put(join(outside, 'package.json'), JSON.stringify({ name: '@buffcore/cli', version: '9.0.0' }));
    put(join(outside, 'docs', 'guide.md'), 'linked-marker outside');
    mkdirSync(join(product, 'node_modules', '@buffcore'), { recursive: true });
    symlinkSync(outside, join(product, 'node_modules', '@buffcore', 'cli'), 'junction');
    symlinkSync(join(outside, 'docs'), join(product, 'docs'), 'junction');
    expect(await searchDocs(product, 'linked-marker')).toBe('No matches.');
  });

  it('reads pnpm package links within the product node_modules', async () => {
    const stored = join(
      product,
      'node_modules',
      '.pnpm',
      'cli',
      'node_modules',
      '@buffcore',
      'cli',
    );
    put(join(stored, 'package.json'), JSON.stringify({ name: '@buffcore/cli', version: '0.8.12' }));
    put(join(stored, 'skills', 'start', 'SKILL.md'), 'pnpm-marker skill');
    mkdirSync(join(product, 'node_modules', '@buffcore'), { recursive: true });
    symlinkSync(stored, join(product, 'node_modules', '@buffcore', 'cli'), 'junction');
    expect(await searchDocs(product, 'pnpm-marker')).toBe(
      'node_modules/@buffcore/cli/skills/start/SKILL.md:1: [@buffcore/cli@0.8.12] pnpm-marker skill',
    );
  });
});
