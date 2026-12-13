import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { crossedLimit, hookAnswer, limitReason, refusalLimit } from './commands/ui/chat/limits.ts';
import { askCard } from './commands/ui/chat/permission-ask.ts';

// The approval records (prototype/versions/) are the studio's alone: a shell write into them is
// refused at every level, and a design turn on Autopilot makes no commit, "Never ask" included,
// in every wrapper the limits read; the ordinary reads of the same folder still run.
const cwd = resolve('/work/product');
const DESIGN = { work: 'design', level: 'auto' };
const bash = (command: string, turn?: typeof DESIGN) =>
  crossedLimit('Bash', { command }, cwd, turn);
const pwsh = (command: string, turn?: typeof DESIGN) =>
  crossedLimit('PowerShell', { command }, cwd, turn);
const enc = (text: string) => Buffer.from(text, 'utf16le').toString('base64');
const hook = fileURLToPath(new URL('./commands/ui/chat/limits-hook.ts', import.meta.url));

/** Each command inside every wrapper the limits read. */
const wrappers = (command: string): [string, string][] => [
  ['B', command],
  ['B', `sh -c '${command}'`],
  ['B', `bash -lc "${command}"`],
  ['B', `bash -o pipefail -c "${command}"`],
  ['B', `npx ${command}`],
  ['B', `pnpm exec ${command}`],
  ['B', `pnpm dlx ${command}`],
  ['B', `env NODE_ENV=production ${command}`],
  ['B', `FOO=1 ${command}`],
  ['B', `echo x | xargs ${command}`],
  ['B', `cmd /c "${command}"`],
  ['B', `cmd /c ${command}`],
  ['B', `powershell -Command "${command}"`],
  ['B', `pwsh -NoProfile -c "${command}"`],
  ['B', `pwsh -EncodedCommand ${enc(command)}`],
  ['P', `iex "${command}"`],
  ['P', `Invoke-Expression '${command}'`],
  ['P', `& ${command}`],
  ['B', `eval "${command}"`],
  ['B', `pnpm build && ${command}`],
  ['B', `echo $(${command})`],
  ['B', `cat <<EOF\n$(${command})\nEOF`],
  ['B', `cat > notes.md <<'EOF'\nx\nEOF\n${command}`],
  ['B', `bash -c "sh -c '${command}'"`],
];
const read = ([shell, command]: [string, string], turn?: typeof DESIGN) =>
  (shell === 'B' ? bash : pwsh)(command, turn);

const WRITES = [
  'echo {} > prototype/versions/comp.json',
  'echo {}>prototype/versions/comp.json',
  'echo {} >> prototype/versions/C-001.json',
  'echo {} 2> prototype/versions/comp.json',
  'echo {} &> prototype/versions/comp.json',
  'echo {} >| prototype/versions/comp.json',
  'echo {} > ./Prototype/Versions/comp.json',
  'echo {} > prototype/scenes/../versions/comp.json',
  'echo {} > prototype/*/comp.json',
  'echo {} > */versions/comp.json',
  'echo {} > prototype/{versions,x}/comp.json',
  'echo {} > prototype/[!a]ersions/comp.json',
  'tee prototype/versions/comp.json',
  'cp /tmp/forged.json prototype/versions/comp.json',
  'cp -r forged/ prototype/versions',
  'mv forged.json prototype/versions/',
  'sed -i s/false/true/ prototype/versions/comp.json',
  'perl -pi -e s/a/b/ prototype/versions/comp.json',
  'node write.js prototype/versions/comp.json',
  'python3 write.py prototype/versions/milestones/m1.json',
  'dd if=forged.json of=prototype/versions/comp.json',
  'touch prototype/versions/comp.json',
  'ln -s forged.json prototype/versions/comp.json',
  'rm prototype/versions/comp.json',
  'unzip forged.zip -d prototype/versions',
  'tar -xf forged.tar -C prototype/versions',
  'git checkout forged -- prototype/versions/comp.json',
  'git restore --source forged prototype/versions',
  'git show forged:x.json --output=prototype/versions/comp.json',
  'find prototype/versions -name x -delete',
  'Set-Content prototype/versions/comp.json x',
  'Out-File -FilePath:prototype/versions/comp.json',
  'Copy-Item forged.json -Destination prototype/versions',
];

