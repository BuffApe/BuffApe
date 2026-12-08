// A host whose own launcher starts the turns (0.8.44): with the mode on, a guarded turn and a
// fresh turn launch with only the arguments a 0.8.41 launch carried; with it off, nothing changes.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import type { Chat, Level } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROMPT_TOOL, SECRET_READS, secretReads } from './commands/ui/chat/claude-permissions.ts';
import { AGENT_DEFS } from './commands/ui/chat/defs.ts';
import { FreshLooks } from './commands/ui/chat/fresh.ts';
import { freshArgs, runFresh } from './commands/ui/chat/fresh-launch.ts';
import { settingDenies } from './commands/ui/chat/fresh-settings.ts';
import { hostLaunched, registerHostLaunched } from './commands/ui/chat/host-launched.ts';
import { claudeAdapter } from './commands/ui/chat/parse-claude.ts';
import { claudeDenied, claudeRules, PLANNING_SETTINGS } from './commands/ui/chat/permissions.ts';
import { PLANNING_LIMITS } from './commands/ui/chat/planning-limits.ts';
import { buildArgs } from './commands/ui/chat/prompt.ts';
import { stepRules } from './commands/ui/chat/step-rules.ts';
import { openTurnGuard } from './commands/ui/chat/turn-guard.ts';
import type { Active } from './commands/ui/chat/turn-state.ts';
import { answer, CRITIQUE, fakeAgent, planningChat } from './test/fresh-fixture.ts';

const levels = vi.hoisted(() => ({ level: 'guide' as Level, neverAsk: false }));
vi.mock('./commands/agents-file.ts', async (original) => ({
  ...(await original<typeof import('./commands/agents-file.ts')>()),
  effectiveLevel: () => levels.level,
  effectiveNeverAsk: () => levels.neverAsk,
}));

mkdirSync('.ape', { recursive: true });
const sandbox = realpathSync(mkdtempSync(resolve('.ape/host-launched-')));
afterAll(() => {
  if (!sandbox.startsWith(`${resolve('.ape')}${sep}host-launched-`)) throw new Error('Unexpected');
  rmSync(sandbox, { recursive: true, force: true });
});

const turn = AGENT_DEFS.find((def) => def.id === 'claude')?.turn;
if (!turn) throw new Error('claude has no headless turn');
const claude = turn;
/** Every flag a 0.8.41 coding turn carried, in order (`git show v0.8.41`, prompt.ts). */
const FLAGS_0841 = [
  '-p',
  '--output-format',
  '--verbose',
  '--strict-mcp-config',
  '--permission-mode',
  '--allowedTools',
  '--disallowedTools',
  '--input-format',
];
/** And a 0.8.41 planning turn's: its hooks off through inline JSON, never a file. */
const PLANNING_FLAGS_0841 = [
  '-p',
  '--output-format',
  '--verbose',
  '--strict-mcp-config',
  '--permission-mode',
  '--settings',
  '--allowedTools',
  '--disallowedTools',
  '--input-format',
];
const flags = (args: readonly string[]) => args.filter((arg) => arg.startsWith('-'));

const releases: (() => void)[] = [];
afterEach(() => {
  for (const release of releases.splice(0)) release();
});

/** One Claude launch of `work` at the level: the mode set on or off for this product, or untouched. */
function launch(
  work: Chat['work'],
  level: Level,
  never: boolean,
  on: boolean | undefined,
  root = mkdtempSync(join(sandbox, 'product-')),
) {
  levels.level = level;
  levels.neverAsk = never;
  if (on !== undefined) releases.push(registerHostLaunched(root, on));
  const chat = { id: 'c1', work, change: 'C-001', page: 'brief', messages: [] } as unknown as Chat;
  const run = { chat, tree: root } as unknown as Active;
  const guard = openTurnGuard(run, root, () => {});
  try {
    const args = buildArgs('claude', { work, folder: root, root, guard });
    return { args, guard: { ...guard }, run, root };
  } finally {
    guard.close();
  }
}

