import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PassThrough } from 'node:stream';
import type { Chat } from '@buffcore/contracts/workbench';
import { afterAll, expect, it, vi } from 'vitest';
import { PROMPT_TOOL, SECRET_READS } from './commands/ui/chat/claude-permissions.ts';
import { shimPermissionArgs } from './commands/ui/chat/permissions.ts';
import { buildArgs, composePrompt } from './commands/ui/chat/prompt.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import type { Start } from './commands/ui/runner.ts';
import { clearProducts, git, product, put } from './test/autopilot-fixture.ts';
import { promptText } from './test/prompt-text.ts';

// The commands a coding turn is granted (WORKBENCH.md), written out apart from permissions.ts.
const CODING = [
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
const OWN = [
  'pnpm ape change C-007',
  'pnpm ape change C-007 --check',
  'pnpm ape change --check C-007',
];
const TOOLS = ['Bash', 'PowerShell'];
const ADD = 'Never run `pnpm ape add`. When asked to add an extension, reply with this sentence:';
const both = (commands: string[]) =>
  commands.flatMap((command) => TOOLS.map((tool) => `${tool}(${command})`));
const STREAM = ['--input-format', 'stream-json'];
const allowed = (args: string[]) =>
  args.slice(args.indexOf('--allowedTools') + 1, args.indexOf('--disallowedTools'));

afterAll(clearProducts);

/** A product on main with an approved C-007, its worktree on the change's branch. */
function changeProduct(level = 'guide') {
  const root = product(level);
  const at = '2026-11-03T12:00:00.000Z';
  const commit = 'a'.repeat(40);
  const version = { version: 1, commit, at, why: 'Fixture', report: 'r', data: 'd', design: 'e' };
  const signature = { by: 'fixture@example.test', at, commit, fingerprint: 'r:d:e' };
  put(
    root,
    'prototype/versions/C-007.json',
    JSON.stringify({
      change: 'C-007',
      versions: [version],
      approved: { version: 1, approval: { kind: 'prototype', signatures: [signature] } },
    }),
  );
  return root;
}

/** Launch a turn the way the studio does, with a fake process: its arguments, folder and stdin. */
async function launch(work: Chat['work'], level?: 'auto') {
  const root = changeProduct(level);
  let input = '';
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  }) as unknown as ChildProcess;
  child.stdin?.on('data', (chunk) => {
    input += chunk;
  });
  const start = vi.fn<Start>(() => child);
  const engine = new ChatEngine(root, {
    start,
    detect: async () => [{ id: 'claude', state: 'ready' }],
    worktree: async (base, change) => {
      const path = join(base, '.ape', 'worktrees', change);
      git(base, 'worktree', 'add', '-qb', `change/${change}-notes`, path);
      return path;
    },
  });
  try {
    const chat = await engine.create({ work, change: 'C-007', page: 'work' });
    await engine.send(chat.id, 'Build it.');
    expect(start).toHaveBeenCalledOnce();
    const [spec, cwd] = start.mock.calls[0] as Parameters<Start>;
    const logs = spec.env?.CLAUDE_CODE_TMPDIR;
    const outputFolder = logs && existsSync(logs) ? dirname(realpathSync.native(logs)) : undefined;
    child.emit('close', 1);
    return { root, args: spec.args.slice(2), cwd, input: promptText(input), logs, outputFolder };
  } finally {
    await engine.shutdown();
  }
}