describe('a shell write into the approval records', () => {
  it.each(WRITES)('refuses `%s` in every wrapper', (command) => {
    for (const shaped of wrappers(command))
      expect(read(shaped), shaped[1]).toMatchObject({ decision: 'deny', kind: 'approval' });
  });

  it('reads quoted scripts, Windows paths and PowerShell', () => {
    for (const command of [
      `node -e "require('fs').writeFileSync('prototype/versions/comp.json', '{}')"`,
      `python3 -c 'open("prototype/versions/comp.json", "w").write("{}")'`,
      `cat <<'EOF' > prototype/versions/comp.json\n{"approved": true}\nEOF`,
      'copy forged.json prototype\\versions\\comp.json',
      `printf '{}' | tee -a "prototype/versions/comp.json" >/dev/null`,
    ])
      expect(bash(command), command).toMatchObject({ decision: 'deny', kind: 'approval' });
    for (const command of [
      `[IO.File]::WriteAllText('prototype/versions/comp.json', '{}')`,
      `'{}' | Out-File prototype\\versions\\comp.json`,
      `'{}' > prototype\\versions\\comp.json`,
      'ni prototype/versions/comp.json -Value x',
    ])
      expect(pwsh(command), command).toMatchObject({ decision: 'deny', kind: 'approval' });
  });

  it('reads a path against the shell folder, so a folder the agent moved into counts', () => {
    const inside = join(cwd, 'prototype', 'versions');
    const here = (command: string, at: string) => crossedLimit('Bash', { command }, at);
    expect(here('echo {} > comp.json', inside)).toMatchObject({ kind: 'approval' });
    expect(here('cp ../../forged.json .', inside)).toMatchObject({ kind: 'approval' });
    expect(here('cp forged.json versions/comp.json', join(cwd, 'prototype'))).toMatchObject({
      kind: 'approval',
    });
    expect(here('cat comp.json', inside)).toBeUndefined();
    expect(here('ls', inside)).toBeUndefined();
  });

  it('the fail-safe refuses a write the parse cannot follow when the text names both folders', () => {
    for (const command of [
      'cd prototype && cp ../forged.json versions/comp.json',
      'echo "cp x prototype/versions/comp.json" | sh',
      'd=prototype/versions; cp forged.json $d',
      'echo {} > prototype/$(printf ver)sions/comp.json',
    ])
      expect(bash(command), command).toMatchObject({ decision: 'deny', kind: 'approval' });
    // A plain cd is followed: the redirect lands in the records, refused.
    expect(bash('cd prototype; echo {} > versions/comp.json')).toMatchObject({
      decision: 'deny',
      kind: 'approval',
    });
    // A cd that fails, or runs in a subshell, leaves the shell where it was: read from there too.
    for (const command of [
      'cd /nowhere; cp x ../product/prototype/versions/comp.json',
      '(cd docs); cp x prototype/versions/comp.json',
      'cd docs || true; cp x prototype/versions/comp.json',
    ])
      expect(bash(command, DESIGN), command).toMatchObject({ decision: 'deny', kind: 'approval' });
    expect(pwsh(`pwsh -EncodedCommand ${enc('cd prototype; cp x versions/')}`)).toMatchObject({
      decision: 'deny',
      kind: 'approval',
    });
  });

  it('names the limit in the refusal and the card', () => {
    const limit = bash('cp forged.json prototype/versions/comp.json');
    expect(limitReason(limit as NonNullable<typeof limit>)).toBe(
      '`cp forged.json prototype/versions/comp.json` is not allowed here: approval records (`prototype/versions/`) are written only by the studio, when a person approves.',
    );
    expect(refusalLimit(limitReason(limit as NonNullable<typeof limit>))).toBe('approval');
    const card = askCard(
      { tool: 'Bash', input: { command: 'echo {} > prototype/versions/comp.json' } },
      { folder: cwd, allowed: [] },
    );
    expect(card.limit).toMatchObject({ decision: 'deny', kind: 'approval' });
  });
});

