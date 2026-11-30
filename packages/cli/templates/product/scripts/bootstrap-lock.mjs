// Only the first successful bootstrap may save a newly generated root lockfile.
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { t } from './bootstrap-lock.words.mjs';

const lock = 'pnpm-lock.yaml';
const script = 'scripts/bootstrap-lock.mjs';
const root = process.cwd();
const git = (...args) => spawnSync('git', args, { encoding: 'utf8', windowsHide: true });
const text = (...args) => {
  const result = git(...args);
  return result.status === 0 ? result.stdout.replaceAll('\r\n', '\n').trim() : null;
};

function untracked() {
  return text('ls-files', '--', lock) === '' && git('check-ignore', '-q', '--', lock).status === 1;
}

function lockAbsent() {
  try {
    lstatSync(lock);
    return false;
  } catch (error) {
    return error.code === 'ENOENT';
  }
}

function freshScaffold() {
  try {
    if (realpathSync.native(text('rev-parse', '--show-toplevel')) !== realpathSync.native(root))
      return null;
    if (
      realpathSync.native(fileURLToPath(import.meta.url)) !==
      realpathSync.native(join(root, script))
    )
      return null;
    if (text('symbolic-ref', '-q', 'HEAD') !== 'refs/heads/main') return null;
    if (text('rev-list', '--count', 'HEAD') !== '1') return null;
    if (text('log', '-1', '--format=%s') !== 'chore: a new BuffCore product') return null;
    if (!lockAbsent() || !untracked()) return null;
    if (git('cat-file', '-e', `HEAD:${lock}`).status === 0) return null;
    // The known first commit must contain this wrapper and the generated product contract.
    for (const file of [script, 'scripts/bootstrap-lock.words.mjs']) {
      if (
        text('show', `HEAD:${file}`) !== readFileSync(file, 'utf8').replaceAll('\r\n', '\n').trim()
      )
        return null;
    }
    const pkg = JSON.parse(text('show', 'HEAD:package.json'));
    if (pkg.scripts?.bootstrap !== `node ${script}` || !pkg.dependencies?.['@buffcore/config'])
      return null;
    if (git('cat-file', '-e', 'HEAD:buffcore.config.ts').status !== 0) return null;
    if (text('diff', 'HEAD', '--', 'package.json', 'buffcore.config.ts') !== '') return null;
    return text('rev-parse', 'HEAD');
  } catch {
    return null;
  }
}

function onlyLock(head, committed) {
  return (
    text(
      'diff-tree',
      '--no-commit-id',
      '--name-status',
      '--no-renames',
      '-r',
      '-z',
      head,
      committed,
    ) === `A\0${lock}\0`
  );
}

function commitLock(head) {
  // Hooks inherit a private index, so their staging never changes the person's index.
  const folder = mkdtempSync(join(tmpdir(), 'ape-bootstrap-lock-'));
  const index = join(folder, 'index');
  const stagedGit = (...args) =>
    spawnSync('git', args, {
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, GIT_INDEX_FILE: index },
    });
  try {
    copyFileSync(text('rev-parse', '--git-path', 'index'), index);
    const added = stagedGit('add', '--', lock);
    if (
      added.status !== 0 ||
      stagedGit('commit', '--only', '-m', 'chore: save bootstrap lockfile', '--', lock).status !== 0
    )
      return 'refused';
    const committed = text('rev-parse', 'HEAD');
    if (
      text('symbolic-ref', '-q', 'HEAD') !== 'refs/heads/main' ||
      text('rev-list', '--parents', '-n', '1', committed) !== `${committed} ${head}`
    )
      return 'refused';
    // --only cannot constrain what hooks add. Check the actual tree before reporting a save.
    if (!onlyLock(head, committed)) {
      // Move only our new commit back, without resetting the person's files or index.
      return git('update-ref', 'refs/heads/main', head, committed).status === 0
        ? 'widened'
        : 'refused';
    }
    // Copy only the committed lockfile into the real index; keep any hook edits unstaged.
    return git('reset', '-q', committed, '--', lock).status === 0 ? 'saved' : 'refused';
  } catch {
    return 'refused';
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function saveLock(head) {
  if (!absentAtStart || !existsSync(lock) || !lstatSync(lock).isFile() || !untracked()) return;
  for (const ident of ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT']) {
    if (git('-c', 'user.useConfigOnly=true', 'var', ident).status !== 0) {
      console.error(t('identity'));
      console.error(t('manual'));
      return;
    }
  }
  if (
    !head ||
    text('rev-parse', 'HEAD') !== head ||
    text('symbolic-ref', '-q', 'HEAD') !== 'refs/heads/main'
  )
    return;
  const result = commitLock(head);
  if (result !== 'saved') {
    console.error(t(result));
    console.error(t('manual'));
    return;
  }
  console.log(t('saved'));
}

const absentAtStart = lockAbsent();
const head = freshScaffold();
for (const args of [['install'], ['services:up'], ['ape', 'migrate'], ['ape', 'seed']]) {
  const windows = process.platform === 'win32';
  // These commands are fixed; no product names or other user text enter the shell.
  const result = spawnSync(windows ? `pnpm ${args.join(' ')}` : 'pnpm', windows ? [] : args, {
    stdio: 'inherit',
    shell: windows,
    windowsHide: true,
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
saveLock(head);
