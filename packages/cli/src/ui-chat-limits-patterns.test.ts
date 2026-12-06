import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { crossedLimit, limitReason } from './commands/ui/chat/limits.ts';

// A shell pattern in a path names whatever files it finds: one that could reach a secret folder or
// production settings goes to the card; an ordinary one stays free.
const cwd = resolve('/work/product');
const check = (shell: 'B' | 'P', command: string) =>
  crossedLimit(shell === 'B' ? 'Bash' : 'PowerShell', { command }, cwd);

const PATTERNS: ['B' | 'P', string, string][] = [
  ['B', 'cat .env.*', '.env.production'],
  ['B', 'cat .env*', '.env.production'],
  ['B', 'grep -r KEY .env.*', '.env.production'],
  ['B', 'cat .env.p*', '.env.production'],
  ['B', 'cat .env.produc{t,}ion', '.env.production'],
  ['B', 'cat .env.{production,x}', '.env.production'],
  ['B', 'cat .env.s[t]aging', '.env.staging'],
  ['P', 'Get-Content .env.*', '.env.production'],
  ['P', "Get-Content '.env.*'", '.env.production'],
  ['B', 'cat ~/.ss*/id_rsa', '.ssh'],
  ['B', 'cat ~/.[s]sh/id_rsa', '.ssh'],
  ['B', 'cat ~/.[!x]sh/id_rsa', '.ssh'],
  ['B', 'cat ~/.[[:alpha:]]sh/id_rsa', '.ssh'],
  ['B', 'cat ~/.a?s/credentials', '.aws'],
  ['B', 'cat ~/.*/credentials', '.env.production'],
  ['B', 'tar czf k.tgz ~/.gnu*', '.gnupg'],
  ['B', 'cat ~/.{ssh,x}/id_rsa', '.ssh'],
  ['B', 'cat ~/.{x,{y,ssh}}/id_rsa', '.ssh'],
  ['B', 'cp -r ~/.kub? .', '.kube'],
  ['B', 'cat sec*/key', 'secrets'],
  ['B', 'cat ~/.s"s"*/id_rsa', '.ssh'],
  ['P', 'gc $HOME\\.ss*\\id_rsa', '.ssh'],
  ['P', 'Get-ChildItem ~\\.a* -Recurse | Get-Content', '.aws'],
  ['B', 'cat --file=.env.pro*', '.env.production'],
];

const FREE: ['B' | 'P', string][] = [
  ['B', 'ls src/**/*.ts'],
  ['B', 'cat *.md'],
  ['B', 'rm -rf dist/*'],
  ['B', 'cat .env.example'],
  ['B', 'cp .env.example .env'],
  ['B', 'pnpm exec biome check src/**/*.ts'],
  ['B', 'ls packages/*/src'],
  ['B', 'rg -n "foo.*bar" src'],
  ['B', 'echo $?'],
  ['B', 'ls [a-z]*'],
  ['B', 'touch src/{a,b}.ts'],
  ['B', 'pnpm --filter @buffcore/* test'],
  ['B', '[[ -f x ]] && echo ok'],
  ['B', 'cat $HOME/notes/*.md'],
  ['P', 'Get-ChildItem src\\*.ts'],
];

describe('the limits read shell patterns', () => {
  it(`cards all ${PATTERNS.length} patterns that could reach a limit, naming what they reach`, () => {
    for (const [shell, command, reach] of PATTERNS)
      expect(check(shell, command), command).toMatchObject({
        decision: 'ask',
        kind: 'unsure',
        unsure: 'pattern',
        mention: reach,
      });
  });

  it('leaves ordinary patterns and a literal settings example free', () => {
    for (const [shell, command] of FREE) expect(check(shell, command), command).toBeUndefined();
  });

  it('tells the agent what the pattern could reach', () => {
    const limit = check('B', 'cat .env.*');
    expect(limitReason(limit as NonNullable<typeof limit>)).toContain(
      'uses a pattern that could reach `.env.production`',
    );
  });

  // Each pattern has its own few seconds; six of them on a slow runner outlast vitest's 5 s default.
  it('answers adversarial patterns in a few seconds at most on a slow machine, carding past the budget', {
    timeout: 60_000,
  }, () => {
    const shapes = [
      `cat x${'{a,b}'.repeat(2_000)}`,
      `cat ${'{'.repeat(5_000)}${'}'.repeat(5_000)}`,
      `cat ${'{a,'.repeat(3_000)}${'}'.repeat(3_000)}`,
      `cat ${'*?['.repeat(3_000)}`,
      `cat ${'[a'.repeat(5_000)}`,
      `ls ${'x/*.md '.repeat(2_500)}`,
    ];
    for (const command of shapes) {
      const started = performance.now();
      const limit = check('B', command);
      expect(performance.now() - started, command.slice(0, 30)).toBeLessThan(5000);
      if (command.includes('{a,b}{a,b}')) expect(limit).toMatchObject({ unsure: 'budget' });
    }
    expect(check('B', `cat x${'{a,b}'.repeat(2_000)}`)).toMatchObject({ unsure: 'budget' });
  });
});

describe('the limits know more download programs and push plumbing', () => {
  it('cards certutil -urlcache, wget2 and aria2c, and refuses git send-pack', () => {
    for (const command of [
      'wget2 http://a',
      'aria2c http://a',
      'certutil.exe -urlcache -f http://a x',
    ])
      expect(check('B', command), command).toMatchObject({ decision: 'ask', kind: 'download' });
    expect(check('P', 'certutil -urlcache -split -f http://a x.exe')).toMatchObject({
      kind: 'download',
    });
    expect(check('P', 'certutil -hashfile x SHA256')).toBeUndefined();
    expect(check('B', 'git send-pack origin main')).toMatchObject({
      decision: 'deny',
      kind: 'push',
    });
    expect(check('B', 'echo $(certutil -urlcache -f http://a x)')).toBeDefined();
  });
});