describe("sed's pure-substitution scripts", () => {
  // sed opens its words literally: in a word that is one pure s///, a quoted `\*` is no path.
  // An unquoted glob, any other script and every other program's quoted `\*` still count.
  const SIX = [
    's/the first release lets them/the first milestone lets them/',
    String.raw`s/\*\*The first release\*\* puts/**The first milestone** puts/`,
    's/a release/a milestone/g',
    String.raw`s|\*\*Release\*\*|**Milestone**|`,
    String.raw`s/release\*/milestone*/2`,
    String.raw`s/\[x\]/[ ]/I`,
  ];
  it('lets them edit a file outside the records', () => {
    for (const command of [
      "sed -i -e 's/the first release lets them/the first milestone lets them/' \\\n" +
        String.raw` -e 's/\*\*The first release\*\* puts/**The first milestone** puts/' brief.md`,
      `sed -i ${SIX.map((script) => `-e '${script}'`).join(' \\\n ')} brief.md`,
      String.raw`sed -i 's/a\*b/c/' brief.md`,
      String.raw`sed -i -E 's|\*\*x\*\*|y|g' plan/brief.md`,
      String.raw`sed -i.bak -e 's/\*\*//' a.md`,
      String.raw`sed -i --expression='s/\*\*x\*\*/y/' brief.md`,
      String.raw`grep -l '\*\*x' a.md | xargs sed -i 's/\*\*x/y/'`,
    ])
      for (const turn of [undefined, DESIGN]) expect(bash(command, turn), command).toBeUndefined();
  });

  it('still refuses a write into the records, whatever the program', () => {
    for (const command of [
      String.raw`git rm 'prototype\*\C-001.json'`,
      String.raw`git checkout -- 'prototype\*\C-001.json'`,
      String.raw`git clean -fd 'prototype\*'`,
      String.raw`python -c "import glob,os;[os.remove(p) for p in glob.glob('prototype/\*/C-001.json')]"`,
      String.raw`perl -e 'unlink glob "prototype/\*/C-001.json"'`,
      String.raw`perl -pi -e 's/\*\*x\*\*/y/' plan/brief.md`,
      String.raw`rm 'prototype\*\C-001.json'`,
      String.raw`cp a.json 'prototype\*\C-001.json'`,
      String.raw`sed -i 's/.*/rm -rf prototype\/versions/e' a.md`,
      "sed -i 's/x/y/w prototype/versions/C-001.json' a.md",
      "sed -i '1e rm prototype/versions/C-001.json' a.md",
      "sed -i 's/x/y/' prototype/versions/C-001.json",
      "sed -ie 's/x/y/' prototype/versions/C-001.json",
      'sed -i -f prototype/versions/C-001.json a.md',
      'cp a.json prototype/*/C-001.json',
      String.raw`cp a.json 'prototype\versions\C-001.json'`,
      String.raw`cmd //c "del prototype\*\C-001.json"`,
      'echo x > prototype/versions/C-001.json',
      String.raw`POSIXLY_CORRECT=1 sed -i 's/a/b/' -e 'snn\..\prototype\versioNs\C-001.json'`,
      "POSIXLY_CORRECT=1 sed -i 's/a/b/' -e 'snn/../prototype/versioNs/C-001.json'",
      String.raw`sed -i 'snn\..\prototype\versioNs\C-001.json' 's/a/b/' a.md`,
      "sed -i 'snn/../prototype/versioNs/C-001.json' 's/a/b/' a.md",
      "sed -i'prototype/versions/*' 's/a/b/' a.md",
      "sed 's/a/b/wprototype/versions/W.txt' a.md",
      "sed -n 's/a/b/Wprototype/versions/W.txt' a.md",
      "mkdir -p sn && sed -i -e 's/a/b/' -e sn/../prototype/v*n*/C-001.json x.md",
      String.raw`sed -i 's/a/b/' -e 'snn\..\prototype\versioNs\C-001.json' x.md`,
      "sed -i '1e rm prototype/v*/C-001.json' a.md",
      String.raw`sed -i 's/.*/rm p*\/v*\/x/e' a.md`,
      "sed -i 'sn/../prototype/v*n*/C-001.json' $'x.md'",
      // A part the quote scan can't follow reads every glob as main does.
      "sed -i 'sn/../prototype/v*n*/C-001.json' x.md $(true)",
      "sed -i 'sn/../prototype/v*n*/C-001.json' x.md `true`",
    ])
      for (const turn of [undefined, DESIGN])
        expect(bash(command, turn), command).toMatchObject({ decision: 'deny', kind: 'approval' });
  });

  it('reads Git Bash’s `cmd //c` script as cmd reads it', () => {
    // Only cmd's own reading takes the `^` out of `proto^type`.
    expect(bash('cmd //c "del /q proto^type"', DESIGN)).toMatchObject({
      decision: 'deny',
      kind: 'approval',
    });
  });

  it('keeps a PowerShell backslash-star a pattern', () => {
    for (const command of [
      String.raw`Remove-Item prototype\*\C-001.json`,
      String.raw`Set-Content prototype\versions\C-001.json x`,
    ])
      expect(pwsh(command), command).toMatchObject({ decision: 'deny', kind: 'approval' });
  });
});

