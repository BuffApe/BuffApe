import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PrototypeVersion } from '@buffcore/contracts/approvals';
import { afterAll, describe, expect, it } from 'vitest';
import { changedNames, outsideRecords } from './commands/prototype/record-paths.ts';
import { snapshotSourceCommit } from './commands/prototype/review-snapshot.ts';
import { snapshotDifferences } from './commands/ui/approve-evidence.ts';

const records = [
  'prototype/snapshots/abc1234/report.json',
  'prototype/versions/C-001.json',
  'plan/changes/C-001-first.md',
  'design/approval.json',
  'plan/approvals.md',
];
const others = [
  'prototype/snapshots-x/report.json',
  'prototype/versions-x/C-001.json',
  'plan/changes-x/C-001.md',
  'plan/approvals.md.bak',
  'design/approval.json5',
  'design/approval.json/inner.json',
  'prototype/snapshots',
  'source.ts',
  'pnpm-lock.yaml',
  'data/seed.json',
];

describe('outsideRecords: the one rule Record and Approve share', () => {
  it.each(['', 'products/notes/'])('names exactly the non-records, in prefix "%s"', (prefix) => {
    const named = (list: string[]) => list.map((name) => `${prefix}${name}`);
    expect(outsideRecords(named(records), prefix)).toEqual([]);
    expect(outsideRecords(named(others), prefix)).toEqual(named(others));
    expect(outsideRecords([...named(records), ...named(others)], prefix)).toEqual(named(others));
  });

  it('does not take a record of another folder, or a doubled prefix, for the product own', () => {
    // From the repository root, a product in `products/notes/` owns only its own records.
    expect(outsideRecords(['prototype/snapshots/a/report.json'], 'products/notes/')).toEqual([
      'prototype/snapshots/a/report.json',
    ]);
    expect(
      outsideRecords(['products/notes/products/notes/plan/changes/C-001.md'], 'products/notes/'),
    ).toEqual(['products/notes/products/notes/plan/changes/C-001.md']);
    expect(outsideRecords(['products/other/plan/approvals.md'], 'products/notes/')).toEqual([
      'products/other/plan/approvals.md',
    ]);
  });

  it('splits the NUL-separated names of git diff -z, keeping the whitespace a name starts with', () => {
    expect(changedNames('a.ts\0b dir/c.ts\0')).toEqual(['a.ts', 'b dir/c.ts']);
    expect(changedNames('\tx.ts\0 y.ts\0')).toEqual(['\tx.ts', ' y.ts']);
    expect(changedNames('')).toEqual([]);
  });

  it.each(['\t', ' ', '\u00a0', '\u3000'])(
    'takes a record path led by %j for no record',
    (lead) => {
      const names = records.map((name) => `${lead}${name}`);
      expect(outsideRecords(names, '')).toEqual(names);
      const inside = records.map((name) => `${lead}p/${name}`);
      expect(outsideRecords(inside, `${lead}p/`)).toEqual([]);
      expect(outsideRecords(inside, 'p/')).toEqual(inside);
    },
  );
});

