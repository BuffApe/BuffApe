// `ape agents run [command...]`: the agent's container, started only from the list and its files
// as committed, with every secret the list hides covered: a file by an empty one, a folder by an
// empty folder in memory. What the agent then reads of the repository is all it can read.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { CONTAINER_DIR } from './container.ts';
import { isHidden } from './patterns.ts';

/** The override file `run` writes beside the product's other local files (git ignores `.ape/`). */
export const MASKS_FILE = '.ape/agent-masks.yml';

/**
 * What to cover, from the repository's files (git's tracked and untracked ones, without
 * node_modules): each hidden folder once, as a whole, and each hidden file outside one.
 * shortcut: a secret added while the container runs isn't covered until the next run.
 */
export function masks(hidden: readonly string[], files: readonly string[]) {
  const folders = new Set<string>();
  const covered: string[] = [];
  for (const file of files) {
    const dirs = file.split('/').slice(0, -1);
    const folder = dirs
      .map((_, i) => dirs.slice(0, i + 1).join('/'))
      .find((d) => isHidden(hidden, d));
    if (folder) folders.add(folder);
    else if (isHidden(hidden, file)) covered.push(file);
  }
  return { folders: [...folders], files: covered };
}

/** The compose override that covers them, under the repository's mount (`/work`). */
export function masksFile(cover: { folders: string[]; files: string[] }): string {
  const volumes = [
    ...cover.files.map((f) => ({
      type: 'bind',
      source: '/dev/null',
      target: `/work/${f}`,
      read_only: true,
    })),
    ...cover.folders.map((d) => ({ type: 'tmpfs', target: `/work/${d}` })),
  ];
  return `# Written by ape agents run: the secrets buffcore.config.ts hides, covered.\n${stringify({ services: { agent: { volumes } } })}`;
}

const git = (repo: string, args: string[]) => {
  const result = spawnSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (result.status !== 0)
    throw new Error(`git ${args[0]} failed in ${repo}: ${result.stderr.trim()}`);
  return result.stdout;
};

/** The repository's files, from its root, without node_modules (which git walks otherwise). */
export function repositoryFiles(repo: string): string[] {
  return git(repo, ['ls-files', '-z', '--cached', '--others', '--exclude=node_modules/'])
    .split('\0')
    .filter(Boolean);
}

/** The limits' own files that differ from the last commit: a change to them is not yet approved. */
export function uncommitted(repo: string, paths: readonly string[]): string[] {
  return git(repo, ['status', '--porcelain', '--', ...paths])
    .split('\n')
    .filter(Boolean)
    .map((line) => line.slice(3));
}

/** Start the container (built when needed) with `command`, or a shell; stop its proxy after. */
export function runContainer(repo: string, project: string, command: string[]): number {
  const compose = [
    'compose',
    '-p',
    project,
    '-f',
    join(repo, CONTAINER_DIR, 'compose.yml'),
    '-f',
    join(repo, MASKS_FILE),
  ];
  const run = spawnSync(
    'docker',
    [...compose, 'run', '--rm', '--build', 'agent', ...(command.length ? command : ['bash'])],
    {
      stdio: 'inherit',
    },
  );
  spawnSync('docker', [...compose, 'down'], { stdio: 'ignore' });
  if (run.error) throw new Error('docker: is Docker running, and on the PATH?');
  return run.status ?? 1;
}

/** Write the override for this run. */
export function writeMasks(
  repo: string,
  hidden: readonly string[],
): { folders: string[]; files: string[] } {
  const cover = masks(hidden, repositoryFiles(repo));
  mkdirSync(join(repo, '.ape'), { recursive: true });
  writeFileSync(join(repo, MASKS_FILE), masksFile(cover));
  return cover;
}