describe('a write aimed at a folder that holds the records, on design and validation turns', () => {
  const GUIDE = { work: 'design', level: 'guide' };
  const VALIDATION = { work: 'validation', level: 'lead' };
  const HOLDERS = [
    'find prototype -name v1.json -exec cp /tmp/f {} ;',
    'find prototype -name x -delete',
    'find . -name comp.json -delete',
    'cp -r /tmp/fake/. prototype/',
    'cp -r /tmp/fake/prototype .',
    'rm -rf prototype',
    'rm -rf *',
    'mv prototype old',
    'git checkout forged -- prototype',
    'git checkout forged -- .',
    'git restore --source forged .',
    'sed -i s/a/b/ $(find prototype -name v1.json)',
    'tar -xf forged.tar',
    'tar -xf forged.tar -C prototype',
    'unzip forged.zip',
    'rsync -a /tmp/fake/ ./',
    'ls prototype | xargs rm',
  ];
  it.each(HOLDERS)('refuses `%s` at any level', (command) => {
    for (const turn of [DESIGN, GUIDE, VALIDATION])
      expect(bash(command, turn), command).toMatchObject({ decision: 'deny', kind: 'approval' });
  });

  it.each(HOLDERS)('leaves `%s` to coding, tests and fixes turns', (command) => {
    for (const work of ['coding', 'tests', 'fixes'])
      expect(bash(command, { work, level: 'auto' })?.kind, `${command} ${work}`).not.toBe(
        'approval',
      );
  });

  it('refuses a direct write into the records on every turn', () => {
    for (const work of ['coding', 'tests', 'fixes', 'planning', 'design'])
      for (const command of [
        'cp forged.json prototype/versions/comp.json',
        'rm -rf prototype/versions',
        'ls prototype/versions | xargs rm',
      ])
        expect(bash(command, { work, level: 'auto' }), `${command} ${work}`).toMatchObject({
          decision: 'deny',
          kind: 'approval',
        });
  });

  it('refuses PowerShell copies and pipes into the folder', () => {
    for (const command of [
      'Copy-Item -Recurse fake prototype',
      'Remove-Item -Recurse prototype',
      'gci -r prototype | Set-Content -Value x',
      'Get-ChildItem prototype -Recurse | Remove-Item',
    ])
      expect(pwsh(command, DESIGN), command).toMatchObject({ decision: 'deny', kind: 'approval' });
  });

  it('lets writes elsewhere and the same programs reading run', () => {
    for (const command of [
      'rm -rf dist',
      'rm prototype/scenes/old.tsx',
      'cp -r design/assets prototype/assets',
      'tar -cf out.tar src',
      'unzip -l forged.zip',
      'git add .',
      'git checkout main',
      'git checkout -- src/app.ts',
      "find . -name '*.json'",
      'mv dist/a.js dist/b.js',
    ])
      expect(bash(command, DESIGN), command).toBeUndefined();
    expect(pwsh('gci -r prototype | Select-String approved', DESIGN)).toBeUndefined();
  });
});