/** v0.8.41's command lists (permissions.ts at tag v0.8.41), written out. */
const CODING_0841 = [
  'pnpm ape manifest:*',
  'pnpm ape i18n check:*',
  'pnpm ape migrate',
  'pnpm ape migrate create:*',
  'pnpm ape migrate down:*',
  'pnpm ape change trailers:*',
  'pnpm check:*',
  'pnpm test:*',
  'pnpm typecheck:*',
  'pnpm lint:*',
  'pnpm verify:*',
  'pnpm coverage:*',
  'pnpm ape coverage',
  'pnpm ape prototype data:*',
  'git add:*',
  'git commit:*',
  'git merge main',
];
const PLANNING_0841 = ['pnpm ape change', 'pnpm ape change new:*'];
const COMMANDS_0841: Partial<Record<Chat['work'], string[]>> = {
  planning: PLANNING_0841,
  loop: PLANNING_0841,
  design: [
    'pnpm ape design check:*',
    'pnpm ape i18n check:*',
    'pnpm ape design diff:*',
    'pnpm ape prototype snapshot:*',
    'pnpm ape prototype data:*',
    'pnpm ape prototype version:*',
    'pnpm ape prototype export:*',
  ],
  validation: [
    'pnpm ape design check:*',
    'pnpm ape i18n check:*',
    'pnpm ape prototype data:*',
    'pnpm ape prototype snapshot:*',
  ],
  coding: CODING_0841,
  tests: CODING_0841,
  fixes: CODING_0841,
};
/** v0.8.41's `claudeRules` for a folder on no change branch. */
const rules0841 = (work: Chat['work']) => [
  ...(COMMANDS_0841[work] ?? []).flatMap((command) => [
    `Bash(${command})`,
    `PowerShell(${command})`,
  ]),
  ...(work === 'planning' || work === 'loop' ? ['Edit(plan/**)'] : []),
];

/** v0.8.41's deny lists (`claudeDenied` and its constants at tag v0.8.41), written out. */
const BASE_DENIED_0841 = [
  'Read(//**/.ape/comments/**)',
  'Edit(//**/.ape/comments/**)',
  'Edit(//**/ape-autopilot-merge-hold)',
  'Edit(//**/ape-autopilot-merge-hold.lock)',
  'Edit(plan/agents.md)',
  'Edit(//**/plan/agents.md)',
  'Edit(plan/places.json)',
  'Edit(//**/plan/places.json)',
];
const CODING_DENIED_0841 = [
  ...BASE_DENIED_0841,
  'Edit(//**/.ape/chats/**)',
  'Edit(//**/prototype/versions/**)',
];
const OPEN_DENIED_0841 = [
  ...CODING_DENIED_0841,
  'Edit(//**/.ape/worktrees/**)',
  ...[
    'package.json',
    'package.yaml',
    'package.json5',
    '.pnpmfile.cjs',
    'pnpm-workspace.yaml',
    '.npmrc',
    'buffcore.config.ts',
    'node_modules/**',
    '.claude/**',
    '.codex/**',
    '.githooks/**',
    '.github/**',
    '.mcp.json',
  ].map((path) => `Edit(//**/${path})`),
];
const PLANNING_DENIED_0841 = [
  ...BASE_DENIED_0841,
  'Edit(//**/prototype/versions/**)',
  'Edit(//**/.ape/worktrees/**)',
  'Edit(plan/**/.claude/**)',
  'Edit(plan/**/node_modules/**)',
  'Edit(plan/**/biome.json*)',
];
const DENIED_0841: Record<string, string[]> = {
  planning: PLANNING_DENIED_0841,
  loop: PLANNING_DENIED_0841,
  design: OPEN_DENIED_0841,
  validation: OPEN_DENIED_0841,
  coding: CODING_DENIED_0841,
  tests: CODING_DENIED_0841,
  fixes: CODING_DENIED_0841,
};

/**
 * v0.8.41's `claudePermissions` (packages/cli/src/commands/ui/chat/prompt.ts at tag v0.8.41),
 * copied as it was with its allow lists written out: the reference a host-launched turn matches.
 */
function args0841(work: Chat['work']): string[] {
  const args = [...claude.start];
  const planning = work === 'planning' || work === 'loop';
  args.splice(
    5,
    0,
    '--permission-mode',
    planning ? 'dontAsk' : 'acceptEdits',
    ...(planning ? ['--settings', PLANNING_SETTINGS] : []),
  );
  args.push('--allowedTools', ...rules0841(work));
  const denied = DENIED_0841[work] ?? [];
  if (denied.length) args.push('--disallowedTools', ...denied);
  return [...args, ...claude.stdin];
}

