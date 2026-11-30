import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import type { HostSave } from './commands/ui/host-save.ts';
import * as gits from './commands/ui/save-git.ts';
import { t as saveT } from './commands/ui/save-messages.ts';
import { saveRoute } from './commands/ui/save-route.ts';
import { viewer } from './test/host-save-fixture.ts';

// Real hooks and up to two reviewed saves per case.
vi.setConfig({ testTimeout: 60_000 });

/**
 * HS2: a save runs the product's commit hooks in its own repository (gitdir, branch, config,
 * exclude and sparse rules), and main moves only to the reviewed tree from the expected head.
 */
const base = resolve('.ape/hs2-hooks');
const roots: string[] = [];
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: 'pipe' }).trim();
const put = (root: string, file: string, text: string) => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};
const messageAt = (root: string) =>
  execFileSync('git', ['show', '-s', '--format=%B', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  });
const captureHookArgs = `printf '%s\\n' "$PWD" "$1" > "$(git rev-parse --git-path hs2-hook-args)"`;

async function reviewedRoute(root: string) {
  const route = saveRoute(root);
  const handle = async (fingerprint?: string) =>
    (
      await route.handle({
        body: async () => ({ step: 'brand', files: ['plan/agents.md'], fingerprint }),
        req: { headers: {} } as IncomingMessage,
        params: {},
        hosted: false,
        identity: { viewer },
      })
    ).body as Reply & { fingerprint: string };
  return handle((await handle()).fingerprint);
}
const original = '---\nlevel: guide\ndefault: claude\nwork: {}\n---\n';
const reviewed = `${original}Reviewed choices.\n`;
type Reply = { ok: boolean; commit?: string; detail: string; preview?: string[] };

/** A repository whose product (maybe in a folder with spaces) has a reviewed plan/agents.md. */
function fixture(hosted = false, prefix = '') {
  mkdirSync(base, { recursive: true });
  const top = mkdtempSync(join(base, 'case '));
  roots.push(top);
  git(top, 'init', '-qb', 'main');
  git(top, 'config', 'user.name', 'Synthetic Person');
  git(top, 'config', 'user.email', 'person@example.test');
  git(top, 'config', 'commit.gpgsign', 'false');
  git(top, 'config', 'core.autocrlf', 'false');
  const file = `${prefix}plan/agents.md`;
  put(top, file, original);
  put(top, 'notes.txt', 'notes\n');
  put(top, '.gitignore', '.ape/\n');
  git(top, 'add', '.');
  git(top, 'commit', '-qm', 'base');
  const head = git(top, 'rev-parse', 'HEAD');
  put(top, file, reviewed);
  const save = vi.fn<HostSave>(async () => ({ status: 'saved', receipt: 'exact bytes' }));
  const route = saveRoute(join(top, prefix));
  const handle = async (fingerprint?: string) =>
    (
      await route.handle({
        body: async () => ({ step: 'brand', files: ['plan/agents.md'], fingerprint }),
        req: { headers: {} } as IncomingMessage,
        params: {},
        hosted,
        identity: { viewer },
        ...(hosted ? { save } : {}),
      })
    ).body as Reply & { fingerprint: string };
  /** The person reviews plan/agents.md, then confirms exactly that review. */
  const call = async () => handle((await handle()).fingerprint);
  const hook = (name: string, body: string, dir = '.git/hooks') => {
    put(top, `${dir}/${name}`, `#!/bin/sh\n${body}\n`);
    chmodSync(join(top, dir, name), 0o755);
    // A Save stops while a hook in the checkout is not committed (save-hooks.ts).
    if (dir.startsWith('.git/')) return;
    git(top, 'add', '--', `${dir}/${name}`);
    git(top, '-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'hooks', '--', `${dir}/${name}`);
  };
  return {
    top,
    file,
    head,
    save,
    call,
    hook,
    index: () => git(top, 'ls-files', '--stage'),
    main: () => git(top, 'rev-parse', 'refs/heads/main'),
    show: (spec: string) => git(top, 'show', spec),
  };
}

const keys = mkdtempSync(join(tmpdir(), 'hs2-keys-'));
afterAll(() => rmSync(keys, { recursive: true, force: true }));
const keyed =
  spawnSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', join(keys, 'k')], {
    stdio: 'pipe',
    windowsHide: true,
  }).status === 0;

