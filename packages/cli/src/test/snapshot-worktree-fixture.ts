// A real main checkout with a linked worktree on its own branch, for the worktree snapshot tests.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export const gitIn = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: 'pipe',
    windowsHide: true,
  }).trim();

export const put = (root: string, path: string, text: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

export interface WorktreeFixture {
  /** The main checkout. */
  main: string;
  /** A linked worktree on `change/C-001-fixture`. */
  linked: string;
  remove(): void;
}

/** `files` are committed on main; the linked worktree starts from that commit. */
export function worktreeFixture(files: Record<string, string> = {}): WorktreeFixture {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'ape-worktree-')));
  const main = join(base, 'main');
  const linked = join(base, 'linked');
  mkdirSync(main);
  gitIn(main, 'init', '-q', '-b', 'main');
  gitIn(main, 'config', 'core.autocrlf', 'false');
  put(main, 'buffcore.config.ts', 'export default { locales: ["en"] };\n');
  put(
    main,
    '.gitignore',
    'node_modules\n.env\n.env.local\n.ape\nprototype/snapshots/*/*.png\nserved.log\nmarker.txt\npid.txt\nport.txt\n',
  );
  for (const [path, text] of Object.entries(files)) put(main, path, text);
  gitIn(main, 'add', '.');
  gitIn(main, 'commit', '-qm', 'fixture');
  gitIn(main, 'worktree', 'add', '-q', '-b', 'change/C-001-fixture', linked);
  return {
    main,
    linked,
    remove: () => {
      try {
        gitIn(main, 'worktree', 'remove', '--force', linked);
      } catch {
        /* the folder goes next */
      }
      rmSync(base, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}

/** The fake surface server, as the `dev` script of an admin and an app folder. */
export const FAKE_SURFACE = join(import.meta.dirname, 'snapshot-fake-surface.cjs');
export const fakeSurfaces = (dev = `node "${FAKE_SURFACE}"`): Record<string, string> => ({
  'admin/package.json': JSON.stringify({ name: 'admin', scripts: { dev } }),
  'app/package.json': JSON.stringify({ name: 'app', scripts: { dev } }),
});

/** What a pnpm install leaves: the worktree has its own packages. */
export function installed(root: string, lock = 'lockfileVersion: 9\n') {
  put(root, 'node_modules/.modules.yaml', 'layoutVersion: 5\n');
  put(root, 'pnpm-lock.yaml', lock);
}
