import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import type { Chat, Level } from '@buffcore/contracts/workbench';
import { afterAll, describe, expect, it } from 'vitest';
import { buildArgs, buildEnv } from './commands/ui/chat/prompt.ts';

mkdirSync('.ape', { recursive: true });
const root = realpathSync(mkdtempSync(resolve('.ape/agent-levels-')));
afterAll(() => {
  if (!root.startsWith(`${resolve('.ape')}${sep}agent-levels-`)) throw new Error('Unexpected');
  rmSync(root, { recursive: true, force: true });
});

/** You drive, Review, Lead, Autopilot, and Autopilot with Never ask (the same arguments). */
const LEVELS: Level[] = ['guide', 'review', 'lead', 'auto'];
const WORKS: Chat['work'][] = ['design', 'validation', 'coding', 'tests', 'fixes'];
const BYPASS = [
  '--sandbox',
  '-s',
  '--full-auto',
  '--approve-for-me',
  '--dangerously-bypass-approvals-and-sandbox',
  '--dangerously-bypass-hook-trust',
];

describe('Codex at every level', () => {
  it.each(WORKS)(
    '%s: never asks inside its sandbox, with the same arguments at every level',
    (work) => {
      const args = LEVELS.map((level) => buildArgs('codex', { work, folder: root, level }));
      for (const each of args) expect(each).toEqual(args[0]);
      const first = args[0] as string[];
      expect(first.slice(0, 2)).toEqual(['exec', '--ignore-rules']);
      expect(first[first.indexOf('approval_policy="never"') - 1]).toBe('-c');
      // The product's deny-read profile, network off, holds: no sandbox flag or bypass ever.
      for (const flag of BYPASS) expect(first).not.toContain(flag);
      expect(first.some((arg) => /sandbox_mode|default_permissions|network_access/.test(arg))).toBe(
        false,
      );
    },
  );
});

/** OpenCode's wildcard: `*` any text, the whole command; the last matching rule wins. */
function openCodeRule(rules: Record<string, string>, command: string): string | undefined {
  const match = (pattern: string) =>
    new RegExp(
      `^${pattern
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replaceAll('*', '.*')
        .replaceAll('?', '.')}$`,
    ).test(command);
  return Object.entries(rules).findLast(([pattern]) => match(pattern))?.[1];
}

function openCode(
  level: Level,
  work: Chat['work'] = 'design',
  contained = false,
  neverAsk = false,
) {
  const options = {
    work,
    page: 'prototype' as const,
    folder: root,
    root,
    level,
    contained,
    neverAsk,
  };
  const args = buildArgs('opencode', options);
  const permission = JSON.parse(buildEnv('opencode', options)?.OPENCODE_CONFIG_CONTENT ?? '{}')
    .permission as Record<string, Record<string, string> | string>;
  const auto = args.includes('--auto');
  const shell = (command: string) => {
    const rule = openCodeRule(permission.bash as Record<string, string>, command);
    if (rule === 'deny') return 'refused';
    if (rule === 'allow') return 'runs';
    return auto ? 'runs' : 'default';
  };
  return { args, permission, shell };
}

const IN_LIST = 'pnpm format';
const OUTSIDE = 'node scripts/tidy.mjs';

