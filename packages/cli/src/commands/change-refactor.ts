// A refactor's proof (W12): its behavior is unchanged against the commit it starts
// from. The base is checked out in a scratch worktree, installed, and measured with this same
// CLI; then both trees run their tests and their coverage is compared. Only `ape change <id>
// --check` on a `refactor` change runs it: nothing runs it unless a person asks.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareFacts, type Facts, type Proof, refactorFacts } from './change-facts.ts';
import { coverageRows, type PackageCoverage } from './coverage.ts';
import { repoRootOf } from './inventory-files.ts';

const BIN = fileURLToPath(new URL('../../bin/ape.mjs', import.meta.url));

/** Run a command; its output goes to stderr, so `--json` keeps stdout for the result. */
function run(command: string, args: string[], cwd: string): number | null {
  const shell = process.platform === 'win32' && command === 'pnpm';
  return spawnSync(command, args, { cwd, shell, stdio: ['ignore', process.stderr, 'inherit'] })
    .status;
}

function git(repo: string, ...args: string[]): string {
  const out = spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
  if (out.status !== 0) throw new Error(`git ${args.join(' ')}: ${out.stderr.trim()}`);
  return out.stdout.trim();
}

/** Any change to a migration since the base: a refactor adds, changes and removes none. */
export function migrationsChanged(repo: string, base: string): Proof {
  const changed = [
    ...git(repo, 'diff', '--name-only', base).split('\n'),
    ...git(repo, 'ls-files', '--others', '--exclude-standard').split('\n'),
  ].filter((path) => /(^|\/)migrations\//.test(path));
  const name = 'no migration added or changed';
  return changed.length ? { name, ok: false, detail: changed.join(', ') } : { name, ok: true };
}

/** Each package's coverage now against the base's: no column falls (to the 0.1 the report shows). */
export function coverageProof(base: PackageCoverage[], head: PackageCoverage[]): Proof {
  const name = 'coverage does not fall';
  if (!head.length) return { name, ok: false, detail: 'no coverage report after the tests' };
  const fell = base.flatMap((b) => {
    const h = head.find((x) => x.name === b.name);
    if (!h) return [`${b.name}: no report now`];
    return (['lines', 'branches', 'functions'] as const)
      .filter((k) => h[k] < b[k] - 0.05)
      .map((k) => `${b.name} ${k} ${b[k]}% → ${h[k]}%`);
  });
  return fell.length ? { name, ok: false, detail: fell.join('; ') } : { name, ok: true };
}

/** `ape change --facts <file>`: this product's facts, for the proof that runs on the base. */
export async function writeFacts(root: string, file: string): Promise<void> {
  writeFileSync(file, JSON.stringify(await refactorFacts(root)));
}

/** The proof against `baseRef` (its merge base with HEAD): each part, ok or why not. */
export async function proveRefactor(root: string, baseRef: string): Promise<Proof[]> {
  const repo = repoRootOf(root);
  const base = git(repo, 'merge-base', 'HEAD', baseRef);
  const proofs = [migrationsChanged(repo, base)];
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'ape-refactor-')));
  git(repo, 'worktree', 'add', '--detach', dir, base);
  try {
    const baseRoot = join(dir, relative(repo, root));
    if (run('pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], dir) !== 0)
      throw new Error(`pnpm install failed in the base's worktree (${base.slice(0, 12)})`);
    const file = join(dir, '.ape-facts.json');
    if (run(process.execPath, [BIN, 'change', '--facts', file], baseRoot) !== 0)
      throw new Error(`could not read the base's manifest (${base.slice(0, 12)})`);
    const before = JSON.parse(readFileSync(file, 'utf8')) as Facts;
    proofs.push(...compareFacts(before, await refactorFacts(root)));
    if (proofs.some((p) => !p.ok)) {
      const detail = 'not run: the behavior changed already';
      return [...proofs, { name: 'the tests pass', ok: false, detail }];
    }
    run('pnpm', ['test'], dir);
    const passed = run('pnpm', ['test'], repo) === 0;
    proofs.push({ name: 'the tests pass', ok: passed, ...(passed ? {} : { detail: 'pnpm test' }) });
    proofs.push(coverageProof(coverageRows(dir), coverageRows(repo)));
    return proofs;
  } finally {
    spawnSync('git', ['worktree', 'remove', '--force', dir], { cwd: repo });
    rmSync(dir, { recursive: true, force: true });
  }
}