describe('the ordinary reads of the approval records', () => {
  it('still run, in a design turn on Autopilot too', () => {
    for (const command of [
      'cat prototype/versions/comp.json',
      'cat prototype/versions/comp.json | jq .approved',
      'cat prototype/versions/comp.json > /dev/null',
      'cat prototype/versions/v1.json > /tmp/out.json',
      'ls prototype/versions > list.txt',
      'git show HEAD:prototype/versions/v1.json > /tmp/x',
      'sed -n 1,5p prototype/versions/v1.json',
      "awk '{print $1}' prototype/versions/v1.json",
      'sort prototype/versions/v1.json',
      'tail -n 5 prototype/versions/v1.json',
      'grep -i approved prototype/versions/v1.json',
      'ls prototype/versions',
      'ls -la prototype/versions/milestones',
      'head -n 20 prototype/versions/C-001.json',
      'grep -r approved prototype/versions',
      'rg approved prototype/versions',
      "find prototype/versions -name '*.json'",
      'wc -l prototype/versions/comp.json',
      'git log --oneline -- prototype/versions',
      'git log -p -- prototype/versions/comp.json',
      'git show HEAD:prototype/versions/comp.json',
      'git diff main -- prototype/versions',
      'git status prototype/versions',
      'pnpm ape prototype versions',
      'pnpm ape prototype version C-001',
      'echo {} > prototype/scenes/home.json',
      'cp design/logo.png prototype/assets/logo.png',
      'pnpm vitest run src/commands/prototype/versions.test.ts',
      'sed -i s/a/b/ src/commands/prototype/versions.ts',
      'gh api repos/{owner}/{repo}/releases',
    ])
      for (const turn of [undefined, DESIGN]) expect(bash(command, turn), command).toBeUndefined();
    for (const command of [
      'Get-Content prototype/versions/comp.json',
      'Get-ChildItem prototype\\versions',
      'gc prototype/versions/comp.json | ConvertFrom-Json',
    ])
      expect(pwsh(command), command).toBeUndefined();
  });

  it('refuses the reads that write: sort -o, sed w, awk printing to a file', () => {
    for (const command of [
      'sort -o prototype/versions/v1.json x',
      "sed -n 'w prototype/versions/v1.json' src.json",
      `awk '{print > "prototype/versions/v1.json"}' src.json`,
    ])
      expect(bash(command), command).toMatchObject({ decision: 'deny', kind: 'approval' });
  });
});

const COMMITS = [
  'git commit -m x',
  'git commit -am x',
  'git -C . commit --allow-empty -m x',
  'git add prototype && git commit -m x',
  'git commit-tree HEAD^{tree} -p HEAD -m x',
  'git update-ref refs/heads/main abc123',
  'git merge forged',
  'git cherry-pick abc123',
  'git revert --no-edit HEAD',
  'git rebase forged',
  'git pull',
  'git hash-object -w -t commit forged.txt',
  'git fast-import',
  'git -c alias.c=commit c -m x',
  'git config alias.ci commit',
  'git stash',
  'git stash push -m x',
  'git stash pop',
  'git reset --soft HEAD~1',
  'git reset --hard abc123',
  'git reset HEAD src/app.ts',
  'git branch -f main abc123',
  'git branch -M forged',
  'git branch -C forged main',
  'git checkout -B main abc123',
  'git switch -C main abc123',
  'git fetch . forged:refs/heads/main',
  'git fetch . forged:main',
  'git -c include.path=/tmp/forged x',
  'GIT_CONFIG_GLOBAL=/tmp/forged git x',
  'HOME=/tmp/forged git x',
];

