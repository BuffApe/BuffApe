import { execFile, execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultMergeTools, type MergeTools, mergeOne } from './commands/change-merge.ts';

const run = promisify(execFile);
const NL = '\n';
const sandboxes: string[] = [];
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const write = (root: string, name: string, text: string) => {
  mkdirSync(join(root, name, '..'), { recursive: true });
  writeFileSync(join(root, name), text);
};
const pnpmInstall = (cwd: string) =>
  execFileSync('pnpm', ['install', '--offline', '--ignore-scripts', '--no-frozen-lockfile'], {
    cwd,
    stdio: 'ignore',
    shell: true,
  });
const tools = (): MergeTools => ({
  git: async (cwd, args) =>
    (await run('git', args, { cwd, maxBuffer: 64 * 1024 * 1024 })).stdout.trim(),
  check: defaultMergeTools.check,
});
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}${NL}`;

/**
 * A product beside a `victim` folder and a `BuffCore` checkout, with its change worktree `wt`
 * beside it too (as `ape link` products have it, so a `link:../BuffCore/...` resolves alike).
 * `check` is the change's one done-when script; `manifest` main's package.json.
 */
function product(
  check: string,
  manifest: Record<string, unknown> = { name: 'prod', private: true, type: 'module' },
) {
  const sandbox = mkdtempSync(join(tmpdir(), 'buffcore-sp41-'));
  sandboxes.push(sandbox);
  write(sandbox, 'victim/keep.txt', `precious${NL}`);
  write(
    sandbox,
    'BuffCore/packages/core/package.json',
    json({ name: '@buffcore/core', version: '0.8.0', main: 'i.js' }),
  );
  write(sandbox, 'BuffCore/packages/core/i.js', `module.exports = {};${NL}`);
  const root = join(sandbox, 'prod');
  mkdirSync(root);
  git(root, 'init', '--quiet', '-b', 'main');
  git(root, 'config', 'user.name', 'Fixture');
  git(root, 'config', 'user.email', 'fixture@example.test');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'config', 'core.autocrlf', 'false');
  write(root, '.gitignore', `node_modules/${NL}.env${NL}`);
  write(root, 'buffcore.config.ts', `export default {};${NL}`);
  write(root, 'package.json', json(manifest));
  write(
    root,
    'src/app.ts',
    `export default { product: { name: 'Fixture', buffcore: '0.8.0', platforms: ['web'], locales: ['en'], features: [] }, modules: [] };${NL}`,
  );
  write(root, 'check.mjs', check);
  write(
    root,
    'plan/changes/C-001-first.md',
    [
      '---',
      'id: C-001',
      'title: First',
      'milestone: M1',
      'type: feature',
      'touches: {}',
      'doneWhen:',
      '  - node check.mjs',
      '---',
      'Fixture checks.',
      '',
    ].join(NL),
  );
  return { sandbox, root, tree: join(sandbox, 'wt') };
}
function branch(root: string, tree: string, change: (tree: string) => void) {
  git(root, 'add', '.');
  git(root, 'commit', '--quiet', '-m', 'main');
  git(root, 'worktree', 'add', '--quiet', '-b', 'change/C-001-first', tree);
  write(tree, 'feature.txt', `change${NL}`);
  change(tree);
  git(tree, 'add', '.');
  git(tree, 'commit', '--quiet', '-m', 'change');
  return git(root, 'rev-parse', 'main');
}
/** No temporary checkout is left: not in Git's list, not as a folder in `.git`. */
const nothingLeft = (root: string) => {
  expect(git(root, 'worktree', 'list', '--porcelain')).not.toContain('ape-merge-');
  expect(readdirSync(join(root, '.git')).filter((name) => name.startsWith('ape-merge-'))).toEqual(
    [],
  );
};
const survives = (sandbox: string) =>
  expect(readFileSync(join(sandbox, 'victim', 'keep.txt'), 'utf8')).toBe(`precious${NL}`);

afterEach(() => {
  for (const sandbox of sandboxes.splice(0)) rmSync(sandbox, { recursive: true, force: true });
});

describe('the merged commit’s install in the studio’s temporary checkout', () => {
  it('refuses a branch lockfile whose link leaves the checkout, in a fixed sentence; nothing outside changes', async () => {
    const { sandbox, root, tree } = product(`process.exit(0);${NL}`);
    write(
      root,
      'pnpm-lock.yaml',
      `lockfileVersion: '9.0'${NL}${NL}importers:${NL}${NL}  .: {}${NL}`,
    );
    const old = branch(root, tree, (wt) => {
      // From `<product>/.git/ape-merge-*`, three folders up is the folder that holds the victim.
      write(
        wt,
        'package.json',
        json({
          name: 'prod',
          private: true,
          type: 'module',
          dependencies: { vic: 'link:../../../victim' },
        }),
      );
      write(
        wt,
        'pnpm-lock.yaml',
        [
          "lockfileVersion: '9.0'",
          '',
          'importers:',
          '',
          '  .:',
          '    dependencies:',
          '      vic:',
          '        specifier: link:../../../victim',
          '        version: link:../../../victim',
          '',
        ].join(NL),
      );
    });
    const result = await mergeOne(root, 'C-001', tools());
    expect(result).toMatchObject({
      ok: false,
      reason: 'checks',
      failure: { kind: 'installRefused', name: 'link', tail: '' },
    });
    if (result.ok) throw new Error('merged');
    expect(result.detail).toContain("that main's lockfile does not link, so nothing was installed");
    expect(git(root, 'rev-parse', 'main')).toBe(old);
    survives(sandbox);
    nothingLeft(root);
  }, 170_000);

  it('removes a junction a check made in the merged checkout as itself: its target survives, a dangling one too', async () => {
    const check = [
      "import { mkdirSync, symlinkSync } from 'node:fs';",
      // Only in the merged checkout: what removal must never follow.
      "if (process.cwd().includes('ape-merge-')) {",
      "  mkdirSync('node_modules', { recursive: true });",
      `  symlinkSync(${JSON.stringify('VICTIM')}, 'node_modules/evil', 'junction');`,
      `  symlinkSync(${JSON.stringify('GONE')}, 'node_modules/dangling', 'junction');`,
      '}',
      '',
    ].join(NL);
    const { sandbox, root, tree } = product(check);
    write(
      root,
      'check.mjs',
      check
        .replace('VICTIM', join(sandbox, 'victim').replaceAll('\\', '/'))
        .replace('GONE', join(sandbox, 'gone').replaceAll('\\', '/')),
    );
    branch(root, tree, () => {});
    expect(await mergeOne(root, 'C-001', tools())).toMatchObject({ ok: true });
    survives(sandbox);
    nothingLeft(root);
  }, 170_000);
});

describe('a product linked to a BuffCore checkout (ape link)', () => {
  const linked = {
    name: 'prod',
    private: true,
    type: 'module',
    dependencies: { '@buffcore/core': '0.8.0' },
    // The field pnpm 9 reads (a newer pnpm no longer reads it): pin the version the repository uses.
    packageManager: 'pnpm@9.15.4',
    pnpm: { overrides: { '@buffcore/core': 'link:../BuffCore/packages/core' } },
  };
  /** The merged checkout's `@buffcore/core` must be main's link: BuffCore's own folder. */
  const check = (sandbox: string, extra = '') =>
    [
      "import { realpathSync } from 'node:fs';",
      // Native: a short Windows name and its long name are one folder.
      `const want = realpathSync.native(${JSON.stringify(join(sandbox, 'BuffCore', 'packages', 'core'))});`,
      "if (realpathSync.native('node_modules/@buffcore/core') !== want) process.exit(7);",
      extra,
      '',
    ].join(NL);

  it('merges a change that keeps main’s lockfile, and leaves no temporary checkout', async () => {
    const { sandbox, root, tree } = product(`process.exit(0);${NL}`, linked);
    pnpmInstall(root);
    const old = branch(root, tree, (wt) => pnpmInstall(wt));
    expect(await mergeOne(root, 'C-001', tools())).toMatchObject({ ok: true });
    expect(git(root, 'rev-parse', 'main')).not.toBe(old);
    nothingLeft(root);
    expect(existsSync(join(sandbox, 'BuffCore', 'packages', 'core', 'i.js'))).toBe(true);
  }, 170_000);

  it('installs a change that adds a package, with main’s links pointed at main’s BuffCore, and merges', async () => {
    const { sandbox, root, tree } = product(`process.exit(0);${NL}`, linked);
    pnpmInstall(root);
    const old = branch(root, tree, (wt) => {
      write(
        wt,
        'vendor/extra/package.json',
        json({ name: 'extra', version: '1.0.0', main: 'i.js' }),
      );
      write(wt, 'vendor/extra/i.js', `module.exports = {};${NL}`);
      write(
        wt,
        'package.json',
        json({ ...linked, dependencies: { ...linked.dependencies, extra: 'file:./vendor/extra' } }),
      );
      write(wt, 'check.mjs', check(sandbox, "await import('extra');"));
      pnpmInstall(wt);
    });
    const result = await mergeOne(root, 'C-001', tools());
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
    expect(git(root, 'rev-parse', 'main')).not.toBe(old);
    nothingLeft(root);
    // The junction was removed as itself: BuffCore's files are all still there.
    expect(readdirSync(join(sandbox, 'BuffCore', 'packages', 'core')).sort()).toEqual([
      'i.js',
      'package.json',
    ]);
  }, 240_000);
});

describe('a workspace whose app imports a sibling package, merged with main’s lockfile', () => {
  const workspace = { name: 'prod', private: true, type: 'module', packageManager: 'pnpm@9.15.4' };
  /** `apps/api` imports `@scope/modules`, a sibling that only `apps/api/node_modules` links. */
  const check = [
    "import { realpathSync } from 'node:fs';",
    "import { pathToFileURL } from 'node:url';",
    "const app = await import(pathToFileURL(realpathSync('apps/api/src/app.mjs')).href);",
    // The merged commit's code: the sibling that came with this change, not main's older copy.
    "if (app.default !== 'merged') process.exit(7);",
    "if (process.cwd().includes('ape-merge-')) {",
    "  const link = realpathSync.native('apps/api/node_modules/@scope/modules');",
    '  if (!link.startsWith(realpathSync.native(process.cwd()))) process.exit(8);',
    '}',
    '',
  ].join(NL);
  const scaffold = (root: string) => {
    write(root, 'pnpm-workspace.yaml', `packages:${NL}  - packages/*${NL}  - apps/*${NL}`);
    write(
      root,
      'packages/modules/package.json',
      json({ name: '@scope/modules', version: '1.0.0', type: 'module', main: 'i.js' }),
    );
    write(root, 'packages/modules/i.js', `export default 'main';${NL}`);
    write(
      root,
      'apps/api/package.json',
      json({
        name: 'api',
        version: '1.0.0',
        type: 'module',
        dependencies: { '@scope/modules': 'workspace:*' },
      }),
    );
    write(root, 'apps/api/src/app.mjs', `export { default } from '@scope/modules';${NL}`);
  };

  it('links main’s installed packages: the app finds the merged sibling, main and its links stay as they are', async () => {
    const { sandbox, root, tree } = product(check, workspace);
    scaffold(root);
    pnpmInstall(root);
    const before = readdirSync(join(root, 'apps', 'api', 'node_modules', '@scope'));
    const old = branch(root, tree, (wt) => {
      write(wt, 'packages/modules/i.js', `export default 'merged';${NL}`);
      pnpmInstall(wt);
    });
    const result = await mergeOne(root, 'C-001', tools());
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
    expect(git(root, 'rev-parse', 'main')).not.toBe(old);
    nothingLeft(root);
    survives(sandbox);
    // Removal took the links as themselves: main's sibling and its own links are untouched.
    expect(readFileSync(join(root, 'packages', 'modules', 'i.js'), 'utf8')).toContain('merged');
    expect(readdirSync(join(root, 'apps', 'api', 'node_modules', '@scope'))).toEqual(before);
  }, 240_000);
});
