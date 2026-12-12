import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// A scan for patterns, not a proof: it finds git named in a source's code, not git reached
// through a variable built elsewhere.
const TOP = join(import.meta.dirname, '..', '..', '..');
const CLI = 'packages/cli/src/commands';
const READS = "reads only (no index write, ref move or hook): main's commits, config, lists";
/**
 * The files in any package's source that run git other than through safe-git.ts, each with why.
 * None of them is a merge, a catch-up, a change worktree's creation, or a read of a change's
 * checkout or the merge's: those all go through it.
 */
const PINNED: Record<string, string> = {
  [`${CLI}/agents/held.ts`]:
    'protected (agents/**): runs inside the pre-merge-commit hook, where git hands it the index',
  [`${CLI}/agents/floors.ts`]: 'protected (agents/**): the same hook, reading the floors it holds',
  [`${CLI}/agents/run.ts`]:
    "protected (agents/**): ape agents run's status, a person's command that then runs an agent there",
  [`${CLI}/create.ts`]:
    "ape create, a person's command: a new product folder it made a moment before",
  [`${CLI}/change-refactor.ts`]: "ape change refactor, which runs that checkout's tests anyway",
  [`${CLI}/server/build.ts`]:
    "ape deploy, a person's command on their own checkout: its status refreshes the index there",
  [`${CLI}/size.ts`]: READS,
  [`${CLI}/coverage.ts`]: READS,
  [`${CLI}/check-secrets.ts`]: READS,
  [`${CLI}/check-boundaries.ts`]: READS,
  [`${CLI}/change-facts.ts`]: READS,
  [`${CLI}/extension/remove.ts`]: READS,
  [`${CLI}/server/deploy-chain.ts`]: READS,
  [`${CLI}/build/android.ts`]: "ape build's archive of a commit, in the person's own checkout",
  [`${CLI}/build/mac.ts`]: "ape build's archive of a commit, in the person's own checkout",
  'packages/build-agent/src/client.ts': "a build's archive of a commit, in the person's checkout",
};
/** Files that name git commands in words or lists a person or a turn reads, and run none. */
const NAMES_ONLY: Record<string, string> = {
  [`${CLI}/server/image-check.ts`]: 'the commands a release image must not hold',
  [`${CLI}/ui/chat/permissions.ts`]: "a turn's allowed commands",
  [`${CLI}/ui/chat/limit-mentions.ts`]: 'the limits it recognises in a command',
  [`${CLI}/ui/chat/limits.ts`]: 'the limits it recognises in a command',
  [`${CLI}/ui/chat/approval-writes.ts`]: 'the limits it recognises in a command',
  [`${CLI}/ui/chat/commit-limits.ts`]: 'the limits it recognises in a command',
  [`${CLI}/ui/chat/approval-folders.ts`]: 'the limits it recognises in a command',
  [`${CLI}/ui/chat/git-pathspecs.ts`]: 'the limits it recognises in a command',
  [`${CLI}/ui/chat/limit-words.ts`]: 'the limits it recognises in a command',
  [`${CLI}/ui/chat/never-ask.ts`]: 'the limits it recognises in a command',
  [`${CLI}/ui/chat/planning-limits.ts`]: "a planning turn's denied commands",
  [`${CLI}/ui/chat/prompt.en.ts`]: "a turn's instructions",
  [`${CLI}/ui/chat/prompt.es.ts`]: "a turn's instructions",
  [`${CLI}/ui/autopilot.ts`]: 'the revert command shown to a person',
  'packages/contracts/src/modules/workbench-autopilot.ts': 'the revert command shown to a person',
};
/** The pinned files that may write an index, move a ref or run a hook, with the reason above. */
const WRITES = [
  `${CLI}/agents/held.ts`,
  `${CLI}/agents/run.ts`,
  `${CLI}/create.ts`,
  `${CLI}/change-refactor.ts`,
  `${CLI}/server/build.ts`,
];
type Lexed = { code: string; strings: { text: string; at: number }[] };
/** Code ending in a word or a closing mark: a `/` after it divides; after anything else, a regex. */
const DIVIDES = /(?:[\w$]|[)\]}'])\s*$/;
const KEYWORD = /\b(?:return|typeof|case|in|of|void|delete|throw|new|yield|await|else|do)\s*$/;
const regexStarts = (code: string) => {
  const end = code.slice(-24);
  return !DIVIDES.test(end) || KEYWORD.test(end);
};
/**
 * A small lexer: the code without its comments, each string (a template's text too) written in
 * it as `'…'`, and each string's text with where it starts. A regular expression becomes `/re/`.
 */
