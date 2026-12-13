/**
 * A design turn on Autopilot (design or validation work at the `auto` level, "Never ask" or not;
 * a level the hook was not told, or does not know, counts as Autopilot) never makes a commit or
 * moves a branch: the studio saves its work, and an approval is a commit only the studio makes.
 * So git's ways to do either are refused there: `commit`, `commit-tree`, `update-ref`, `merge`,
 * `cherry-pick`, `revert`, `rebase`, `am`, `pull`, `fast-import`, `hash-object`, `replace`,
 * `filter-branch`, `stash` (but `stash list` and `stash show`), `reset` to a commit,
 * `branch -f`/`-M`/`-C`, `checkout -B`, `switch -C`, `fetch` into a branch (`x:y`), and git run
 * with configuration made for the call (`-c alias.x=…`, `-c include.path=…`, `git config
 * alias.x …`, `GIT_CONFIG_GLOBAL=…`, `HOME=…`). `push` is refused at every level already. Reads
 * (`git log`, `git show`, `git status`, `git diff`) run; coding turns, which commit in their own
 * change tree, are not touched. The text fallback sends the person's card a command that names
 * git and one of those subcommands, unless the parse read every git in it and none commits. Plain Node only.
 */
import { commandParts, ESCAPE, partWords, programName, type Shell } from './command-parts.ts';
import { wrappedScripts } from './command-wrappers.ts';
import { subcommandAt } from './git-words.ts';

/** What the hook knows of its turn: the work (`design`) and the level (`auto`). */
export interface Turn {
  work: string;
  level: string;
  /** The product's root folder, when the hook was told it. */
  root?: string;
  /**
   * Never ask, at any level: a download is no limit there, so the reading goes on past it and a
   * download word can never stand in for the rest of the command (never-ask.ts). No person is
   * asked, so the turns that make no commit hold as on Autopilot.
   */
  neverAsk?: boolean;
}

const DESIGN = new Set(['design', 'validation']);
const PLANNING = new Set(['planning', 'loop']);
const BELOW_AUTOPILOT = new Set(['guide', 'review', 'lead']);
/**
 * No person is asked: on Autopilot, at a level the hook was not told or does not know, or with
 * Never ask (Skip permission prompts) at any level.
 */
const autopilot = (turn: Turn) => !BELOW_AUTOPILOT.has(turn.level) || turn.neverAsk === true;
/**
 * A turn that writes the product's own folder, whose files the studio saves: design and
 * validation at any level, planning and loop when no person is asked (otherwise they write plan/
 * only).
 */
export const designWork = (turn?: Turn) =>
  !!turn && (DESIGN.has(turn.work) || (PLANNING.has(turn.work) && autopilot(turn)));
/**
 * The turns that make no commit: design, validation, planning and loop when no person is asked
 * (on Autopilot, or with Never ask).
 */
export const designAutopilot = (turn?: Turn) =>
  !!turn && (DESIGN.has(turn.work) || PLANNING.has(turn.work)) && autopilot(turn);

export const COMMITS = [
  'commit',
  'commit-tree',
  'update-ref',
  'merge',
  'cherry-pick',
  'revert',
  'rebase',
  'am',
  'pull',
  'fast-import',
  'hash-object',
  'replace',
  'filter-branch',
  'filter-repo',
];
const COMMIT_SET = new Set(COMMITS);
/** Configuration that could turn a word into another command: an alias, an included file. */
const CONFIG = /(?:^|[\s=])(?:alias|include|includeif)\./i;
/** Settings before git that make it read another configuration. */
const CONFIG_ENV =
  /^(?:GIT_CONFIG(?:_GLOBAL|_SYSTEM|_PARAMETERS|_KEY_\d+)?|HOME|XDG_CONFIG_HOME)=/i;

/** The words after a subcommand, up to `--`. */
const argsOf = (words: string[], at: number) => {
  const rest = words.slice(at + 1);
  const end = rest.indexOf('--');
  return end < 0 ? rest : rest.slice(0, end);
};

/** A subcommand that moves a branch with these words: `stash`, `reset <c>`, `branch -f` … */
function movesBranch(name: string, args: string[]): boolean {
  const flags = args.filter((word) => word.startsWith('-'));
  if (name === 'stash') return !['list', 'show'].includes(args[0] ?? '');
  if (name === 'reset') return args.some((word) => !word.startsWith('-'));
  if (name === 'branch')
    return flags.some((flag) => /^(?:-[a-zA-Z]*[fMC]|--force|--copy|--move)/.test(flag));
  if (name === 'checkout') return flags.some((flag) => /^-[a-zA-Z]*B/.test(flag));
  if (name === 'switch') return flags.some((flag) => /^(?:-[a-zA-Z]*C|--force-create)/.test(flag));
  if (name === 'fetch') return args.some((word) => !word.startsWith('-') && word.includes(':'));
  // `git subtree add|merge|pull` commit; `split --rejoin` does too.
  if (name === 'subtree')
    return (
      ['add', 'merge', 'pull'].includes(args.find((w) => !w.startsWith('-')) ?? '') ||
      args.includes('--rejoin')
    );
  return false;
}

