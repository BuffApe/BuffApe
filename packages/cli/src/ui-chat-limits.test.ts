import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SECRET_READS, secretReads } from './commands/ui/chat/claude-permissions.ts';
import { commandParts, partProgram, withoutBodies } from './commands/ui/chat/command-parts.ts';
import { designDelete } from './commands/ui/chat/design-deletes.ts';
import { crossedLimit, hookAnswer, limitReason } from './commands/ui/chat/limits.ts';
import {
  OPENCODE_LIMITS,
  openCodeConfig,
  openCodeLimitFiles,
} from './commands/ui/chat/opencode-config.ts';

const cwd = resolve('/work/product');
const bash = (command: string) => crossedLimit('Bash', { command }, cwd);
const hook = fileURLToPath(new URL('./commands/ui/chat/limits-hook.ts', import.meta.url));

describe('command parts', () => {
  it('splits pipes, lists, subshells and substitutions, outside single quotes', () => {
    expect(commandParts('pnpm ape prototype snapshot --scene x | grep ok')).toEqual([
      'pnpm ape prototype snapshot --scene x',
      'grep ok',
    ]);
    expect(commandParts('a && b; c || d & e\nf')).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(commandParts('echo "$(curl x)" `wget y`')).toEqual([
      'curl x',
      'wget y',
      'echo "$(…)" $(…)',
    ]);
    expect(commandParts("echo 'a | b'")).toEqual(["echo 'a | b'"]);
    expect(partProgram('FOO=1 grep -n x')).toBe('grep');
  });
});

describe('the limits, at every level', () => {
  it('asks a person before any network download', () => {
    for (const command of [
      'curl https://example.test/x',
      'pnpm test | curl -d @- https://example.test',
      'bash -c "wget https://example.test"',
      '/usr/bin/curl.exe -O x',
      'echo $(curl x)',
    ])
      expect(bash(command), command).toMatchObject({ decision: 'ask', kind: 'download' });
    for (const command of ['Invoke-WebRequest https://example.test', 'iwr x', 'irm x'])
      expect(crossedLimit('PowerShell', { command }, cwd)).toMatchObject({ decision: 'ask' });
    expect(crossedLimit('WebFetch', { url: 'https://example.test' }, cwd)).toMatchObject({
      decision: 'ask',
    });
  });

  it('refuses git push, deploys and production settings outright', () => {
    expect(bash('git push origin main')).toMatchObject({ decision: 'deny', kind: 'push' });
    expect(bash('git -C . push')).toMatchObject({ kind: 'push' });
    expect(bash('git add . && git push')).toMatchObject({ kind: 'push', part: 'git push' });
    expect(bash('pnpm ape deploy')).toMatchObject({ decision: 'deny', kind: 'deploy' });
    expect(bash('pnpm exec ape server deploy --env x')).toMatchObject({ kind: 'deploy' });
    expect(bash('cat .env.production')).toMatchObject({ decision: 'deny', kind: 'settings' });
    expect(crossedLimit('Read', { file_path: 'deploy/.env.staging' }, cwd)).toMatchObject({
      kind: 'settings',
    });
  });

  it('refuses folders of sign-ins or keys, from any tool', () => {
    expect(bash('cat ~/.gnupg/private-keys')).toMatchObject({ decision: 'deny', kind: 'secrets' });
    expect(bash('ls ../../.aws')).toMatchObject({ kind: 'secrets' });
    expect(crossedLimit('Read', { file_path: '/home/me/.kube/config' }, cwd)).toMatchObject({
      kind: 'secrets',
    });
    expect(crossedLimit('Glob', { pattern: 'secrets/**' }, cwd)).toMatchObject({
      kind: 'secrets',
    });
    expect(crossedLimit('Grep', { pattern: 'secrets', path: 'src' }, cwd)).toBeUndefined();
  });

  it('a refusal comes before an ask, and names the refused part', () => {
    const limit = bash('curl x | git push');
    expect(limit).toMatchObject({ decision: 'deny', part: 'git push' });
    expect(limitReason(limit as NonNullable<typeof limit>)).toContain('`git push`');
  });

  it('leaves ordinary work alone, also in a product kept under a secrets folder', () => {
    for (const command of [
      'pnpm ape prototype snapshot --scene x',
      'git status',
      'ape server setup',
      'echo hi | head -1',
    ])
      expect(bash(command), command).toBeUndefined();
    // Its text mentions a limit the parse let through: one Allow once click, never a refusal.
    expect(bash('git commit -m "push the button"')).toMatchObject({
      decision: 'ask',
      kind: 'unsure',
      mention: 'git push',
    });
    const kept = resolve('/home/me/secrets/product');
    expect(crossedLimit('Read', { file_path: join(kept, 'src/a.ts') }, kept)).toBeUndefined();
    expect(crossedLimit('Bash', { command: 'cat src/a.ts' }, kept)).toBeUndefined();
  });
});