describe('a commit from a design turn on Autopilot', () => {
  it.each(COMMITS)('refuses `%s` in every wrapper', (command) => {
    for (const shaped of wrappers(command))
      expect(read(shaped, DESIGN), shaped[1]).toMatchObject({ decision: 'deny', kind: 'commit' });
  });

  it('the fail-safe sends a shape the parse cannot follow to the card', () => {
    for (const command of ['git $(echo commit) -m x', 'g=git; $g commit -m x'])
      expect(bash(command, DESIGN), command).toMatchObject({
        decision: 'ask',
        mention: 'git commit',
      });
    expect(bash('echo "git commit -m x" | sh', DESIGN)).toMatchObject({ decision: 'ask' });
    expect(
      bash('GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=alias.x GIT_CONFIG_VALUE_0=commit git x', DESIGN),
    ).toMatchObject({ decision: 'deny', kind: 'commit' });
  });

  it('pushing anywhere, a local path included, is refused at every level already', () => {
    for (const command of ['git push . forged:main', 'git push ../other main'])
      expect(bash(command, DESIGN), command).toMatchObject({ decision: 'deny', kind: 'push' });
  });

  it('holds validation turns too, and names the limit', () => {
    const turn = { work: 'validation', level: 'auto' };
    const limit = bash('git commit -m x', turn);
    expect(limit).toMatchObject({ decision: 'deny', kind: 'commit' });
    expect(refusalLimit(limitReason(limit as NonNullable<typeof limit>))).toBe('commit');
  });

  it('lets git reads run there', () => {
    for (const command of [
      'git log --oneline -5',
      'git log --no-merges',
      'git status',
      'git diff',
      'git show HEAD --stat',
      'git stash list',
      'git stash show -p',
      'git branch --show-current',
      'git checkout -b sketch',
      'git reset -- src/app.ts',
      'git fetch origin',
      'git log --grep merge',
      'git log --oneline | grep merge',
      'git status && grep -rn revert src',
      "bash -c 'git log --grep revert'",
    ])
      expect(bash(command, DESIGN), command).toBeUndefined();
  });

  it('leaves coding turns, other levels and the card without a turn alone', () => {
    for (const command of [
      'git commit -m x',
      'git add . && git commit -m "C-001: x"',
      'git merge main',
    ]) {
      for (const turn of [
        { work: 'coding', level: 'auto' },
        { work: 'fixes', level: 'auto' },
        { work: 'design', level: 'guide' },
        { work: 'design', level: 'lead' },
        undefined,
      ])
        expect(bash(command, turn), `${command} ${turn?.work}`).toBeUndefined();
    }
  });
});

describe('the hook', () => {
  const answer = (command: string, work: string, level?: string) =>
    hookAnswer(JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd }), work, level);

  it('refuses a design turn’s commit on Autopilot, and an approval write at every level', () => {
    expect(answer('git commit -m x', 'design', 'auto')).toMatchObject({ decision: 'deny' });
    expect(answer('git commit -m x', 'design', 'guide')).toBeUndefined();
    expect(answer('git commit -m x', 'coding', 'auto')).toBeUndefined();
    // A level the hook was not told, or does not know, counts as Autopilot.
    expect(answer('git commit -m x', 'design')).toMatchObject({ decision: 'deny' });
    expect(answer('git commit -m x', 'validation', 'someday')).toMatchObject({ decision: 'deny' });
    for (const [work, level] of [
      ['coding', 'auto'],
      ['design', 'lead'],
      ['planning', 'auto'],
    ])
      expect(answer('cp x prototype/versions/comp.json', work as string, level)).toMatchObject({
        decision: 'deny',
      });
    // A design turn's delete inside prototype/ still runs; the approval record is not one.
    expect(answer('rm prototype/scenes/old.tsx', 'design', 'auto')).toMatchObject({
      decision: 'allow',
    });
    expect(answer('rm prototype/versions/comp.json', 'design', 'auto')).toMatchObject({
      decision: 'deny',
    });
  });

  it('reads the level from its own command line', () => {
    const run = (command: string, ...args: string[]) => {
      const out = spawnSync(process.execPath, [hook, ...args], {
        input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd }),
        encoding: 'utf8',
        env: { ...process.env, LANG: 'es_ES.UTF-8' },
      });
      expect(out.status).toBe(0);
      return out.stdout ? JSON.parse(out.stdout).hookSpecificOutput : undefined;
    };
    expect(run('git commit -m x', 'design', 'auto')).toMatchObject({
      permissionDecision: 'deny',
      permissionDecisionReason: expect.stringContaining('el agente no hace commits'),
    });
    expect(run('git commit -m x', 'design', 'review')).toBeUndefined();
    expect(run('git commit -m x', 'coding', 'auto')).toBeUndefined();
    expect(run('git commit -m x', 'design')).toMatchObject({ permissionDecision: 'deny' });
  });
});