describe.each(['', 'products/notes/'])(
  'Record and Approve agree on a real diff (prefix "%s")',
  (prefix) => {
    const repos: string[] = [];
    afterAll(() => {
      for (const repo of repos) rmSync(repo, { recursive: true, force: true, maxRetries: 3 });
    });
    const git = (repo: string, ...args: string[]) =>
      execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: 'pipe' }).trim();

    /** A repository with one commit, and a way to change the index without a file on disk. */
    function repoAt(folder: string) {
      const repo = realpathSync.native(mkdtempSync(join(tmpdir(), 'ape-rp-')));
      repos.push(repo);
      git(repo, 'init', '-qb', 'main', '--template=');
      for (const [key, value] of Object.entries({
        'user.name': 'Fixture',
        'user.email': 'fixture@example.test',
        'commit.gpgsign': 'false',
        'core.hooksPath': '.no-hooks',
      }))
        git(repo, 'config', key, value);
      const root = join(repo, folder);
      const put = (path: string) => {
        mkdirSync(join(root, path, '..'), { recursive: true });
        writeFileSync(join(root, path), 'x');
      };
      put('start.txt');
      git(repo, 'add', '.');
      git(repo, 'commit', '-qm', 'source');
      const source = git(repo, 'rev-parse', 'HEAD');
      const blob = git(repo, 'rev-parse', `HEAD:${folder}start.txt`);
      // A path as the index holds it: no file on disk, so a name Windows cannot create works too.
      const stage = (path: string, mode = '100644', id = blob) =>
        git(repo, 'update-index', '--add', '--cacheinfo', `${mode},${id},${path}`);
      const commit = () => git(repo, 'commit', '-qm', 'change');
      const doors = (commitId = source) => {
        const version = { commit: commitId, report: '', data: '', design: '' } as PrototypeVersion;
        const found = snapshotDifferences(root, version).find((one) => one.kind === 'inputs');
        let record = true;
        try {
          snapshotSourceCommit(root, commitId);
        } catch {
          record = false;
        }
        return { approve: found?.names ?? [], record };
      };
      return { repo, root, source, put, stage, commit, doors };
    }

    it.each([
      ...records.map((name) => [name, true] as const),
      ...others
        .filter((name) => name !== 'prototype/snapshots')
        .map((name) => [name, false] as const),
    ])(
      '%s: a record only commit is accepted by both: %s',
      { timeout: 60_000 },
      (name, accepted) => {
        const f = repoAt(prefix);
        f.put(name);
        git(f.repo, 'add', '.');
        f.commit();
        const { approve, record } = f.doors();
        expect({ approve: approve.length === 0, record }).toEqual({
          approve: accepted,
          record: accepted,
        });
      },
    );

    // Git on Windows refuses a tab in a path: the tab is covered by the unit rows and in other systems.
    const leads = [' ', '\u00a0', '\u3000', ...(process.platform === 'win32' ? [] : ['\t'])];
    it.each(leads)(
      'a record path led by %j is no record: both refuse it, Approve naming it with its whitespace',
      { timeout: 60_000 },
      (lead) => {
        const f = repoAt(prefix);
        const names = ['prototype/versions/x.json', 'prototype/snapshots/a/b', 'plan/approvals.md'];
        for (const name of names) f.stage(`${prefix}${lead}${name}`);
        f.commit();
        const { approve, record } = f.doors();
        expect(record).toBe(false);
        expect(approve.sort()).toEqual(names.map((name) => `${prefix}${lead}${name}`).sort());
      },
    );

    it('a product folder that starts with a space owns only its own records', {
      timeout: 60_000,
    }, () => {
      const other = repoAt(' apps/shop/');
      other.stage('apps/shop/prototype/versions/x.json');
      other.commit();
      expect(other.doors()).toEqual({
        approve: ['apps/shop/prototype/versions/x.json'],
        record: false,
      });
      const own = repoAt(' apps/shop/');
      own.stage(' apps/shop/prototype/versions/x.json');
      own.commit();
      expect(own.doors()).toEqual({ approve: [], record: true });
    });

    it.each(['.gitmodules', 'config'])(
      'a submodule pointer change is a change, whatever ignore says (%s)',
      { timeout: 60_000 },
      (where) => {
        const f = repoAt(prefix);
        const gitlink = `${prefix}sub`;
        if (where === 'config') git(f.repo, 'config', 'diff.ignoreSubmodules', 'all');
        else {
          const text = `[submodule "sub"]\n\tpath = ${gitlink}\n\turl = ./nowhere\n\tignore = all\n`;
          writeFileSync(join(f.repo, '.gitmodules'), text);
          git(f.repo, 'add', '.gitmodules');
        }
        f.stage(gitlink, '160000', f.source);
        f.commit();
        const before = git(f.repo, 'rev-parse', 'HEAD');
        f.stage(gitlink, '160000', before);
        f.commit();
        const { approve, record } = f.doors(before);
        expect(approve).toEqual([gitlink]);
        expect(record).toBe(false);
      },
    );
  },
);