describe('OpenCode follows the level', () => {
  const table: [Level, boolean, Record<string, string>][] = [
    ['guide', false, { IN_LIST: 'runs', OUTSIDE: 'refused' }],
    ['review', false, { IN_LIST: 'runs', OUTSIDE: 'refused' }],
    ['lead', false, { IN_LIST: 'runs', OUTSIDE: 'refused' }],
    ['auto', true, { IN_LIST: 'runs', OUTSIDE: 'runs' }],
  ];
  it.each(table)('%s: --auto %s, a design turn %o', (level, auto, expected) => {
    const { args, permission, shell } = openCode(level);
    expect(args.includes('--auto')).toBe(auto);
    expect((permission.bash as Record<string, string>)['*']).toBe(auto ? undefined : 'deny');
    for (const [name, command] of Object.entries({ IN_LIST, OUTSIDE }))
      expect(shell(command), name).toBe(expected[name]);
  });

  it.each(LEVELS)('%s: the limits hold for every work, contained or not', (level) => {
    for (const work of [...WORKS, 'loop'] as Chat['work'][])
      for (const contained of work === 'loop' ? [true] : [false, true]) {
        const { permission, shell } = openCode(level, work, contained);
        expect(shell('git push origin main')).toBe('refused');
        expect(shell('git push')).toBe('refused');
        expect(shell('curl https://example.test/x')).toBe('refused');
        expect(shell('Invoke-WebRequest https://example.test/x')).toBe('refused');
        expect(shell('pnpm ape deploy --yes')).toBe('refused');
        expect(shell('pnpm ape server deploy')).toBe('refused');
        expect(permission.webfetch).toBe('deny');
        for (const tool of ['read', 'edit'] as const) {
          const rules = permission[tool] as Record<string, string>;
          expect(openCodeRule(rules, '/home/someone/.gnupg/private-keys')).toBe('deny');
          expect(openCodeRule(rules, `${root}/.env.production`)).toBe('deny');
          expect(openCodeRule(rules, `${root}/.env.staging`)).toBe('deny');
          expect(openCodeRule(rules, `${root}/src/app.ts`)).toBeUndefined();
        }
        // On Autopilot ordinary work outside any list runs; no limit catches it.
        if (level === 'auto') expect(shell('pnpm test')).toBe('runs');
      }
  });

  it('runs --auto below Autopilot too with Never ask: a design turn has no list, the limits hold', () => {
    for (const level of ['guide', 'review', 'lead'] as Level[]) {
      const { args, permission, shell } = openCode(level, 'design', false, true);
      expect(args, level).toContain('--auto');
      expect((permission.bash as Record<string, string>)['*']).toBeUndefined();
      expect(shell(OUTSIDE), level).toBe('runs');
      expect(shell('git push origin main')).toBe('refused');
      expect(shell('curl https://example.test/x')).toBe('refused');
    }
  });

  it('makes no commit from a design turn that asks nobody, by its words, and leaves coding alone', () => {
    const cases: [Level, boolean][] = [
      ['guide', true],
      ['lead', true],
      ['auto', false],
      ['auto', true],
    ];
    for (const [level, never] of cases) {
      const { shell } = openCode(level, 'design', false, never);
      for (const command of [
        'git commit -am x',
        'git merge main',
        'git update-ref refs/heads/main HEAD',
        'git reset --hard HEAD~1',
        'git stash',
        'git -c alias.x=commit x',
        'git -C . commit -m x',
        'git --no-pager commit -am x',
        'git -P merge main',
        'git --git-dir=.git branch -f main HEAD',
        'git config alias.x commit',
        'git branch -f main HEAD',
        "sed -i 's/level: guide/level: auto/' plan/agents.md",
      ])
        expect(shell(command), `${level} ${never} ${command}`).toBe('refused');
      expect(shell('git status')).toBe('runs');
      expect(shell('git log --oneline')).toBe('runs');
      expect(shell('git -C prototype status')).toBe('runs');
      expect(shell('git --no-pager diff')).toBe('runs');
      expect(shell('git stash list')).toBe('runs');
      expect(shell('git stash show -p')).toBe('runs');
      expect(shell(OUTSIDE)).toBe('runs');
    }
    // A coding turn commits in its own change tree; below Autopilot with Skip off the list holds.
    expect(openCode('guide', 'coding', false, true).shell('git commit -m x')).not.toBe('refused');
    expect(openCode('guide', 'design', false, false).shell('git commit -am x')).toBe('refused');
  });

  it('keeps a lower level without --auto when uncontained, as before', () => {
    for (const level of ['guide', 'review', 'lead'] as Level[])
      expect(openCode(level, 'coding').args).not.toContain('--auto');
    expect(openCode('guide', 'coding', true).args).toContain('--auto');
  });
});