/** True when a part's words make a commit or move a branch with git. */
export function commitWords(words: string[]): boolean {
  const git = words.findIndex((word) => programName(word) === 'git');
  if (git < 0) return false;
  const configured = words.slice(0, git).some((word) => CONFIG_ENV.test(word));
  return words.some((word, index) => {
    if (programName(word) !== 'git') return false;
    const sub = subcommandAt(words, index + 1);
    if (!sub) return false;
    // Another configuration counts only where a subcommand could commit through it.
    if (configured && !KNOWN.has(sub.name)) return true;
    const options = words.slice(index + 1, sub.at);
    if (options.some((option) => CONFIG.test(option))) return true;
    if (sub.name === 'config') return words.slice(sub.at + 1).some((rest) => CONFIG.test(rest));
    return COMMIT_SET.has(sub.name) || movesBranch(sub.name, argsOf(words, sub.at));
  });
}

const GIT = /(?<![\w.])git(?![\w-])/i;
const MOVES = 'stash|reset|branch|checkout|switch|fetch';
// `am` is left out of the text: as a word it is too common.
const VERBS = new RegExp(
  `(?<![\\w./\\\\-])(?:${COMMITS.filter((verb) => verb !== 'am').join('|')}|${MOVES})(?![\\w./\\\\-])|(?<![\\w-])(?:alias|include)\\.`,
  'i',
);

/** git's own subcommands that neither commit nor move a branch as such; another may be an alias. */
const KNOWN = new Set(
  [
    'log show diff status ls-files ls-tree blame annotate cat-file grep rev-parse rev-list',
    'shortlog whatchanged diff-tree diff-index diff-files check-ignore check-attr describe',
    'name-rev show-ref for-each-ref add mv rm restore checkout switch branch tag stash reset',
    'fetch remote config init clone worktree clean apply format-patch bisect reflog notes',
    'help version count-objects fsck gc prune var verify-commit verify-tag archive bundle',
    'submodule sparse-checkout lfs range-diff difftool mergetool merge-base merge-tree subtree',
    'ls-remote cherry show-branch check-ref-format check-mailmap get-tar-commit-id column',
    'interpret-trailers verify-pack count-objects merge-file mktree pack-refs maintenance',
  ].flatMap((line) => line.split(' ')),
);
/** Settings anywhere in a command that make git read another configuration. */
const CONFIG_SET =
  /(?:^|[\s;&|(])(?:export\s+|set\s+|\$env:)?(?:HOME|XDG_CONFIG_HOME|GIT_CONFIG\w*)\s*=/i;

/**
 * The parse found git and read each one: a subcommand of git's own that neither commits nor
 * moves a branch (`git log --grep merge | grep revert`; not an alias such as `git ci`), in the
 * command and the scripts it hands on.
 */
function gitAllRead(command: string, shell: Shell, depth = 0): boolean | undefined {
  let found: boolean | undefined;
  for (const part of commandParts(command, shell)) {
    const words = partWords(part, ESCAPE[shell]);
    for (const [index, word] of words.entries()) {
      if (programName(word) !== 'git') continue;
      const sub = subcommandAt(words, index + 1)?.name ?? '';
      if ((sub && !KNOWN.has(sub)) || commitWords(words)) return false;
      found = true;
    }
    for (const { script, shell: inside } of depth < 4 ? wrappedScripts(words, 32) : []) {
      const inner = gitAllRead(script, inside, depth + 1);
      if (inner === false) return false;
      found ||= inner;
    }
  }
  return found;
}

/**
 * The fallback: git with a configuration set anywhere in the command (`export HOME=…`,
 * `$env:GIT_CONFIG_GLOBAL=…`) is refused; git with a subcommand that is not git's own (an
 * alias), or text naming git and a subcommand that commits where the parse could not read every
 * git, goes to the card.
 */
export function commitText(command: string, shell: Shell): 'deny' | 'ask' | undefined {
  const joined = command.replace(/[\\`^]\r?\n/g, '');
  const plain = joined.replace(/['"`^]/g, '').replace(/\\(?=[\w.])/g, '');
  const texts = [joined, plain];
  if (!texts.some((text) => GIT.test(text))) return;
  const read = gitAllRead(command, shell);
  if (read === true) return;
  // Another configuration set anywhere counts only beside a git that could commit through it.
  if (texts.some((text) => CONFIG_SET.test(text))) return 'deny';
  if (read === false || texts.some((text) => VERBS.test(text))) return 'ask';
}