describe('the last ways through', () => {
  const PLANNING = { work: 'planning', level: 'auto' };
  const LOOP = { work: 'loop', level: 'auto' };

  it('refuses git with a configuration set anywhere in the command', () => {
    for (const command of [
      'export HOME=/tmp/forged; git ci -m x',
      'HOME=/tmp/forged; git ci -m x',
      'export GIT_CONFIG_SYSTEM=/tmp/forged && git ci',
      'XDG_CONFIG_HOME=/tmp/forged; git ci',
    ])
      expect(bash(command, DESIGN), command).toMatchObject({ decision: 'deny', kind: 'commit' });
    expect(pwsh("$env:GIT_CONFIG_GLOBAL='C:/forged'; git ci", DESIGN)).toMatchObject({
      decision: 'deny',
      kind: 'commit',
    });
    expect(
      bash('export HOME=/tmp/x; git commit -m y', { work: 'coding', level: 'auto' }),
    ).toBeUndefined();
  });

  it('sends a git subcommand that is not git’s own (an alias) to the card', () => {
    expect(bash('git ci -m x', DESIGN)).toMatchObject({ decision: 'ask', mention: 'git commit' });
    for (const command of ['git --version', 'git subtree split -P lib', 'git log --oneline'])
      expect(bash(command, DESIGN), command).toBeUndefined();
    expect(bash('git ci -m x', { work: 'coding', level: 'auto' })).toBeUndefined();
  });

  it('refuses git subtree commits, and its push at every level', () => {
    for (const command of [
      'git subtree add --prefix=lib ../lib main',
      'git subtree merge --prefix=lib forged',
      'git subtree pull --prefix=lib ../lib main',
      'git subtree split --rejoin -P lib',
    ])
      expect(bash(command, DESIGN), command).toMatchObject({ decision: 'deny', kind: 'commit' });
    expect(bash('git subtree push --prefix=lib origin main')).toMatchObject({ kind: 'push' });
  });

  it('refuses patches and archives on design turns, not on coding turns', () => {
    for (const command of [
      'git apply forged.patch',
      'git am forged.mbox',
      'patch -p1 < forged.diff',
    ])
      for (const turn of [DESIGN, { work: 'validation', level: 'guide' }])
        expect(bash(command, turn), command).toMatchObject({ decision: 'deny', kind: 'approval' });
    expect(pwsh('Expand-Archive forged.zip -DestinationPath out', DESIGN)).toMatchObject({
      kind: 'approval',
    });
    expect(bash('git apply --check forged.patch', DESIGN)).toBeUndefined();
    expect(bash('git apply fix.patch', { work: 'coding', level: 'auto' })).toBeUndefined();
  });

  it('reads the shell folder by its other names', () => {
    for (const command of ['cp -r x $PWD', `cp -r x $\{PWD}/`, 'cp x ~+', 'cp x $OLDPWD'])
      expect(bash(command, DESIGN), command).toMatchObject({ decision: 'deny', kind: 'approval' });
    for (const command of ['Copy-Item x (Get-Location)', 'Copy-Item -Recurse x (pwd)'])
      expect(pwsh(command, DESIGN), command).toMatchObject({ decision: 'deny', kind: 'approval' });
  });

  it('counts sed and ForEach-Object as pipe writers', () => {
    expect(bash('ls prototype | sed -i s/a/b/', DESIGN)).toMatchObject({ kind: 'approval' });
    for (const command of [
      'gci prototype | % { Set-Content $_ x }',
      'gci prototype | ForEach-Object { Remove-Item $_ }',
    ])
      expect(pwsh(command, DESIGN), command).toMatchObject({ decision: 'deny', kind: 'approval' });
  });

  it('holds planning and loop turns on Autopilot as design turns, and not below', () => {
    for (const turn of [PLANNING, LOOP]) {
      expect(bash('git commit -m x', turn)).toMatchObject({ decision: 'deny', kind: 'commit' });
      expect(bash('rm -rf prototype', turn)).toMatchObject({ decision: 'deny', kind: 'approval' });
    }
    const below = { work: 'planning', level: 'guide' };
    expect(bash('git commit -m x', below)).toBeUndefined();
    expect(bash('rm -rf prototype', below)).toBeUndefined();
  });

  it('lets a single file be copied into prototype/, not a folder', () => {
    for (const command of ['cp design/logo.svg prototype/', 'cp design/logo.svg prototype'])
      expect(bash(command, DESIGN), command).toBeUndefined();
    for (const command of [
      'cp -r design/x prototype/',
      'cp -a /tmp/versions prototype',
      'mv /tmp/versions prototype/',
      'ln -s /tmp/versions prototype/',
      'rsync -a x/ prototype/',
      'tar -xf x.tar -C prototype',
      'cp design/logo.svg .',
    ])
      expect(bash(command, DESIGN), command).toMatchObject({ decision: 'deny', kind: 'approval' });
    expect(pwsh('Copy-Item -Recurse x prototype', DESIGN)).toMatchObject({ kind: 'approval' });
    expect(pwsh('Copy-Item logo.svg prototype', DESIGN)).toBeUndefined();
  });
});

