import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { crossedLimit } from './commands/ui/chat/limits.ts';

// git reads a pathspec with wildmatch, where `*`, `?` and `[…]` also match `/`: a git part that
// writes the working tree is refused when a pathspec could reach the approval records.
const cwd = resolve('/work/product');
const DESIGN = { work: 'design', level: 'auto' };
const ORDINARY = { work: 'build', level: 'auto' };
// A design turn on Autopilot also refuses `git stash` as a commit (commit-limits.ts).
const REVIEW = { work: 'design', level: 'review' };
const bash = (command: string, turn?: typeof DESIGN, from = cwd) =>
  crossedLimit('Bash', { command }, from, turn);

const REFUSED: [string, string?][] = [
  ["git rm 'prototype*C-001.json'"],
  ["git rm -r 'proto*'"],
  ["git rm '*.json'"],
  ["git checkout -- '*C-001*'"],
  ["git restore 'p?ototype/*'"],
  ["git clean -f 'prototype/v*'"],
  ["git rm ':(icase)PROTOTYPE*'"],
  ["git rm ':/prototype*'", join(cwd, 'plan')],
  ["git rm -- '*'"],
  ["git stash push -- 'prototype*'"],
  ["git rm 'prototype\\*\\C-001.json'"],
  ["git rm ':(glob)prototype/*/x.json'"],
  ["git rm '../prototype*'", join(cwd, 'plan')],
  ["git rm 'prototyp[a-z]/versions'"],
  ["git rm 'prototype[!a]versions/x.json'"],
  ["git checkout -m -- ':(glob)**/C-001.json'"],
  ["git rm ':(bogus)x*'"],
];
const ALLOWED = [
  "git rm 'src/*.ts'",
  "git checkout -- 'plan/*.md'",
  "git rm ':(literal)prototype*'",
  "git rm ':(glob)src/*.ts'",
  "git rm ':(glob)proto*/x'",
  "git rm ':!prototype/*'",
  "git rm ':(exclude)prototype*'",
  "git log -- '*.json'",
  "git add '*.json'",
  "git stash push -m 'wip*' -- src/a.ts",
];

describe('git pathspecs that could reach the approval records', () => {
  it.each(REFUSED)('refuses %s on ordinary and design turns', (command, from) => {
    for (const turn of [undefined, ORDINARY, DESIGN, REVIEW])
      expect(bash(command, turn, from), `${command} ${turn?.work}`).toMatchObject({
        decision: 'deny',
        kind: 'approval',
      });
  });

  it.each(ALLOWED)('allows %s', (command) => {
    for (const turn of [undefined, ORDINARY, REVIEW])
      expect(bash(command, turn), `${command} ${turn?.work}`).toBeUndefined();
  });

  it('asks when the pathspecs are in a file', () => {
    for (const command of [
      'git rm --pathspec-from-file=list',
      'git restore --pathspec-from-file list',
    ])
      expect(bash(command)).toMatchObject({
        decision: 'ask',
        kind: 'unsure',
        unsure: 'mention',
        mention: 'prototype/versions',
      });
  });

  it('refuses a deny that an ask would hide', () => {
    expect(bash('git stash push --pathspec-from-file=list', DESIGN)).toMatchObject({
      decision: 'deny',
      kind: 'commit',
    });
    expect(bash(String.raw`git rm -r --pathspec-from-file=l pr\ototype`, REVIEW)).toMatchObject({
      decision: 'deny',
      kind: 'approval',
    });
  });

  it("reads POSIX classes and wildmatch's escape", () => {
    for (const command of [
      "git rm 'prototyp[[:alpha:]]/versions/C-001.json'",
      "git rm 'prototyp[[:lower:]]/versions/C-001.json'",
      "git rm 'prototype[[:punct:]]versions/C-001.json'",
      "git rm 'prototyp[]e]/versions/C-001.json'",
      "git rm 'prototyp[^x]/versions/C-001.json'",
      "git rm 'prototyp[[:bogus:]]/versions/C-001.json'",
      String.raw`git rm 'prototyp\e*'`,
      String.raw`git rm 'p\rototype/v*'`,
    ])
      expect(bash(command), command).toMatchObject({ decision: 'deny', kind: 'approval' });
    expect(bash("git rm 'prototyp[[:digit:]]/versions/C-001.json'")).toBeUndefined();
  });
});

