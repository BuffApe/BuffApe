/**
 * The approval records, `prototype/versions/`, are written only by the studio, each as its own
 * commit; the file tools already deny them. A shell command part that could write there is
 * refused at every level, "Never ask" included: a redirect into the folder (`>`, `>>`, `&>`,
 * `2>`, `>|`); any program that names a path in it and is not a read (`cp`, `mv`, `tee`,
 * `sed -i`, `node -e`, `Set-Content` and every other one). A write aimed at a folder holding
 * the records is approval-folders.ts's, on the turns that keep that rule. A path is read
 * against the shell's folder (`$PWD`, `~+` too), `..` resolved, any case; a pattern, a brace list or
 * a command's output (`$(…)`) that could stand for a folder counts. The reads (`cat`, `ls`,
 * `grep`, `sed -n`, `awk`, `sort`, `git log`, `git show`, `Get-Content` and the rest) run, their
 * output redirected anywhere else too. Plain Node only: the hook runs it.
 */
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { programName } from './command-parts.ts';
import { subcommandAt } from './git-words.ts';
import { sedSuffixes, sedTargets, sedWritesFile } from './sed-scripts.ts';

/** Programs that only read the paths they name (they write only to standard output). */
const READS = new Set(
  [
    'cat ls dir head tail less more grep egrep fgrep rg wc stat file diff cmp jq du realpath cut',
    'readlink basename dirname test [ md5sum sha1sum sha256sum shasum type echo printf cd pushd',
    'popd bat od hexdump strings column nl which where findstr get-content gc get-childitem gci',
    'select-string sls test-path get-item gi resolve-path rvpa get-filehash set-location sl',
    'push-location pop-location write-output write-host find git sed awk gawk sort',
  ].flatMap((line) => line.split(' ')),
);
/** `find`'s actions that write, delete or run something. */
export const FIND_WRITES = /^-(?:delete|exec|execdir|ok|okdir|fprint0?|fprintf|fls)$/;
/** git's subcommands that only read. */
export const GIT_READS = new Set(
  [
    'log show diff status ls-files ls-tree blame annotate cat-file grep rev-parse rev-list',
    'shortlog whatchanged diff-tree diff-index diff-files check-ignore check-attr describe',
    'name-rev show-ref for-each-ref',
  ].flatMap((line) => line.split(' ')),
);
/** git's subcommands that write the working tree's files. */
export const GIT_TREE_WRITES = new Set(
  [
    'checkout restore reset clean stash apply am read-tree checkout-index mv rm switch merge',
    'pull cherry-pick revert rebase',
  ].flatMap((line) => line.split(' ')),
);
/** Programs that write, move or delete the paths they name (and PowerShell's aliases for them). */
export const TREE_WRITES = new Set(
  [
    'cp mv rm rmdir rsync ln install patch dd copy move del erase rd xcopy robocopy ren rename',
    'copy-item cpi move-item mi remove-item ri rename-item rni set-content sc add-content ac',
    'clear-content clc new-item ni out-file tee tee-object',
  ].flatMap((line) => line.split(' ')),
);
/** Programs that run the command after them: the program that reads or writes comes later. */
const RUNNERS = new Set(['env', 'command', 'builtin', 'exec', 'time', 'nohup', 'sudo', 'xargs']);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

/**
 * A segment could be `name`: itself, a pattern (`*`, `v*`, `[pP]rototype`), a brace list
 * (`{a,b}`, `{1..3}`; `{owner}` alone is a word) or a command's output (`$(…)`, backticks). A
 * variable (`$dir`) is left to the text fallback, which reads where it was set.
 */