it.each(['coding', 'tests', 'fixes'] as const)(
  'a %s turn starts in the worktree with every coding rule, for Bash and PowerShell, and is told them',
  async (work) => {
    const { root, args, cwd, input, logs, outputFolder } = await launch(work, 'auto');
    expect(cwd).toBe(join(root, '.ape', 'worktrees', 'C-007'));
    // Autopilot, with Skip permission prompts on as a file that never names it is: bypass with
    // the limits hook and the card, and no step list.
    expect(args[args.indexOf('--permission-mode') + 1]).toBe('bypassPermissions');
    expect(args).not.toContain('--allowedTools');
    expect(args).toContain('--permission-prompt-tool');
    // The step's list is still what the instructions name, and what other levels allow.
    const rules = allowed(buildArgs('claude', { work, folder: cwd, root, page: 'work' }));
    expect(rules).toEqual(both([...CODING, ...OWN]));
    expect(args.slice(args.indexOf('--disallowedTools') + 1)).toEqual([
      'Read(//**/.ape/comments/**)',
      'Edit(//**/.ape/comments/**)',
      'Edit(//**/ape-autopilot-merge-hold)',
      'Edit(//**/ape-autopilot-merge-hold.lock)',
      'Edit(plan/agents.md)',
      'Edit(//**/plan/agents.md)',
      'Edit(plan/places.json)',
      'Edit(//**/plan/places.json)',
      'Edit(//**/.ape/chats/**)',
      'Edit(//**/prototype/versions/**)',
      ...SECRET_READS,
      PROMPT_TOOL,
      ...STREAM,
    ]);
    expect(outputFolder).toBe(realpathSync.native(tmpdir()));
    expect(existsSync(logs as string)).toBe(false);
    // The Windows shim quotes only code-owned values: each rule must pass it too.
    const shim = shimPermissionArgs(root, cwd);
    for (const rule of rules) expect(shim.has(rule), rule).toBe(true);
    for (const command of [...CODING.map((c) => c.replace(/:\*$/, '')), ...OWN.slice(0, 2)])
      expect(input, command).toContain(`\`${command}\``);
    expect(input).toContain(
      'run `pnpm test`, then `pnpm ape coverage` (`pnpm coverage` runs both)',
    );
    expect(input).toContain('run `pnpm ape prototype data --check --change <id>`');
    expect(input).toContain('Autopilot:');
    expect(input).toContain(
      'Run `pnpm check`, `pnpm typecheck`, `pnpm lint`, `pnpm verify` and `pnpm test` in the foreground without output redirects or Monitor.',
    );
    expect(input).toContain(
      'While you work, run `pnpm check`: it checks what this change touched, reusing saved results. `pnpm verify` is the full check, run before a ship.',
    );
    expect(input).not.toContain('--force');
    expect(rules).toContain('Bash(pnpm check:*)');
    expect(input).toContain(ADD);
  },
);

it('keeps direct vitest, biome --write, ape add and other change ids refused', async () => {
  const { args } = await launch('coding');
  const rules = allowed(args);
  for (const command of [
    'pnpm exec vitest run',
    'pnpm vitest',
    'npx vitest run',
    'pnpm exec biome check --write .',
    'pnpm biome check --write .',
    'pnpm format',
    'pnpm ape add ./packages/notes',
    'pnpm ape add @buffcore/payments',
    'pnpm ape change C-007 --json',
    'pnpm ape change C-007 merge',
    'pnpm ape change C-008',
    'pnpm ape change',
    'pnpm ape prototype approve C-007',
  ])
    for (const tool of TOOLS)
      expect(
        rules.some((rule) => matches(rule, tool, command)),
        `${tool}: ${command}`,
      ).toBe(false);
});