describe('the final round', () => {
  it('counts sed as a pipe writer only with -i, and % only with a writer in its block', () => {
    for (const command of ['find . -name "*.tsx" | sed "s|^./||"', 'ls prototype | sed s/.tsx//'])
      expect(bash(command, DESIGN), command).toBeUndefined();
    for (const command of [
      'gci . | % { $_.Name }',
      'Get-ChildItem prototype -Recurse | ForEach-Object FullName',
    ])
      expect(pwsh(command, DESIGN), command).toBeUndefined();
    expect(bash('ls prototype | xargs sed -i.bak s/a/b/', DESIGN)).toMatchObject({
      kind: 'approval',
    });
    expect(pwsh('gci prototype | % { Set-Content $_ x }', DESIGN)).toMatchObject({
      kind: 'approval',
    });
  });

  it('sends a design turn’s write it cannot place to the card', () => {
    for (const command of [
      'cd $D && cp a.json b.json',
      'popd; rm old.ts',
      'cp forged.json $DEST',
      `cp forged.json $\{DEST}/comp.json`,
      'bsdtar -xf forged.tar',
      '7z x forged.7z -oprototype',
    ])
      for (const turn of [DESIGN, { work: 'planning', level: 'auto' }])
        expect(bash(command, turn), command).toMatchObject({ decision: 'ask', kind: 'unsure' });
    for (const command of ['cd dist && cp a.json b.json', 'cp forged.json $DEST', '7z l forged.7z'])
      expect(bash(command, { work: 'coding', level: 'auto' }), command).toBeUndefined();
    expect(bash('7z l forged.7z', DESIGN)).toBeUndefined();
    // A variable's path is a coding turn's own; a design turn's card.
    expect(bash('cp dist/app.js $OUT/$NAME')).toBeUndefined();
    expect(bash('cp dist/app.js $OUT/$NAME', DESIGN)).toMatchObject({ decision: 'ask' });
    // A plain cd is followed, so what comes after it is placed.
    for (const command of ['cd dist && cp a.json b.json', 'pushd src; rm old.ts'])
      expect(bash(command, DESIGN), command).toBeUndefined();
    // Naming both folders after a cd is still refused.
    expect(bash('cd prototype && cp x versions/', DESIGN)).toMatchObject({ decision: 'deny' });
    expect(bash('CDPATH=prototype; cd versions && cp a b', DESIGN)).toMatchObject({
      decision: 'deny',
    });
  });

  it('counts another configuration only beside a git that could commit through it', () => {
    for (const command of [
      'HOME=$PWD/.home pnpm test && git diff',
      'export HOME=x; git log',
      'HOME=x git log',
      'git ls-remote origin',
      'git cherry -v',
      'git show-branch',
      'git check-ref-format refs/heads/x',
    ])
      expect(bash(command, DESIGN), command).toBeUndefined();
    for (const command of [
      'export HOME=x; git ci',
      'HOME=x git ci',
      'export HOME=x; git commit -m y',
    ])
      expect(bash(command, DESIGN), command).toMatchObject({ decision: 'deny', kind: 'commit' });
  });
});