describe('the mode on: exactly 0.8.41 at every level', () => {
  const LEVELS: [Level, boolean][] = [
    ['guide', false],
    ['review', false],
    ['lead', false],
    ['auto', false],
    ['auto', true],
  ];
  for (const [level, never] of LEVELS)
    it(`a guarded coding turn at ${level}${never ? ' with Never ask' : ''}`, () => {
      const { args, guard, run } = launch('coding', level, never, true);
      expect(args).toEqual(args0841('coding'));
      expect(args).toEqual([
        '-p',
        '--output-format',
        'stream-json',
        '--verbose',
        '--strict-mcp-config',
        '--permission-mode',
        'acceptEdits',
        '--allowedTools',
        ...rules0841('coding'),
        '--disallowedTools',
        ...CODING_DENIED_0841,
        '--input-format',
        'stream-json',
      ]);
      expect(flags(args)).toEqual(FLAGS_0841);
      // No per-turn settings file, MCP config, prompt tool or socket; no mode or deny rule since.
      expect(guard.host).toBe(true);
      expect(guard.settings).toBeUndefined();
      expect(guard.mcp).toBeUndefined();
      expect(run.asks).toBeUndefined();
      expect(args.some((arg) => arg.includes('ape-turn-') || arg.startsWith(tmpdir()))).toBe(false);
      for (const added of ['auto', 'bypassPermissions', PROMPT_TOOL, 'WebFetch'])
        expect(args).not.toContain(added);
      for (const added of [...SECRET_READS, ...PLANNING_LIMITS]) expect(args).not.toContain(added);
    });

  for (const work of ['planning', 'loop', 'design', 'validation', 'tests', 'fixes'] as const)
    for (const [level, never] of LEVELS)
      it(`${work} at ${level}${never ? ' with Never ask' : ''}`, () => {
        const { args } = launch(work, level, never, true);
        expect(args).toEqual(args0841(work));
        expect(args).not.toContain('Bash(pnpm format)');
        expect(flags(args)).toEqual(
          work === 'planning' || work === 'loop' ? PLANNING_FLAGS_0841 : FLAGS_0841,
        );
      });
});

describe('the chat on Autopilot, the mode on', () => {
  it('never says Auto mode is unavailable, since the turn never asks for it', () => {
    const init = JSON.stringify({ type: 'system', subtype: 'init', permissionMode: 'acceptEdits' });
    for (const host of [true, false]) {
      const root = mkdtempSync(join(sandbox, 'product-'));
      const guard = {
        level: 'auto' as const,
        neverAsk: false,
        host,
        allowed: [],
        args: new Set<string>(),
        close: () => {},
      };
      const adapter = claudeAdapter();
      adapter.buildArgs({ work: 'coding', folder: root, root, guard });
      expect(adapter.notice?.(init) !== undefined).toBe(!host);
    }
  });
});

describe('with the mode off nothing changes', () => {
  /** A launch's arguments with its own guard's file paths named, so two launches compare. */
  const named = ({ args, guard }: ReturnType<typeof launch>) =>
    args.map((arg) => (arg === guard.settings ? '<settings>' : arg === guard.mcp ? '<mcp>' : arg));

  it('a guarded coding turn keeps the limits hook, the permission tool and its socket', () => {
    const off = launch('coding', 'guide', false, false);
    expect(off.args).toEqual([
      ...claude.start,
      '--permission-mode',
      'acceptEdits',
      '--settings',
      off.guard.settings,
      '--mcp-config',
      off.guard.mcp,
      '--permission-prompt-tool',
      PROMPT_TOOL,
      '--allowedTools',
      ...claudeRules('coding', off.root),
      ...stepRules(off.root, 'coding'),
      '--disallowedTools',
      ...claudeDenied('coding', false),
      ...SECRET_READS,
      PROMPT_TOOL,
      ...claude.stdin,
    ]);
    expect(off.guard.host).toBeUndefined();
    expect(off.args).not.toContain('WebFetch');
  });

  for (const [work, level, never] of [
    ['coding', 'guide', false],
    ['coding', 'auto', true],
    ['design', 'review', false],
    ['planning', 'guide', false],
    ['planning', 'auto', false],
  ] as const)
    it(`${work} at ${level}: never registered, cleared, released or another product's`, () => {
      const root = mkdtempSync(join(sandbox, 'product-'));
      const plain = named(launch(work, level, never, undefined, root));
      expect(plain).toContain(
        work === 'planning' && level !== 'auto' ? PLANNING_SETTINGS : '<settings>',
      );
      // Cleared by a server without the mode.
      expect(named(launch(work, level, never, false, root))).toEqual(plain);
      // Another product's host-launched server changes nothing here.
      releases.push(registerHostLaunched(mkdtempSync(join(sandbox, 'other-')), true));
      expect(named(launch(work, level, never, undefined, root))).toEqual(plain);
      // A host-launched server that closed leaves the product as it was.
      registerHostLaunched(root, true)();
      expect(hostLaunched(root)).toBe(false);
      expect(named(launch(work, level, never, undefined, root))).toEqual(plain);
    });

  it('a server without the mode clears a mark left on its product folder', () => {
    const root = mkdtempSync(join(sandbox, 'product-'));
    const first = registerHostLaunched(root, true);
    expect(hostLaunched(root)).toBe(true);
    registerHostLaunched(root, false);
    expect(hostLaunched(root)).toBe(false);
    first();
  });
});