it('leaves Plan, Brand and Prototype launches as they were, without coding rules or words', () => {
  const root = changeProduct();
  put(
    root,
    'package.json',
    JSON.stringify({ scripts: { test: 'vitest run', typecheck: 'tsc', lint: 'biome check .' } }),
  );
  const tree = join(root, '.ape', 'worktrees', 'C-007');
  git(root, 'worktree', 'add', '-qb', 'change/C-007-notes', tree);
  const head = ['-p', '--output-format', 'stream-json', '--verbose', '--strict-mcp-config'];
  const levels = ['Edit(plan/agents.md)', 'Edit(//**/plan/agents.md)'];
  const places = ['Edit(plan/places.json)', 'Edit(//**/plan/places.json)'];
  const personFiles = [
    'Read(//**/.ape/comments/**)',
    'Edit(//**/.ape/comments/**)',
    'Edit(//**/ape-autopilot-merge-hold)',
    'Edit(//**/ape-autopilot-merge-hold.lock)',
  ];
  const guarded = ['Edit(//**/prototype/versions/**)', 'Edit(//**/.ape/worktrees/**)'];
  const files = [
    ...['package.json', 'package.yaml', 'package.json5', '.pnpmfile.cjs', 'pnpm-workspace.yaml'],
    ...['.npmrc', 'buffcore.config.ts', 'node_modules/**', '.claude/**', '.codex/**'],
    ...['.githooks/**', '.github/**', '.mcp.json'],
  ].map((path) => `Edit(//**/${path})`);
  const design = [
    ...['pnpm ape design check:*', 'pnpm ape i18n check:*', 'pnpm ape design diff:*'],
    ...['pnpm ape prototype snapshot:*', 'pnpm ape prototype data:*'],
    ...['pnpm ape prototype version:*', 'pnpm ape prototype export:*', 'pnpm format'],
  ];
  const designArgs = [
    ...head,
    ...['--permission-mode', 'acceptEdits', '--allowedTools'],
    ...both([...design, 'pnpm test', 'pnpm typecheck', 'pnpm lint']),
    ...['--disallowedTools', ...personFiles, ...levels, ...places, 'Edit(//**/.ape/chats/**)'],
    ...guarded,
    ...files,
    ...STREAM,
  ];
  for (const page of ['brand', 'prototype'] as const)
    for (const folder of [root, tree])
      expect(buildArgs('claude', { work: 'design', page, change: 'C-007', folder, root })).toEqual(
        designArgs,
      );
  const planArgs = [
    ...head,
    ...['--permission-mode', 'dontAsk', '--settings', '{"disableAllHooks":true}'],
    '--allowedTools',
    ...both(['pnpm ape change', 'pnpm ape change new:*']),
    'Edit(plan/**)',
    ...['--disallowedTools', ...personFiles, ...levels, ...places, ...guarded],
    ...['Edit(plan/**/.claude/**)', 'Edit(plan/**/node_modules/**)', 'Edit(plan/**/biome.json*)'],
    ...STREAM,
  ];
  for (const work of ['planning', 'loop'] as const)
    expect(buildArgs('claude', { work, page: 'plan', folder: tree, root })).toEqual(planArgs);
  expect(buildArgs('claude', { work: 'validation', folder: tree, root })).toEqual([
    ...head,
    '--permission-mode',
    'acceptEdits',
    '--allowedTools',
    ...both([
      'pnpm ape design check:*',
      'pnpm ape i18n check:*',
      'pnpm ape prototype data:*',
      'pnpm ape prototype snapshot:*',
    ]),
    '--disallowedTools',
    ...personFiles,
    ...levels,
    ...places,
    'Edit(//**/.ape/chats/**)',
    ...guarded,
    ...files,
    ...STREAM,
  ]);
  for (const work of ['planning', 'loop', 'design', 'validation'] as const) {
    const rules = allowed(buildArgs('claude', { work, folder: tree, root }));
    // The sample-data and the translations checks are shared: design and validation turns have them too.
    const shared = both(['pnpm ape prototype data:*', 'pnpm ape i18n check:*']);
    for (const rule of both([...CODING, ...OWN]))
      expect(rules.includes(rule), `${work}: ${rule}`).toBe(
        shared.includes(rule) && (work === 'design' || work === 'validation'),
      );
    const chat = { work, page: 'brand', change: 'C-007', agent: 'claude', messages: [] };
    const words = composePrompt({ id: 'x', title: 'x', state: 'idle', ...chat } as Chat, root);
    expect(words).not.toContain('one command per call');
    expect(words).not.toContain('in the foreground');
    expect(words).not.toContain(ADD);
  }
});

it('tells every coding agent about ape add, and only Claude its command list', () => {
  const root = changeProduct();
  for (const agent of ['claude', 'codex', 'opencode'] as const) {
    const chat = { id: 'x', title: 'x', state: 'idle', work: 'coding', page: 'work' } as const;
    const words = composePrompt({ ...chat, change: 'C-007', agent, messages: [] }, root);
    expect(words).toContain(ADD);
    expect(words.includes('`pnpm ape change C-007`')).toBe(agent === 'claude');
    expect(words.includes('in the foreground')).toBe(agent === 'claude');
  }
});

/** Claude Code's documented matching: an exact rule, or a `:*` prefix ending at a space. */
function matches(rule: string, tool: string, command: string): boolean {
  if (!rule.startsWith(`${tool}(`) || !rule.endsWith(')')) return false;
  const pattern = rule.slice(tool.length + 1, -1);
  if (!pattern.endsWith(':*')) return command === pattern;
  const bare = pattern.slice(0, -2);
  return command === bare || command.startsWith(`${bare} `);
}