function lex(source: string): Lexed {
  const lexed: Lexed = { code: '', strings: [] };
  const holes: number[] = []; // for each open `${`, the braces open inside it
  let i = 0;
  const put = (text: string) => {
    lexed.strings.push({ text, at: lexed.code.length });
    lexed.code += `'${text.replace(/['\n]/g, ' ')}'`;
  };
  /** A string's text up to `end` (or a line's end for a quote), its escapes taken as written. */
  const text = (end: (index: number) => boolean) => {
    let value = '';
    while (i < source.length && !end(i)) {
      if (source[i] === '\\') i++;
      value += source.charAt(i);
      i++;
    }
    return value;
  };
  /** From inside a template to its closing backtick, or to its next `${`. */
  const template = () => {
    put(text((index) => source[index] === '`' || source.startsWith('${', index)));
    if (source[i] === '`') i++;
    else {
      holes.push(0);
      i += 2;
    }
  };
  while (i < source.length) {
    const char = source.charAt(i);
    if (source.startsWith('//', i)) while (i < source.length && source[i] !== '\n') i++;
    else if (source.startsWith('/*', i)) {
      const close = source.indexOf('*/', i + 2);
      i = close < 0 ? source.length : close + 2;
    } else if (char === "'" || char === '"') {
      i++;
      put(text((index) => source[index] === char || source[index] === '\n'));
      i++;
    } else if (char === '`' || (char === '}' && holes.at(-1) === 0)) {
      if (char === '}') holes.pop();
      i++;
      template();
    } else if (char === '/' && regexStarts(lexed.code)) {
      let inClass = false;
      for (i++; i < source.length && source[i] !== '\n'; i++) {
        if (source[i] === '\\') i++;
        else if (source[i] === '[' || source[i] === ']') inClass = source[i] === '[';
        else if (source[i] === '/' && !inClass) break;
      }
      lexed.code += '/re/';
      i++;
    } else {
      const last = holes.length - 1;
      if (last >= 0 && (char === '{' || char === '}'))
        holes[last] = (holes[last] ?? 0) + (char === '{' ? 1 : -1);
      lexed.code += char;
      i++;
    }
  }
  return lexed;
}

/** A string that is git or git.exe, or a shell command running it (`git …`, `… && git …`). */
const SHELL = /(?:^|[;&|`]\s*)git(?:\.exe)?(?:\s|$)/;
/** A git library run in process (it reads the same config and runs the same hooks). */
const LIBRARY = /^(?:simple-git|isomorphic-git|nodegit)(?:\/|$)/;
/** A type's or object's key (`MergeTools['git']`), which names git without running it. */
const isKey = ({ code }: Lexed, at: number) =>
  /[\w$\])]\s*\[\s*$/.test(code.slice(0, at)) && /^'[^']*'\s*\]/.test(code.slice(at));
const runsGit = (text: string) => {
  const lexed = lex(text);
  return (
    /\bprocess\.env(?:\.GIT\b|\[\s*'GIT'\s*\])/.test(lexed.code) ||
    lexed.strings.some(
      (string) =>
        LIBRARY.test(string.text) || (SHELL.test(string.text) && !isKey(lexed, string.at)),
    )
  );
};
/**
 * Index writes (a refresh too: status, diff, describe), ref moves and hook runs, as git's first
 * word after its `-C`/`-c` pairs and `--` options: in an argument list, a call's arguments
 * (`git(repo, 'status')`) or a shell string. `show` and `log -p` write nothing and run no hook;
 * the textconv drivers they run come from `.git/config`, the class half A closes.
 */
const VERBS =
  'status|diff|describe|stash|checkout|reset|merge|rebase|pull|push|commit|add|update-index|read-tree|update-ref|hook|rm|mv|restore|switch|apply|am|cherry-pick|revert|clean|init|gc|fetch|tag|notes';
const VERB = `(?:'(?:${VERBS})'|'worktree'(?!\\s*,\\s*'list')|'branch'(?!\\s*,\\s*'--show-current'))`;
const OPTIONS = `(?:'-[cC]'\\s*,\\s*(?:[^,()[\\]]|\\([^()]*\\))+,\\s*|'--[^']*'\\s*,\\s*)*`;
const WRITING_CODE = new RegExp(
  `\\[\\s*${OPTIONS}${VERB}|\\b\\w*[gG]it\\w*\\s*\\(\\s*(?:[^,()'[\\]]+,\\s*)?${OPTIONS}${VERB}`,
);
const WRITING_SHELL = new RegExp(
  `(?:^|[;&|\`]\\s*)git(?:\\.exe)?(?:\\s+-[cC]\\s+\\S+)*\\s+(?:${VERBS}|worktree(?!\\s+list)|branch(?!\\s+--show-current))\\b`,
);
const writes = (text: string) => {
  const lexed = lex(text);
  return (
    WRITING_CODE.test(lexed.code) || lexed.strings.some(({ text }) => WRITING_SHELL.test(text))
  );
};

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory())
      return ['node_modules', 'dist', 'test'].includes(entry.name) ? [] : sources(path);
    return /\.(?:ts|tsx|mjs)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}