function couldBe(segment: string, name: string): boolean {
  const lower = segment.toLowerCase();
  if (lower === name) return true;
  if (/\$\(|`|\{[^}]*(?:,|\.\.)[^}]*\}/.test(lower)) return true;
  if (!/[*?[\]]/.test(lower)) return false;
  const pattern = lower
    .replace(/[.+^()|\\]/g, '\\$&')
    .replace(/\[!/g, '[^')
    .replace(/\*+/g, '.*')
    .replace(/\?/g, '.');
  try {
    return new RegExp(`^${pattern}$`).test(name);
  } catch {
    return true;
  }
}

/** A path's segments read against `cwd`; the first `literal` are the shell folder's own. */
export function segmentsOf(path: string, cwd: string) {
  // The shell's folder by name (`$PWD`, `~+`); the one before it (`$OLDPWD`, `~-`) could be any.
  const expanded = path
    .replace(/^(?:\$PWD|\$\{PWD\}|~\+)(?=$|[\\/])/, '.')
    .replace(/^(?:\$OLDPWD|\$\{OLDPWD\}|~-)(?=$|[\\/])/, '/')
    .replace(/^~(?=$|[\\/])/, homedir());
  const split = (text: string) => text.split(/[\\/]+/).filter(Boolean);
  const base = split(resolve(cwd));
  const segments = split(resolve(cwd, expanded));
  let literal = 0;
  while (literal < base.length && segments[literal] === base[literal]) literal++;
  const could = (index: number, name: string) => {
    const segment = segments[index] as string;
    return index < literal ? segment.toLowerCase() === name.toLowerCase() : couldBe(segment, name);
  };
  return { base, segments, could };
}

/** A path that is, or lies in, `prototype/versions`. */
export function inVersions(path: string, cwd: string): boolean {
  const { segments, could } = segmentsOf(path, cwd);
  return segments.some(
    (_, index) =>
      index + 1 < segments.length && could(index, 'prototype') && could(index + 1, 'versions'),
  );
}

/**
 * A word's paths: the word, what follows an `=`, `:` or `,` in it (`HEAD:prototype/…`,
 * `--target=…`), and each of its own words (a script's `w file`); an option is read only after
 * its `=`.
 */
export function wordPaths(word: string): string[] {
  const pieces = [
    ...(word.startsWith('-') ? [] : [word, ...word.split(/\s+/)]),
    ...word.split(/[=:,]/).slice(1),
  ];
  return pieces
    .map((piece) => piece.replace(/^[<>|&(@"'{]+/, '').replace(/[,;)"'}]+$/, ''))
    .filter(Boolean);
}
export const names = (word: string, cwd: string) =>
  wordPaths(word).some((path) => inVersions(path, cwd));

/** A path that spells out `prototype/versions` by name, `..` resolved; patterns don't count. */
const namesLiterally = (path: string, cwd: string) => {
  const segments = segmentsOf(path, cwd).segments.map((segment) => segment.toLowerCase());
  return segments.some((name, index) => name === 'prototype' && segments[index + 1] === 'versions');
};

/** The paths a part's redirects write to: `>x`, `> x`, `2>> x`, `&> x`, `>& x`, not `>&2`. */
function redirectTargets(words: string[]): string[] {
  const targets: string[] = [];
  words.forEach((word, index) => {
    const at = word.lastIndexOf('>');
    if (at < 0) return;
    let rest = word.slice(at + 1).replace(/^\|/, '');
    const both = rest.startsWith('&');
    if (both) rest = rest.slice(1);
    // `>&2`, `>&-`: a copy of another output, not a file.
    if (both && rest && /^\d*-?$/.test(rest)) return;
    const target = rest || words[index + 1];
    if (target && !(both && /^\d+-?$/.test(target))) targets.push(target);
  });
  return targets;
}

/** The index of the part's program: after `NAME=value` settings and runners (`env`, `xargs`). */
export function programAt(words: string[]): number {
  let index = 0;
  while (index < words.length) {
    const word = words[index] as string;
    if (ASSIGNMENT.test(word)) index++;
    else if (RUNNERS.has(programName(word))) {
      index++;
      while ((words[index] ?? '').startsWith('-')) index++;
    } else return index;
  }
  return index;
}

/** The part only reads the paths it names: a read program, with none of its writing options. */
export function onlyReads(words: string[]): boolean {
  const at = programAt(words);
  const name = programName(words[at] ?? '');
  if (!READS.has(name)) return false;
  const rest = words.slice(at + 1);
  if (name === 'find') return !rest.some((word) => FIND_WRITES.test(word));
  // `sed -i` edits in place and a `w` command writes; awk can print to a file or a program.
  if (name === 'sed')
    return (
      !sedWritesFile(rest) &&
      !rest.some((word) => /^(?:-[a-zA-Z]*i|--in-place)/.test(word) || /\b[wW]\s/.test(word))
    );
  if (name === 'awk' || name === 'gawk')
    return !rest.some((word) => /[>|]|system\s*\(|-i\s*inplace/.test(word));
  if (name === 'sort') return !rest.some((word) => /^(?:-[a-zA-Z]*o|--output)/.test(word));
  if (name !== 'git') return true;
  const sub = subcommandAt(words, at + 1)?.name;
  return !!sub && GIT_READS.has(sub) && !rest.some((word) => /^--output(?:=|$)/.test(word));
}

/**
 * True when a part's words could write into `prototype/versions` itself; a write aimed at a
 * folder holding it is approval-folders.ts's, on the turns that keep that rule.
 */
export function approvalWrite(words: string[], cwd: string): boolean {
  if (redirectTargets(words).some((target) => names(target, cwd))) return true;
  const at = programAt(words);
  const named =
    words.some((word) => names(word, cwd)) ||
    sedSuffixes(words, at).some((suffix) => names(suffix, cwd)) ||
    sedTargets(words, at).some((target) => namesLiterally(target, cwd));
  if (!named) return false;
  return !onlyReads(words);
}