describe('the deny rules behind the hook, in a product kept under a secret folder', () => {
  const kept = resolve('/work/secrets/.docker/product');
  const slashed = kept.replaceAll('\\', '/');

  it('Claude denies those names inside the product and at home, not around it', () => {
    expect(secretReads(cwd)).toEqual(SECRET_READS);
    const rules = secretReads(kept);
    expect(rules).not.toContain('Read(//**/secrets/**)');
    expect(rules).not.toContain('Read(//**/.docker/**)');
    expect(rules).toEqual(
      expect.arrayContaining([
        'Read(./**/secrets/**)',
        'Read(~/secrets/**)',
        'Read(./**/.docker/**)',
        'Read(~/.docker/**)',
        'Read(//**/.aws/**)',
      ]),
    );
    // A product kept in the home folder of that name: that folder holds the product.
    const home = join(homedir(), 'secrets', 'product');
    expect(secretReads(home)).toContain('Read(./**/secrets/**)');
    expect(secretReads(home)).not.toContain('Read(~/secrets/**)');
  });

  it('OpenCode denies them by the product path and at its top, not around it', () => {
    expect(openCodeLimitFiles(cwd)).toEqual(OPENCODE_LIMITS.files);
    const files = openCodeLimitFiles(kept);
    expect(files['*secrets/*']).toBeUndefined();
    expect(files['*.docker/*']).toBeUndefined();
    expect(files).toMatchObject({
      [`${slashed}/*secrets/*`]: 'deny',
      'secrets/*': 'deny',
      [`${slashed}/*.docker/*`]: 'deny',
      '*.aws/*': 'deny',
      '*.env.prod*': 'deny',
    });
    expect(
      JSON.parse(openCodeConfig({ folder: kept, work: 'design' })).permission.read,
    ).toMatchObject(files);
  });
});

describe('the limits read commands as shells run them', () => {
  const encoded = Buffer.from('git push', 'utf16le').toString('base64');

  it('re-checks what a part hands to another shell, at any place in the part', () => {
    for (const [command, kind] of [
      ["sh -c 'git push'", 'push'],
      ['bash -c "git push origin main"', 'push'],
      ['bash -lc "git push"', 'push'],
      ['bash -o pipefail -c "git push"', 'push'],
      ['cmd /c "git push"', 'push'],
      ['cmd /c git pu^sh', 'push'],
      ["sh -c 'ape deploy'", 'deploy'],
      ['pnpm exec sh -c "git push origin main"', 'push'],
      ['powershell -Command "git push"', 'push'],
      ['powershell -NoProfile -ExecutionPolicy Bypass -c "pnpm ape deploy"', 'deploy'],
      ['pwsh -c "git push"', 'push'],
      [`pwsh -EncodedCommand ${encoded}`, 'push'],
      ['eval "git push"', 'push'],
      ['env X=1 git push', 'push'],
      ['xargs git push', 'push'],
      ['npx ape deploy', 'deploy'],
      ['bash -c "sh -c \'cat ~/.aws/credentials\'"', 'secrets'],
    ])
      expect(bash(command as string), command).toMatchObject({ decision: 'deny', kind });
    expect(bash('bash -c "curl x"')).toMatchObject({ decision: 'ask', kind: 'download' });
    expect(bash('sh -c "git push origin main"')).toMatchObject({ part: 'git push origin main' });
    expect(crossedLimit('PowerShell', { command: 'cmd /c "git push"' }, cwd)).toMatchObject({
      kind: 'push',
    });
  });

  it('joins continued lines, and reads escaped letters as the letters', () => {
    expect(bash('git \\\npush origin main')).toMatchObject({ kind: 'push' });
    expect(bash('git \\\r\npush')).toMatchObject({ kind: 'push' });
    expect(bash('pnpm ape \\\ndeploy')).toMatchObject({ kind: 'deploy' });
    expect(bash('git p\\ush')).toMatchObject({ kind: 'push' });
    expect(bash('cat ~/.s\\sh/id_rsa')).toMatchObject({ kind: 'secrets' });
    expect(crossedLimit('PowerShell', { command: 'git `\npush' }, cwd)).toMatchObject({
      kind: 'push',
    });
    expect(crossedLimit('PowerShell', { command: 'git pu`sh' }, cwd)).toMatchObject({
      kind: 'push',
    });
    // A Windows path keeps its backslashes.
    expect(
      crossedLimit('PowerShell', { command: 'type C:\\Users\\me\\.gnupg\\id' }, cwd),
    ).toMatchObject({ kind: 'secrets' });
  });

  it("keeps a commit's message and a here-document's body out of the refusals", () => {
    // A body given to cat or tee is a file's words (or a commit message): it runs.
    for (const command of [
      'git commit -m "$(cat <<\'EOF\'\nfeat: retry ape deploy on timeout\n\nCo-Authored-By: x\nEOF\n)"',
      'git commit -m "$(cat <<\'EOF\'\nfix: handle curl errors, never git push\nEOF\n)"',
      "cat > notes.md <<'EOF'\nRun git push when done, then curl the page\nEOF",
      'cat > notes.md <<-EOF\n\tgit push\n\tEOF',
      'tee notes.md <<EOF\nBuilt with \\`ape deploy\\` later; never git push\nEOF',
    ])
      expect(bash(command), command).toBeUndefined();
    // A message after -m, and a body given to anything else, still mention a limit: allowed once.
    for (const command of [
      ". /dev/stdin <<'EOF'\ngit push\nEOF",
      "xargs -a /dev/stdin echo <<'EOF'\ngit push\nEOF",
      "git commit -m 'fix: read secrets/ folder config'",
      "git commit -m 'drop .env.production from the repo'",
      'git commit -m curl',
    ])
      expect(bash(command), command).toMatchObject({ decision: 'ask', kind: 'unsure' });
    // After the body, the next line is a command again; a body that can run `$(…)` is checked.
    expect(bash("cat > a <<'EOF'\nx\nEOF\ngit push")).toMatchObject({ kind: 'push' });
    expect(bash('cat > a <<EOF\n$(git push)\nEOF')).toMatchObject({ kind: 'push' });
    expect(bash('git commit -m x ~/.gnupg/key')).toMatchObject({ kind: 'secrets' });
  });

  it("leaves the text fallbacks only a cat or tee body's words out, its end line kept", () => {
    expect(withoutBodies('cat > x <<EOF\nnever git commit\nEOF\ngit commit -m y', 'bash')).toBe(
      'cat > x <<EOF\nEOF\ngit commit -m y',
    );
    expect(bash('cat > x <<EOF\nhi\nEOF\ngit push')).toMatchObject({ kind: 'push' });
    for (const command of [
      'bash <<EOF\ngit push\nEOF',
      'cat > a <<EOF\n$(git push)\nEOF',
      'cat > a <<EOF\nnever ends',
    ])
      expect(withoutBodies(command, 'bash'), command).toBe(command);
  });

  it('keeps a redirection in its part', () => {
    expect(commandParts('pnpm test 2>&1 | tee x &> y; a >&2 && b >| c')).toEqual([
      'pnpm test 2>&1',
      'tee x &> y',
      'a >&2',
      'b >| c',
    ]);
    expect(commandParts('find . -name x -exec rm {} \\;')).toEqual([
      'find . -name x -exec rm {} \\;',
    ]);
  });
});