describe('a fresh turn', () => {
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(sandbox, 'home-'));
    mkdirSync(join(home, '.claude'));
    writeFileSync(
      join(home, '.claude/settings.json'),
      JSON.stringify({
        apiKeyHelper: 'node key-helper.js',
        permissions: { deny: ['Read(~/x/**)'] },
      }),
    );
    vi.stubEnv('HOME', home);
    vi.stubEnv('USERPROFILE', home);
  });
  afterEach(() => vi.unstubAllEnvs());

  const WRITES = ['Edit', 'Write', 'NotebookEdit', 'WebFetch', 'WebSearch', 'Task', 'Agent'];
  const expected = (folder: string, checks: boolean) => [
    ...claude.start,
    '--permission-mode',
    'dontAsk',
    '--settings',
    PLANNING_SETTINGS,
    '--allowedTools',
    'Read',
    'Glob',
    'Grep',
    ...(checks
      ? ['pnpm ape design check', 'pnpm ape i18n check'].flatMap((command) => [
          `Bash(${command})`,
          `PowerShell(${command})`,
        ])
      : []),
    '--disallowedTools',
    ...WRITES,
    ...(checks ? [] : ['Bash', 'PowerShell']),
    'Read(//**/.ape/comments/**)',
    ...secretReads(folder),
    ...PLANNING_LIMITS,
    ...claude.stdin,
  ];

  it('the mode on: the review and the critique carry 0.8.41-style arguments only', () => {
    const folder = mkdtempSync(join(sandbox, 'product-'));
    for (const checks of [false, true]) {
      const args = freshArgs({ folder, prompt: 'p', checks, home, host: true }, PLANNING_SETTINGS);
      expect(args).toEqual(expected(folder, checks));
      expect(flags(args)).toEqual(PLANNING_FLAGS_0841);
    }
  });

  it('the mode on: no settings file even with sign-in keys, and the launcher reads settings', async () => {
    const folder = mkdtempSync(join(sandbox, 'product-'));
    const { start, launches } = fakeAgent();
    const run = runFresh(start, { folder, prompt: 'p', home, host: true });
    expect(launches[0]?.args).toEqual(['exec', 'claude', ...expected(folder, false)]);
    await answer(launches[0], '{"findings":[]}');
    await run.result;
  });

  it('the mode off: unchanged, its own settings file and no settings sources', async () => {
    const folder = mkdtempSync(join(sandbox, 'product-'));
    const { start, launches } = fakeAgent();
    const run = runFresh(start, { folder, prompt: 'p', home });
    const args = launches[0]?.args.slice(2) ?? [];
    const file = args[args.indexOf('--settings') + 1] as string;
    expect(file).toContain('ape-fresh-');
    expect(args).toEqual(freshArgs({ folder, prompt: 'p', home }, file));
    expect(args).toContain('--setting-sources=');
    expect(args).toEqual(expect.arrayContaining(settingDenies(folder, home)));
    await answer(launches[0], '{"findings":[]}');
    await run.result;
  });

  for (const on of [true, false])
    it(`FreshLooks follows the product's mode (${on ? 'on' : 'off'}) for the review and the critique`, async () => {
      const root = mkdtempSync(join(sandbox, 'product-'));
      releases.push(registerHostLaunched(root, on));
      const { start, launches } = fakeAgent();
      const fresh = new FreshLooks(root, start, vi.fn());
      fresh.afterTurn(planningChat(), 1);
      fresh.afterSnapshot({ checkout: root }, 'prototype/snapshots/aaa1111');
      expect(launches).toHaveLength(2);
      for (const { args } of launches) {
        expect(args.includes('--setting-sources=')).toBe(!on);
        expect(args[args.indexOf('--settings') + 1] === PLANNING_SETTINGS).toBe(on);
      }
      await answer(launches[0], '{"findings":[]}');
      await answer(launches[1], CRITIQUE);
      fresh.close();
    });
});