describe("with the product's root known", () => {
  const root = cwd;
  const above = resolve(cwd, '..');
  const turn = { ...ORDINARY, root };
  const from = (command: string, folder: string) => crossedLimit('Bash', { command }, folder, turn);

  it('reads a pattern against the exact records folder', () => {
    for (const command of [
      "git rm 'product/*.json'",
      "git checkout -- 'product/*'",
      "cd .. && git rm 'product/*.json'",
    ])
      expect(from(command, command.startsWith('cd') ? cwd : above), command).toMatchObject({
        decision: 'deny',
        kind: 'approval',
      });
    expect(from("git -C .. rm 'product/*.json'", cwd)).toMatchObject({ decision: 'deny' });
    expect(from("git rm ':/prototype*'", join(cwd, 'plan'))).toMatchObject({ decision: 'deny' });
    expect(from("git rm '*.json'", cwd)).toMatchObject({ decision: 'deny' });
  });

  it('lets a pattern that cannot reach it run', () => {
    for (const command of [
      "git rm 'src/*.ts'",
      "git -C src rm '*.ts'",
      "git checkout -- 'plan/*.md'",
      "git rm 'other/*.json'",
    ])
      expect(from(command, cwd), command).toBeUndefined();
    expect(from("git rm 'other/*.json'", above)).toBeUndefined();
  });

  it('lets records sit anywhere below the pattern when the folder is unknown', () => {
    for (const command of [
      "cd $X && git rm 'src/*'",
      "git -C 'sub*' rm '*'",
      "git --work-tree=w rm '*.json'",
    ])
      expect(from(command, cwd), command).toMatchObject({ decision: 'deny', kind: 'approval' });
  });

  it("refuses the records of a change's worktree, below the root", () => {
    const tree = join(cwd, '.ape', 'worktrees', 'c1');
    expect(from("git rm 'prototype*C-001.json'", tree)).toMatchObject({ decision: 'deny' });
    expect(from("git -C .ape/worktrees/c1 rm 'prototype*C-001.json'", cwd)).toMatchObject({
      decision: 'deny',
    });
  });

  it('counts only the folder and its .json files: the records (commands/prototype/prune.ts)', () => {
    for (const command of [
      "git rm '*'",
      "git rm '*.json'",
      "git rm '*C-001*'",
      "git rm 'prototype*'",
    ])
      expect(from(command, cwd), command).toMatchObject({ decision: 'deny', kind: 'approval' });
    for (const command of ["git checkout -- '*.ts'", "git restore '*.css'", "git rm '*.md'"])
      expect(from(command, cwd), command).toBeUndefined();
    // A path that names the folder is still refused by its name.
    expect(from("git rm 'prototype/versions/x.ts'", cwd)).toMatchObject({ decision: 'deny' });
  });
});

describe('runners and a trailing slash', () => {
  it('finds git after a runner that takes a value', () => {
    for (const command of [
      "timeout 5 git rm 'proto*'",
      "nice -n 5 git rm 'proto*'",
      "xargs -n 1 git rm 'proto*'",
      "xargs -I {} git rm 'proto*'",
    ])
      expect(bash(command), command).toMatchObject({ decision: 'deny', kind: 'approval' });
    expect(bash("timeout 5 git rm 'src/*.ts'")).toBeUndefined();
  });

  it('reads the records folder written with a trailing /', () => {
    for (const command of ["git clean -fd 'prototype/v*/'", "git clean -fd ':(glob)prototype/*/'"])
      expect(bash(command), command).toMatchObject({ decision: 'deny', kind: 'approval' });
  });
});

describe('the root and the shell folder spelled differently', () => {
  const folder = mkdtempSync(join(tmpdir(), 'hgg-'));
  const long = realpathSync.native(folder);
  const refused = (command: string, at: string, root: string) =>
    crossedLimit('Bash', { command }, at, { ...ORDINARY, root });
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  it('reads a short or linked root as the folder it names', () => {
    // On Windows the temp folder is often an 8.3 name (`ALPHAO~1`); elsewhere it may be a link.
    const above = resolve(long, '..');
    const command = `git rm '${basename(long)}/*.json'`;
    expect(refused(command, above, folder)).toMatchObject({ decision: 'deny', kind: 'approval' });
    expect(refused("git rm 'src/*.json'", long, folder)).toBeUndefined();
  });

  it.runIf(process.platform === 'win32')("reads Git Bash's /c/ folder as C:/", () => {
    const bash = `/${long[0]?.toLowerCase()}${long.slice(2).replaceAll('\\', '/')}`;
    const above = bash.replace(/\/[^/]+$/, '');
    const command = `git rm '${basename(long)}/*.json'`;
    expect(refused(command, above, long)).toMatchObject({ decision: 'deny', kind: 'approval' });
    expect(refused("git rm 'src/*.json'", bash, long)).toBeUndefined();
  });
});