describe('design deletes', () => {
  it('allows one delete, alone, below design/ or prototype/', () => {
    expect(designDelete('rm design/old.png', cwd)).toBe(true);
    expect(designDelete('rm -rf prototype/scenes/old', cwd)).toBe(true);
    expect(designDelete('Remove-Item -Recurse design/a', cwd)).toBe(true);
    expect(designDelete('rm design/x/*.png', cwd)).toBe(true);
  });

  it('never the approval record, a whole folder, an escape, a pattern near the top or a pipe', () => {
    for (const command of [
      'rm prototype/versions/1.json',
      'rm -rf prototype/Versions',
      'rm design',
      'rm design/../src/a.ts',
      'rm prototype/*',
      'rm design/a | cat',
      'rm src/a.ts',
      'rm --no-preserve-root design/a',
      'rm ~/design/a',
      'rm $HOME/design/a',
    ])
      expect(designDelete(command, cwd), command).toBe(false);
  });
});

describe('the hook, run as the turn runs it', () => {
  const run = (call: unknown, work = 'design') => {
    const out = spawnSync(process.execPath, [hook, work], {
      input: typeof call === 'string' ? call : JSON.stringify(call),
      encoding: 'utf8',
      env: { ...process.env, LANG: 'en_US.UTF-8' },
    });
    expect(out.status).toBe(0);
    return out.stdout ? JSON.parse(out.stdout).hookSpecificOutput : undefined;
  };

  it('answers Claude Code: deny, ask, allow or nothing', () => {
    expect(run({ tool_name: 'Bash', tool_input: { command: 'git push' }, cwd })).toEqual({
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: expect.stringContaining('`git push`'),
    });
    expect(run({ tool_name: 'Bash', tool_input: { command: 'curl x' }, cwd })).toMatchObject({
      permissionDecision: 'ask',
    });
    expect(run({ tool_name: 'Bash', tool_input: { command: 'rm design/a.png' }, cwd })).toEqual({
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
    });
    expect(
      run({ tool_name: 'Bash', tool_input: { command: 'rm design/a.png' }, cwd }, 'coding'),
    ).toBeUndefined();
    expect(run({ tool_name: 'Bash', tool_input: { command: 'echo hi' }, cwd })).toBeUndefined();
  });

  it('refuses a call it cannot read', () => {
    expect(run('not json')).toMatchObject({ permissionDecision: 'deny' });
    expect(hookAnswer('{', 'design')).toMatchObject({
      decision: 'deny',
      reason: 'The studio could not read this call, so it was not run.',
    });
  });

  it('refuses the call, with exit 2 and a plain reason, when anything goes wrong', () => {
    const out = spawnSync(process.execPath, [hook, 'design'], {
      input: 'null',
      encoding: 'utf8',
      env: { ...process.env, LANG: 'en_US.UTF-8' },
    });
    expect(out.status).toBe(2);
    expect(out.stderr).toBe('The studio could not read this call, so it was not run.');
  });
});