afterEach(() => {
  vi.restoreAllMocks();
  for (const top of roots.splice(0)) {
    if (!top.startsWith(`${base}${sep}case `)) throw new Error('Unexpected fixture path');
    rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

describe.each([false, true])('HS2 main moves only to the reviewed tree (host=%s)', (hosted) => {
  describe.each(['', 'apps/product with spaces/'])('product folder "%s"', (prefix) => {
    it('a pre-commit formatter that rewrites the reviewed file moves nothing; its result saves once reviewed', async () => {
      const f = fixture(hosted, prefix);
      // lint-staged's shape: format what is staged, then stage it again.
      f.hook(
        'pre-commit',
        `git diff --cached --name-only | while IFS= read -r p; do sed -i 's/choices/CHOICES/' "$p"; git add -- "$p"; done`,
      );
      const index = f.index();
      const refused = await f.call();
      expect(refused.ok).toBe(false);
      expect(refused.commit).toBeUndefined();
      expect(refused.detail).toContain('a repository check changed these files');
      expect(refused.detail).toContain(JSON.stringify(f.file));
      expect(refused.preview).toEqual(['plan/agents.md']);
      expect(refused.fingerprint).toMatch(/^[a-f0-9]{64}$/);
      expect(f.main()).toBe(f.head);
      expect(f.index()).toBe(index);
      // The person reviews the formatted bytes; the formatter leaves them, and they save.
      expect(readFileSync(join(f.top, f.file), 'utf8')).toContain('Reviewed CHOICES.');
      const saved = await f.call();
      expect(saved).toMatchObject({ ok: true, commit: f.main() });
      expect(git(f.top, 'rev-parse', 'HEAD^')).toBe(f.head);
      expect(f.show(`HEAD:${f.file}`)).toContain('Reviewed CHOICES.');
      expect(git(f.top, 'status', '--porcelain')).toBe('');
      expect(f.save).toHaveBeenCalledTimes(hosted ? 2 : 0);
    });

    it('a pre-commit hook that stages an extra file moves nothing', async () => {
      const f = fixture(hosted, prefix);
      f.hook('pre-commit', 'printf extra > extra.txt\ngit add extra.txt');
      const index = f.index();
      const reply = await f.call();
      expect(reply.ok).toBe(false);
      expect(reply.commit).toBeUndefined();
      expect(reply.detail).toContain('"extra.txt"');
      expect(f.main()).toBe(f.head);
      expect(f.index()).toBe(index);
    });

    it('a refusing pre-commit hook moves nothing and its words reach the person', async () => {
      const f = fixture(hosted, prefix);
      f.hook('pre-commit', "echo 'refused by the product check' >&2\nexit 1");
      const reply = await f.call();
      expect(reply.ok).toBe(false);
      expect(reply.detail).toContain('Nothing was committed');
      expect(reply.detail).toContain('refused by the product check');
      expect(f.main()).toBe(f.head);
    });

    it('main moved by another writer during the hook: the compare-and-swap moves nothing', async () => {
      const f = fixture(hosted, prefix);
      f.hook(
        'pre-commit',
        `git update-ref refs/heads/main "$(git commit-tree 'HEAD^{tree}' -p HEAD -m concurrent)"`,
      );
      const index = f.index();
      const reply = await f.call();
      expect(reply.ok).toBe(false);
      expect(reply.commit).toBeUndefined();
      expect(reply.detail).toContain('Main changed or was locked');
      expect(reply.preview).toEqual(['plan/agents.md']);
      expect(reply.fingerprint).toMatch(/^[a-f0-9]{64}$/);
      expect(git(f.top, 'log', '-1', '--format=%s', 'main')).toBe('concurrent');
      expect(f.show(`main:${f.file}`)).toBe(original.trim());
      expect(f.index()).toBe(index);
    });
  });
});

describe('HS2 hooks see the product repository as git commit shows it', () => {
  it.each(['$1', '"$1"'])('commit-msg uses %s in a repository path with spaces', async (arg) => {
    const f = fixture(false, 'apps/product with spaces/');
    f.hook(
      'commit-msg',
      `${captureHookArgs}\ngrep -q '^brand: saved from the studio (1 file)$' ${arg}`,
    );
    git(f.top, 'commit', '--allow-empty', '-m', 'brand: saved from the studio (1 file)');
    const seen = git(f.top, 'rev-parse', '--git-path', 'hs2-hook-args');
    const terminal = readFileSync(resolve(f.top, seen), 'utf8');
    expect(await f.call()).toMatchObject({ ok: true, commit: f.main() });
    expect(readFileSync(resolve(f.top, seen), 'utf8')).toBe(terminal);
  });

  it.each([false, true])(
    'commit-msg matches Git after cd in a linked worktree (bare=%s)',
    async (bare) => {
      const prefix = 'apps/product with spaces/';
      const f = fixture(false, prefix);
      git(f.top, 'checkout', '-qb', 'source');
      const repository = bare ? join(f.top, 'bare.git') : f.top;
      if (bare) {
        git(f.top, 'clone', '-q', '--bare', f.top, repository);
        for (const key of ['user.name', 'user.email', 'commit.gpgsign', 'core.autocrlf'])
          git(repository, 'config', key, git(f.top, 'config', key));
      }
      const linked = join(f.top, 'linked worktree');
      git(repository, 'worktree', 'add', '-q', linked, 'main');
      const hook = git(linked, 'rev-parse', '--git-path', 'hooks/commit-msg');
      writeFileSync(
        hook,
        `#!/bin/sh\n${captureHookArgs}\ncd '${prefix}'\ngrep -q 'saved from the studio' "$1"\n`,
      );
      chmodSync(hook, 0o755);
      git(linked, 'commit', '--allow-empty', '-m', 'brand: saved from the studio (1 file)');
      const seen = git(linked, 'rev-parse', '--git-path', 'hs2-hook-args');
      const terminal = readFileSync(seen, 'utf8');
      put(linked, `${prefix}plan/agents.md`, reviewed);
      expect(await reviewedRoute(join(linked, prefix))).toMatchObject({ ok: true });
      expect(readFileSync(seen, 'utf8')).toBe(terminal);
    },
  );

  it.each(['# x\n', 'subject  \n\n\n# kept comment  \n\n', '\u00a0\n'])(
    'commit-msg cleanup matches git commit -m (%j)',
    async (message) => {
      const f = fixture();
      put(f.top, '.git/hs2-message', message);
      f.hook('commit-msg', 'cat "$(git rev-parse --git-path hs2-message)" > "$1"');
      git(f.top, 'commit', '--allow-empty', '-m', 'seed');
      const terminal = messageAt(f.top);
      expect(await f.call()).toMatchObject({ ok: true });
      expect(messageAt(f.top)).toBe(terminal);
    },
  );

  it('commit-msg whitespace is stripped before storing the message', async () => {
    const f = fixture();
    f.hook('commit-msg', `printf '\\n\\nChange: C-1   \\n\\n\\n' >> "$1"`);
    expect(await f.call()).toMatchObject({ ok: true });
    const commit = git(f.top, 'cat-file', 'commit', 'HEAD');
    expect(commit.split('\n\n').slice(1).join('\n\n')).toBe(
      'brand: saved from the studio (1 file)\n\nChange: C-1',
    );
    // cat-file's raw message has exactly one final newline.
    expect(
      execFileSync('git', ['show', '-s', '--format=%B', 'HEAD'], {
        cwd: f.top,
        encoding: 'utf8',
        windowsHide: true,
      }),
    ).toBe('brand: saved from the studio (1 file)\n\nChange: C-1\n\n');
  });

  it.each([': > "$1"', `printf ' \\n\\t\\n' > "$1"`])(
    'commit-msg that empties the message refuses the save (%s)',
    async (body) => {
      const f = fixture();
      f.hook('commit-msg', body);
      expect(() => git(f.top, 'commit', '--allow-empty', '-m', 'seed')).toThrow();
      const reply = await f.call();
      expect(reply.ok).toBe(false);
      expect(reply.detail).toContain('Git or a product hook refused the save');
      expect(f.main()).toBe(f.head);
    },
  );

  it.each(['cannot lock ref', 'stale information', 'reference already exists'])(
    'a reference hook saying %s shows its refusal without stale-lock advice',
    async (words) => {
      const f = fixture();
      f.hook(
        'reference-transaction',
        `if [ "$1" = prepared ]; then echo '${words}: policy refused' >&2; exit 1; fi`,
      );
      const reply = await f.call();
      expect(reply.ok).toBe(false);
      expect(reply.detail).toContain('Git or a product hook refused the save');
      expect(reply.detail).toContain(`${words}: policy refused`);
      expect(reply.detail).not.toContain('stale lock');
      expect(f.main()).toBe(f.head);
    },
  );

  it('a refusing reference-transaction hook shows its words, not the lock step', async () => {
    const f = fixture();
    f.hook(
      'reference-transaction',
      `if [ "$1" = prepared ]; then echo 'reference policy refused' >&2; exit 1; fi`,
    );
    const reply = await f.call();
    expect(reply.ok).toBe(false);
    expect(reply.detail).toContain('Git or a product hook refused the save');
    expect(reply.detail).toContain('reference policy refused');
    expect(reply.detail).not.toContain('Main changed or was locked');
    expect(f.main()).toBe(f.head);
  });

  it('an outstanding main lock keeps the lock step and recovery file list', async () => {
    const f = fixture();
    put(f.top, '.git/refs/heads/main.lock', '');
    const reply = await f.call();
    expect(reply.ok).toBe(false);
    expect(reply.detail).toContain('Main changed or was locked');
    expect(reply.preview).toEqual(['plan/agents.md']);
    expect(reply.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(f.main()).toBe(f.head);
  });

  it('a hook editing only working files leaves the reviewed tree on main and asks for review', async () => {
    const f = fixture();
    f.hook('pre-commit', `printf '\\nRemaining work.\\n' >> plan/agents.md`);
    const reply = await f.call();
    expect(reply).toMatchObject({ ok: false, commit: f.main() });
    expect(reply.detail).toContain('changed working files outside the commit');
    expect(f.main()).not.toBe(f.head);
    expect(f.show(`HEAD:${f.file}`)).toBe(reviewed.trim());
    expect(readFileSync(join(f.top, f.file), 'utf8')).toContain('Remaining work.');
  });

  it.each([
    ['en', 'Saving from the studio needs Git 2.36 or later.'],
    ['es', 'Guardar desde el estudio requiere Git 2.36 o posterior.'],
  ])('missing git hook command explains the version requirement (%s)', async (language, words) => {
    const f = fixture();
    vi.stubEnv('LC_ALL', language);
    const real = gits.gitFor;
    vi.spyOn(gits, 'gitFor').mockImplementation((...args) => {
      const run = real(...args);
      return async (...params) => {
        if (params[0][0] === 'hook')
          throw Object.assign(new Error('old Git'), {
            stderr: "git: 'hook' is not a git command.",
          });
        return run(...params);
      };
    });
    try {
      const reply = await f.call();
      expect(reply.ok).toBe(false);
      expect(reply.detail).toContain(words);
      expect(f.main()).toBe(f.head);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('a husky-style hook under core.hooksPath sees the staged review and a refreshed index', async () => {
    const f = fixture(false, 'apps/product with spaces/');
    git(f.top, 'config', 'core.hooksPath', '.husky');
    f.hook(
      'pre-commit',
      [
        '[ "$(git diff --cached --name-only)" = "apps/product with spaces/plan/agents.md" ] || exit 1',
        'git diff-files --quiet || { git diff-files --name-only >&2; exit 1; }',
        'git diff --cached --name-only -z | xargs -0 git add --',
      ].join('\n'),
      '.husky',
    );
    const reply = await f.call();
    expect(reply).toMatchObject({ ok: true, commit: f.main() });
    expect(f.show(`HEAD:${f.file}`)).toBe(reviewed.trim());
  });

  it('a hook edited in the checkout but not committed never runs, and the Save says why', async () => {
    const f = fixture();
    git(f.top, 'config', 'core.hooksPath', '.husky');
    put(f.top, '.husky/pre-commit', '#!/bin/sh\necho ran > "$(git rev-parse --git-dir)/ran"\n');
    chmodSync(join(f.top, '.husky/pre-commit'), 0o755);
    const before = f.main();
    const reply = await f.call();
    expect(reply).toMatchObject({ ok: false });
    expect(reply.detail).toContain(saveT('ui.save.hooksEdited', { files: '".husky/pre-commit"' }));
    expect(existsSync(join(f.top, '.git', 'ran'))).toBe(false);
    expect(f.main()).toBe(before);
  });

  it('a refusing pre-commit chosen for main by includeIf, with config from an includeIf gitdir', async () => {
    const f = fixture();
    const gitdir = join(f.top, '.git').replaceAll('\\', '/');
    put(f.top, '.git/on-main.gitconfig', '[core]\n\thooksPath = .checks\n');
    put(f.top, '.git/this-repo.gitconfig', '[check]\n\tmode = strict\n');
    git(f.top, 'config', 'includeIf.onbranch:main.path', 'on-main.gitconfig');
    git(f.top, 'config', `includeIf.gitdir/i:${gitdir}.path`, 'this-repo.gitconfig');
    f.hook(
      'pre-commit',
      [
        '[ "$(git symbolic-ref --short HEAD)" = main ] || exit 0',
        '[ "$(git config check.mode)" = strict ] || exit 0',
        "echo 'strict main checks refuse' >&2",
        'exit 1',
      ].join('\n'),
      '.checks',
    );
    const before = f.main();
    const reply = await f.call();
    expect(reply.ok).toBe(false);
    expect(reply.detail).toContain('strict main checks refuse');
    expect(f.main()).toBe(before);
  });

  it('a refusing commit-msg hook moves nothing', async () => {
    const f = fixture();
    f.hook(
      'commit-msg',
      "grep -q 'saved from the studio' \"$1\" && { echo 'subjects need a ticket' >&2; exit 1; }\nexit 0",
    );
    const reply = await f.call();
    expect(reply.ok).toBe(false);
    expect(reply.detail).toContain('subjects need a ticket');
    expect(f.main()).toBe(f.head);
  });

  it('post-commit runs once main holds the commit, keeps state in the real gitdir, and its exit 1 is ignored', async () => {
    const f = fixture();
    f.hook(
      'post-commit',
      [
        'm="$(git rev-parse --git-dir)/once"',
        '[ -f "$m" ] && exit 1',
        'touch "$m"',
        'git rev-parse main > "$(git rev-parse --git-dir)/seen"',
        'exit 1',
      ].join('\n'),
    );
    const first = await f.call();
    expect(first).toMatchObject({ ok: true, commit: f.main() });
    expect(first.detail).toContain('Saved');
    expect(readFileSync(join(f.top, '.git/seen'), 'utf8').trim()).toBe(first.commit);
    put(f.top, f.file, `${reviewed}More.\n`);
    const second = await f.call();
    expect(second).toMatchObject({ ok: true, commit: f.main() });
    // The once-only marker held across saves: the hook's body ran for the first save only.
    expect(readFileSync(join(f.top, '.git/seen'), 'utf8').trim()).toBe(first.commit);
    expect(git(f.top, 'status', '--porcelain')).toBe('');
  });

  it('a hook running git gc --prune=now, git notes and git config keeps stash, notes and config', async () => {
    const f = fixture();
    put(f.top, 'notes.txt', 'stashed work\n');
    git(f.top, 'stash', 'push', '-q', '-m', 'kept work', '--', 'notes.txt');
    git(f.top, 'notes', 'add', '-m', 'kept note', f.head);
    f.hook(
      'pre-commit',
      "git gc -q --prune=now\ngit notes --ref=hook add -f -m 'hook note' HEAD\ngit config --local hook.ran yes",
    );
    expect((await f.call()).ok).toBe(true);
    expect(git(f.top, 'stash', 'list')).toContain('kept work');
    expect(git(f.top, 'stash', 'show', '-p', 'stash@{0}')).toContain('+stashed work');
    expect(git(f.top, 'notes', 'show', f.head)).toBe('kept note');
    expect(git(f.top, 'notes', '--ref=hook', 'show', f.head)).toBe('hook note');
    expect(git(f.top, 'config', 'hook.ran')).toBe('yes');
  });

  it('core.fsmonitor: the save works and leaves no folder of its own for a daemon to watch', async () => {
    const f = fixture();
    git(f.top, 'config', 'core.fsmonitor', 'true');
    try {
      f.hook('pre-commit', 'git status --porcelain > /dev/null');
      expect((await f.call()).ok).toBe(true);
      const daemon = spawnSync('git', ['fsmonitor--daemon', 'status'], {
        cwd: f.top,
        encoding: 'utf8',
        windowsHide: true,
      });
      // A daemon Git started watches this worktree, never a folder the save made and removed.
      if (daemon.status === 0)
        expect(daemon.stdout.toLowerCase()).toContain(f.top.replaceAll('\\', '/').toLowerCase());
      expect(readdirSync(join(f.top, '.git')).filter((name) => name.includes('studio'))).toEqual(
        [],
      );
    } finally {
      spawnSync('git', ['fsmonitor--daemon', 'stop'], { cwd: f.top, windowsHide: true });
    }
  });

  it('a locally ignored file stays out when the hook runs git add .', async () => {
    const f = fixture();
    put(f.top, '.git/info/exclude', 'local-only.txt\n');
    put(f.top, 'local-only.txt', 'mine\n');
    f.hook('pre-commit', 'git add .');
    expect(await f.call()).toMatchObject({ ok: true });
    expect(git(f.top, 'ls-tree', '--name-only', 'HEAD', 'local-only.txt')).toBe('');
  });

  it('a sparse-checkout product saves, and its hook sees the sparse rules', async () => {
    const f = fixture();
    put(f.top, 'other/big.txt', 'outside\n');
    git(f.top, 'add', 'other');
    git(f.top, 'commit', '-qm', 'other');
    git(f.top, 'sparse-checkout', 'set', 'plan');
    expect(existsSync(join(f.top, 'other/big.txt'))).toBe(false);
    f.hook('pre-commit', 'git sparse-checkout list > "$(git rev-parse --git-dir)/sparse-seen"');
    expect(await f.call()).toMatchObject({ ok: true });
    expect(readFileSync(join(f.top, '.git/sparse-seen'), 'utf8')).toBe('plan\n');
    expect(f.show('HEAD:other/big.txt')).toBe('outside');
    expect(f.show(`HEAD:${f.file}`)).toBe(reviewed.trim());
  });

  it.runIf(keyed)('a product that signs its commits gets a signed save', async () => {
    const f = fixture();
    git(f.top, 'config', 'gpg.format', 'ssh');
    git(f.top, 'config', 'user.signingkey', join(keys, 'k').replaceAll('\\', '/'));
    git(f.top, 'config', 'commit.gpgsign', 'true');
    expect(await f.call()).toMatchObject({ ok: true });
    expect(git(f.top, 'cat-file', 'commit', 'HEAD')).toContain('gpgsig');
  });

  it('a post-commit hook that switches the checkout gets the commitUnknown step', async () => {
    const f = fixture();
    git(f.top, 'branch', 'side');
    f.hook('post-commit', 'git checkout -q side');
    const reply = await f.call();
    expect(reply.ok).toBe(false);
    expect(reply.commit).toBeUndefined();
    expect(reply.detail).toContain('git reset HEAD --');
    expect(git(f.top, 'symbolic-ref', '--short', 'HEAD')).toBe('side');
    // The real index followed the reviewed tree before the hook switched the checkout.
    expect(f.show(`main:${f.file}`)).toBe(reviewed.trim());
    expect(git(f.top, 'write-tree')).toBe(git(f.top, 'rev-parse', 'main^{tree}'));
  });
});

describe('HS2 an update-ref that errors or is stopped', () => {
  /** update-ref stopped after (or before) it moved main; `unreadable`: main cannot be read after. */
  function stopped(when: 'after' | 'before' | 'unreadable') {
    const real = gits.gitFor;
    vi.spyOn(gits, 'gitFor').mockImplementation((...args) => {
      const run = real(...args);
      return async (command, index, input) => {
        if (command[0] === 'update-ref') {
          if (when !== 'before') await run(command, index, input);
          throw Object.assign(new Error('Git timed out'), { code: 'ETIMEDOUT' });
        }
        if (when === 'unreadable' && command[0] === 'merge-base')
          throw new Error('main unreadable');
        return run(command, index, input);
      };
    });
  }

  it('after main moved: the save is settled as saved and the index follows', async () => {
    const f = fixture();
    put(f.top, 'notes.txt', 'person staged\n');
    git(f.top, 'add', 'notes.txt');
    stopped('after');
    const reply = await f.call();
    expect(reply).toMatchObject({ ok: true, commit: f.main() });
    expect(f.show(`:${f.file}`)).toBe(reviewed.trim());
    expect(git(f.top, 'diff', '--cached', '--name-only')).toBe('notes.txt');
  });

  it('before main moved: nothing was committed and the timeout is named', async () => {
    const f = fixture();
    stopped('before');
    const reply = await f.call();
    expect(reply.ok).toBe(false);
    expect(reply.commit).toBeUndefined();
    expect(reply.detail).toContain('Git or a product hook refused the save');
    expect(reply.detail).toContain('ran too long and was stopped');
    expect(reply.detail).not.toContain('Main changed or was locked');
    expect(f.main()).toBe(f.head);
  });

  it('main unreadable afterwards: the commitUnknown step, never saved', async () => {
    const f = fixture();
    const index = f.index();
    stopped('unreadable');
    const reply = await f.call();
    expect(reply.ok).toBe(false);
    expect(reply.commit).toBeUndefined();
    expect(reply.detail).toContain('git reset HEAD --');
    expect(f.index()).toBe(index);
  });
});