const files = readdirSync(join(TOP, 'packages'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .flatMap((entry) => {
    try {
      return sources(join(TOP, 'packages', entry.name, 'src'));
    } catch {
      return [];
    }
  })
  .map((path) => ({
    name: relative(TOP, path).replaceAll('\\', '/'),
    text: readFileSync(path, 'utf8'),
  }));

/** git-safety.ts and its users that spawn git with its settings themselves. */
const HELPERS: Record<string, string> = {
  [`${CLI}/git-safety.ts`]: 'the settings every studio git call uses',
  [`${CLI}/git-hold.ts`]: 'the mid-turn hold, which runs no git (its message names git)',
  [`${CLI}/ui/chat/turn-check-run.ts`]: "the after-turn check's git, with git-safety.ts's settings",
  [`${CLI}/ui/chat/turn-check-objects.ts`]: 'readVerified, through turn-check-run.ts',
  [`${CLI}/ui/chat/turn-check.ts`]: 'the after-turn check, through turn-check-run.ts',
  [`${CLI}/prototype/record-look-copy.ts`]: "Record's clean copy, through git-safety.ts's safeGit",
  'packages/cli/src/ui-chat-turn-check.fixture.ts': "the turn-check tests' own repository",
};
/**
 * The pinned files the studio (`ape ui`) imports, each with why it may spawn git itself: a command
 * a person runs, or a pure helper the studio imports without its git.
 */
const STUDIO_PINNED: Record<string, string> = {
  [`${CLI}/agents/held.ts`]: "the studio imports heldPaths only; its git runs in a person's hook",
  [`${CLI}/agents/floors.ts`]: "the studio imports fallen only; its git runs in a person's hook",
  [`${CLI}/change-refactor.ts`]: "ape change refactor, a person's command",
  [`${CLI}/change-facts.ts`]: "ape change's facts, a person's command",
  [`${CLI}/check-boundaries.ts`]: "ape check, a person's command",
  [`${CLI}/check-secrets.ts`]: "ape check-secrets, a person's command",
  [`${CLI}/coverage.ts`]: "ape coverage, a person's command",
  [`${CLI}/size.ts`]: "ape size, a person's command",
};
/** Pinned commands only a person runs, which the studio never imports, each with why. */
const PERSON_RUN: Record<string, string> = {
  [`${CLI}/create.ts`]: 'ape create runs git in the new product folder it made, before any agent',
};
/** The source files `ape ui` imports, from its entry, by their static relative imports. */
function studioFiles(): Set<string> {
  const seen = new Set<string>();
  const next = [`${CLI}/ui/index.ts`];
  while (next.length) {
    const name = next.pop() as string;
    const file = files.find((item) => item.name === name);
    if (!file || seen.has(name)) continue;
    seen.add(name);
    for (const [, path] of file.text.matchAll(/(?:from|import\()\s*'(\.{1,2}\/[^']+\.ts)'/g))
      next.push(relative(TOP, join(TOP, name, '..', path as string)).replaceAll('\\', '/'));
  }
  return seen;
}

describe('every host-side git call in an agent-touched checkout goes through safe-git.ts', () => {
  it('no other source file in any package names git in its code, except the listed ones', () => {
    const listed: Record<string, string> = {
      ...PINNED,
      ...NAMES_ONLY,
      [`${CLI}/safe-git.ts`]: 'the helper itself',
      ...HELPERS,
    };
    const naming = files.filter((file) => runsGit(file.text)).map((file) => file.name);
    expect(naming.filter((name) => !listed[name])).toEqual([]);
    // A listed file that moved to safe-git.ts leaves the list in the same change.
    expect(Object.keys(listed).filter((name) => !naming.includes(name))).toEqual([]);
  });

  it('a studio code path spawns git only through git-safety.ts, or says why', () => {
    const studio = studioFiles();
    expect(studio.size).toBeGreaterThan(300);
    const pinned = Object.keys(PINNED).filter((name) => studio.has(name));
    expect(pinned.sort()).toEqual(Object.keys(STUDIO_PINNED).sort());
    expect(studio.has(`${CLI}/git-safety.ts`)).toBe(true);
    for (const name of Object.keys(PERSON_RUN)) {
      expect(PINNED[name], name).toBeDefined();
      expect(studio.has(name), name).toBe(false);
    }
  });

  it('a pinned file writes no index, moves no ref and runs no hook, unless it says why', () => {
    const writing = files
      .filter((file) => PINNED[file.name] && writes(file.text))
      .map((file) => file.name);
    expect(writing.sort()).toEqual([...WRITES].sort());
    for (const name of writing) expect(PINNED[name], name).not.toBe(READS);
  });

  it('catches git by name, in an argument list, as a shell command or a name for it', () => {
    for (const text of [
      "execFile('git', ['status'])",
      'spawnSync(\n  "git",\n  args)',
      "spawn(process.platform === 'win32' ? 'git.exe' : 'git', args)",
      "run({ command: 'git', args })",
      "exec(['git', 'status'].join(' '))",
      // A template literal's text, written without one: exec(`git ${args}`).
      `exec(${'`'}git $${'{args}'}${'`'})`,
      "spawnSync('sh', ['-c', 'git status'])",
      "spawnSync('sh', ['-c', 'cd app && git commit -m x'])",
      `exec(${'`'}cd $${'{dir}'} && git $${'{verb}'}${'`'})`,
      "const GIT = 'git';",
      "const bin = process.env.GIT ?? 'gitx';",
      "import { simpleGit } from 'simple-git';",
      // A string holding `/*` opens no comment: the call after it is still seen.
      "const glob = 'src/*'; execFile('git', ['status']); const end = '*/';",
      "const re = /'/; execFile('git', args);",
    ])
      expect(runsGit(text), text).toBe(true);
    for (const text of [
      "error: 'Git refused'",
      '// see `git status`',
      '/** run (`git hook run`) */',
      "// execFile('git', ['status'])",
      "/* 'git' */ const url = 'https://example.test/git';",
      "type G = MergeTools['git'];",
      "if (/^git /.test(line)) return 'a digit';",
    ])
      expect(runsGit(text), text).toBe(false);
    for (const text of [
      "git(root, ['status', '--porcelain'])",
      "git(repo, 'status')",
      "git(repo, 'worktree', 'add', dir)",
      "execFileSync('git', ['-C', dir, 'commit', '-m', 'x'])",
      "spawn('git', ['-c', 'core.hooksPath=' + x, '--no-pager', 'merge', ref])",
      "spawnSync('sh', ['-c', 'cd app && git -C . diff'])",
      "git(['describe', '--dirty'])",
    ])
      expect(writes(text), text).toBe(true);
    for (const text of [
      "git(root, ['worktree', 'list'])",
      "git(root, ['show', ref + ':plan.md'])",
      "git(repo, 'rev-parse', 'HEAD')",
      "// git(repo, 'commit')",
      "t('Run git commit later')",
    ])
      expect(writes(text), text).toBe(false);
  });

  it('only safe-git.ts, the Save and its staged hash spawn gitBinary(), with its settings', () => {
    const named = files.filter((file) => /\bgitBinary\(\)/.test(file.text)).map((f) => f.name);
    const users = [`${CLI}/ui/host-save.ts`, `${CLI}/ui/save-git.ts`];
    expect(named.sort()).toEqual([`${CLI}/safe-git.ts`, ...users].sort());
    for (const name of users) {
      const text = files.find((file) => file.name === name)?.text ?? '';
      expect(text, name).toMatch(/hostGitArgs\(/);
      expect(text, name).toMatch(/hostGitEnv\(/);
    }
  });
});
