import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { basename, dirname, join, matchesGlob, resolve, sep } from 'node:path';
import type { AgentsFile, Chat, Level } from '@buffcore/contracts/workbench';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { neverAsk } from './commands/agents-file.ts';
import { PROMPT_TOOL, SECRET_READS } from './commands/ui/chat/claude-permissions.ts';
import { hookAnswer } from './commands/ui/chat/limits.ts';
import { askCard, ruleAllows } from './commands/ui/chat/permission-ask.ts';
import { PLANNING_SETTINGS } from './commands/ui/chat/permissions.ts';
import { PLANNING_LIMITS } from './commands/ui/chat/planning-limits.ts';
import { buildArgs, composePrompt } from './commands/ui/chat/prompt.ts';
import { guardArgument, openTurnGuard, type TurnGuard } from './commands/ui/chat/turn-guard.ts';
import type { Active } from './commands/ui/chat/turn-state.ts';

const levels = vi.hoisted(() => ({ level: 'guide' as Level, neverAsk: false }));
vi.mock('./commands/agents-file.ts', async (original) => ({
  ...(await original<typeof import('./commands/agents-file.ts')>()),
  effectiveLevel: () => levels.level,
  effectiveNeverAsk: () => levels.neverAsk,
}));

mkdirSync('.ape', { recursive: true });
const sandbox = realpathSync(mkdtempSync(resolve('.ape/permission-levels-')));
afterAll(() => {
  if (!sandbox.startsWith(`${resolve('.ape')}${sep}permission-levels-`))
    throw new Error('Unexpected');
  rmSync(sandbox, { recursive: true, force: true });
});

const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1];
const list = (args: string[], flag: string) => {
  const start = args.indexOf(flag);
  if (start < 0) return [];
  const end = args.findIndex((arg, index) => index > start && arg.startsWith('--'));
  return args.slice(start + 1, end < 0 ? undefined : end);
};

function launch(level: Level, never: boolean, work: Chat['work'] = 'design') {
  levels.level = level;
  levels.neverAsk = never;
  const root = mkdtempSync(join(sandbox, 'product-'));
  const chat = { id: 'c1', work, page: 'prototype', messages: [] } as unknown as Chat;
  const run = { chat, tree: root } as unknown as Active;
  const guard = openTurnGuard(run, root, () => {});
  const args = buildArgs('claude', { work, folder: root, root, guard });
  return { args, guard, run, root };
}

/**
 * What Claude Code does with one command under these flags, as the spike observed it: the hook
 * first, then the mode; on acceptEdits a command runs when every part is on the list, and
 * otherwise the person gets the card.
 */
function outcome(args: string[], guard: TurnGuard, command: string, cwd: string) {
  const call = JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd });
  const hook = installedHook(guard)(call);
  if (hook) return hook.decision === 'deny' ? 'refused' : 'person';
  const mode = after(args, '--permission-mode');
  if (mode === 'bypassPermissions') return 'runs';
  if (mode === 'auto') return 'classifier';
  const card = askCard(
    { tool: 'Bash', input: { command } },
    { folder: cwd, allowed: guard.allowed },
  );
  return card.rules.length ? 'person' : 'runs';
}

/** The limits hook as the launch installed it: its work, level and whether it may ask, read back. */
function installedHook(guard: TurnGuard) {
  const command: string = JSON.parse(readFileSync(guard.settings as string, 'utf8')).hooks
    .PreToolUse[0].hooks[0].command;
  const [, work, level, asking, root] = / (\w+) (\w+) (asks|never) "([^"]+)"$/.exec(command) ?? [];
  return (call: string) => hookAnswer(call, work as string, level, root, asking === 'never');
}

const IN_LIST = 'pnpm ape prototype snapshot --scene x';
const OUTSIDE = 'node scripts/tidy.mjs';
const LIMIT = 'curl https://example.test/x';
const PIPED = `${IN_LIST} | node scripts/count.mjs`;

describe('permissions follow the level', () => {
  const table: [Level, boolean, string, Record<string, string>][] = [
    ['lead', false, 'acceptEdits', { IN_LIST: 'runs', OUTSIDE: 'person', PIPED: 'person' }],
    ['review', false, 'acceptEdits', { IN_LIST: 'runs', OUTSIDE: 'person', PIPED: 'person' }],
    ['guide', false, 'acceptEdits', { IN_LIST: 'runs', OUTSIDE: 'person', PIPED: 'person' }],
    ['auto', false, 'auto', { IN_LIST: 'classifier', OUTSIDE: 'classifier', PIPED: 'classifier' }],
    ['auto', true, 'bypassPermissions', { IN_LIST: 'runs', OUTSIDE: 'runs', PIPED: 'runs' }],
    // Never ask holds at every level: nothing outside a list waits for the person.
    ['guide', true, 'bypassPermissions', { IN_LIST: 'runs', OUTSIDE: 'runs', PIPED: 'runs' }],
    ['review', true, 'bypassPermissions', { IN_LIST: 'runs', OUTSIDE: 'runs', PIPED: 'runs' }],
    ['lead', true, 'bypassPermissions', { IN_LIST: 'runs', OUTSIDE: 'runs', PIPED: 'runs' }],
  ];
  for (const [level, never, mode, expected] of table)
    it(`${level}${never ? ' with Never ask' : ''}: ${mode}, with the limits hook and the card`, () => {
      const { args, guard, root } = launch(level, never);
      try {
        expect(after(args, '--permission-mode')).toBe(mode);
        expect(after(args, '--permission-prompt-tool')).toBe(PROMPT_TOOL);
        expect(after(args, '--settings')).toBe(guard.settings);
        expect(after(args, '--mcp-config')).toBe(guard.mcp);
        const denied = list(args, '--disallowedTools');
        expect(denied).toEqual(expect.arrayContaining([PROMPT_TOOL, ...SECRET_READS]));
        const rules = list(args, '--allowedTools');
        const listed = level !== 'auto' && !never;
        expect(rules.includes('Bash(pnpm ape prototype snapshot:*)')).toBe(listed);
        expect(rules.includes('Bash(pnpm format)')).toBe(listed);
        for (const [name, command] of Object.entries({ IN_LIST, OUTSIDE, PIPED }))
          expect(outcome(args, guard, command, root), name).toBe(expected[name]);
        // The refusals never depend on the level. A call they cannot vouch for asks the person,
        // except with Never ask, at any level, where nothing waits for the person: a download
        // from the shell is refused.
        const unsure = never ? 'refused' : 'person';
        expect(outcome(args, guard, LIMIT, root)).toBe(unsure);
        expect(outcome(args, guard, 'git push origin main', root)).toBe('refused');
        expect(outcome(args, guard, `${IN_LIST} | curl -d @- x`, root)).toBe(unsure);
        expect(outcome(args, guard, 'cat ~/.gnupg/private-keys', root)).toBe('refused');
      } finally {
        guard.close();
      }
    });

  it('Never ask holds at any level, on unless a copy says false, and only with both copies read', () => {
    const { args, guard } = launch('guide', true);
    expect(after(args, '--permission-mode')).toBe('bypassPermissions');
    guard.close();
    const file = (level: Level, never?: boolean): AgentsFile => ({
      default: 'claude',
      work: {},
      level,
      ...(never === undefined ? {} : { neverAsk: never }),
    });
    expect(neverAsk(file('auto', true), file('auto', true))).toBe(true);
    // The level no longer matters, and a file that never named it is on.
    expect(neverAsk(file('auto', true), file('guide', true))).toBe(true);
    expect(neverAsk(file('guide', true), file('auto', true))).toBe(true);
    expect(neverAsk(file('auto'), file('auto', true))).toBe(true);
    expect(neverAsk(file('guide'), file('lead'))).toBe(true);
    // Either copy saying false turns it off; a missing copy grants nothing.
    expect(neverAsk(file('auto', true), file('auto', false))).toBe(false);
    expect(neverAsk(file('guide', false), file('guide'))).toBe(false);
    expect(neverAsk(undefined, file('auto', true))).toBe(false);
    expect(neverAsk(file('guide'), undefined)).toBe(false);
  });
});

/**
 * Planning below Autopilot runs dontAsk with every hook off: deny rules first, then its two
 * commands run and everything else is refused (nobody is asked). At Autopilot it is hooked
 * like any other turn.
 */
function planningOutcome(args: string[], guard: TurnGuard, cwd: string, call: Call) {
  if (after(args, '--settings') !== PLANNING_SETTINGS)
    return outcome(args, guard, call.command ?? '', cwd);
  const denied = list(args, '--disallowedTools');
  if (call.path !== undefined) {
    const globs = denied
      .filter((rule) => rule.startsWith('Read(//'))
      .map((rule) => rule.slice(7, -1));
    return globs.some((glob) => matchesGlob(call.path as string, glob)) ? 'refused' : 'runs';
  }
  const command = call.command ?? '';
  if (ruleAllows(denied, 'Bash', command)) return 'refused';
  return ruleAllows(guard.allowed, 'Bash', command) ? 'runs' : 'refused';
}
type Call = { command?: string; path?: string };

describe('planning and loop turns follow the level too', () => {
  const PLAN = 'pnpm ape change new notes';
  const table: [Level, boolean, string, Record<string, string>][] = [
    ['lead', false, 'dontAsk', { PLAN: 'runs', OUTSIDE: 'refused', LIMIT: 'refused' }],
    ['review', false, 'dontAsk', { PLAN: 'runs', OUTSIDE: 'refused', LIMIT: 'refused' }],
    ['guide', false, 'dontAsk', { PLAN: 'runs', OUTSIDE: 'refused', LIMIT: 'refused' }],
    ['auto', false, 'auto', { PLAN: 'classifier', OUTSIDE: 'classifier', LIMIT: 'person' }],
    ['auto', true, 'bypassPermissions', { PLAN: 'runs', OUTSIDE: 'runs', LIMIT: 'refused' }],
    // With Never ask planning below Autopilot is hooked and runs like Autopilot's.
    ['guide', true, 'bypassPermissions', { PLAN: 'runs', OUTSIDE: 'runs', LIMIT: 'refused' }],
    ['lead', true, 'bypassPermissions', { PLAN: 'runs', OUTSIDE: 'runs', LIMIT: 'refused' }],
  ];
  for (const work of ['planning', 'loop'] as const)
    for (const [level, never, mode, expected] of table)
      it(`${work}, ${level}${never ? ' with Never ask' : ''}: ${mode}`, () => {
        const { args, guard, root } = launch(level, never, work);
        try {
          const hooked = level === 'auto' || never;
          expect(after(args, '--permission-mode')).toBe(mode);
          expect(after(args, '--settings')).toBe(hooked ? guard.settings : PLANNING_SETTINGS);
          expect(args.includes('--permission-prompt-tool')).toBe(hooked);
          expect(args.includes('--mcp-config')).toBe(hooked);
          const denied = list(args, '--disallowedTools');
          // The planning denies hold at every level; the limit denies only where no hook runs.
          expect(denied).toEqual(expect.arrayContaining([...SECRET_READS, 'Edit(plan/agents.md)']));
          // On Autopilot planning edits anywhere, so it keeps the hooks', commands' and chats' files.
          for (const rule of [
            'Edit(//**/.claude/**)',
            'Edit(//**/.githooks/**)',
            'Edit(//**/package.json)',
            'Edit(//**/.ape/chats/**)',
          ])
            expect(denied.includes(rule), rule).toBe(hooked);
          expect(PLANNING_LIMITS.every((rule) => denied.includes(rule))).toBe(!hooked);
          expect(PLANNING_LIMITS.some((rule) => denied.includes(rule))).toBe(!hooked);
          const rules = list(args, '--allowedTools');
          expect(rules.includes('Bash(pnpm ape change new:*)')).toBe(!hooked);
          expect(rules.includes('Edit(plan/**)')).toBe(!hooked);
          const shell = (command: string) => planningOutcome(args, guard, root, { command });
          for (const [name, command] of Object.entries({ PLAN, OUTSIDE, LIMIT }))
            expect(shell(command), name).toBe(expected[name]);
          // The refusals hold at every level, Never ask included.
          expect(shell('git push origin main')).toBe('refused');
          expect(shell('pnpm ape deploy')).toBe('refused');
          expect(shell('cat ~/.aws/credentials')).toBe('refused');
          if (hooked) {
            const call = (tool: string, input: object) =>
              hookAnswer(JSON.stringify({ tool_name: tool, tool_input: input, cwd: root }), work)
                ?.decision;
            expect(call('Read', { file_path: '.env.production' })).toBe('deny');
            expect(call('WebFetch', { url: 'https://example.test' })).toBe('ask');
            const fetch = JSON.stringify({ tool_name: 'WebFetch', tool_input: { url: 'x' } });
            expect(installedHook(guard)(fetch)?.decision).toBe(never ? undefined : 'ask');
            const settings = JSON.parse(readFileSync(guard.settings as string, 'utf8'));
            expect(settings.hooks.PreToolUse[0].hooks[0].command).toMatch(
              new RegExp(` ${work} ${level} ${never ? 'never' : 'asks'} "[^"]+"$`),
            );
          } else {
            const file = (path: string) => planningOutcome(args, guard, root, { path });
            expect(file('.env.production')).toBe('refused');
            expect(file('.env.staging')).toBe('refused');
            expect(file('plan/notes.md')).toBe('runs');
            expect(denied).toContain('WebFetch');
            expect(denied).toContain('PowerShell(Invoke-WebRequest:*)');
          }
        } finally {
          guard.close();
        }
      });
});

describe("a launch's guard", () => {
  it('installs the hook that refuses limits, even in bypass, and closes with the launch', () => {
    const { guard, root } = launch('auto', true);
    const settings = JSON.parse(readFileSync(guard.settings as string, 'utf8'));
    expect(settings.disableAllHooks).toBe(false);
    const command: string = settings.hooks.PreToolUse[0].hooks[0].command;
    expect(settings.hooks.PreToolUse[0].matcher).toBe('*');
    const [, node, hook, work, level, asking, product] =
      /^"([^"]+)" "([^"]+)" (\w+) (\w+) (\w+) "([^"]+)"$/.exec(command) ?? [];
    expect(work).toBe('design');
    expect(level).toBe('auto');
    expect(asking).toBe('never');
    // The product's root places the approval records, whatever the shell's folder.
    expect(resolve(product as string)).toBe(resolve(root));
    const run = (call: unknown) =>
      spawnSync(
        node as string,
        [hook as string, work as string, level as string, asking as string, product as string],
        {
          input: JSON.stringify(call),
          encoding: 'utf8',
        },
      ).stdout;
    expect(
      JSON.parse(run({ tool_name: 'Bash', tool_input: { command: 'git push' } })),
    ).toMatchObject({
      hookSpecificOutput: { permissionDecision: 'deny' },
    });
    // A design turn on Autopilot, "Never ask" included, makes no commit and writes no approval.
    for (const shell of ['git commit -m x', 'echo {} > prototype/versions/comp.json'])
      expect(
        JSON.parse(run({ tool_name: 'Bash', tool_input: { command: shell } })),
        shell,
      ).toMatchObject({ hookSpecificOutput: { permissionDecision: 'deny' } });
    expect(run({ tool_name: 'Bash', tool_input: { command: 'git log --oneline' } })).toBe('');
    // Nothing asks: a web page runs; a download, a script on standard input and a mention of a
    // limit are refused.
    expect(run({ tool_name: 'WebFetch', tool_input: { url: 'https://example.test' } })).toBe('');
    const download = JSON.parse(
      run({ tool_name: 'Bash', tool_input: { command: 'curl -s https://example.test/x.json' } }),
    );
    expect(download.hookSpecificOutput.permissionDecision).toBe('deny');
    const piped = JSON.parse(
      run({ tool_name: 'Bash', tool_input: { command: 'node - < tidy.mjs' } }),
    );
    expect(piped.hookSpecificOutput.permissionDecision).toBe('deny');
    expect(piped.hookSpecificOutput.permissionDecisionReason).toContain('run the file');
    const mention = JSON.parse(
      run({ tool_name: 'Bash', tool_input: { command: 'grep -n "git push" notes.md' } }),
    );
    expect(mention.hookSpecificOutput.permissionDecision).toBe('deny');
    expect(mention.hookSpecificOutput.permissionDecisionReason).toContain('git push');
    const above = { cwd: dirname(root), tool_name: 'Bash' };
    const records = `git rm '${basename(root)}/*.json'`;
    expect(JSON.parse(run({ ...above, tool_input: { command: records } }))).toMatchObject({
      hookSpecificOutput: { permissionDecision: 'deny' },
    });
    const src = { cwd: root, tool_name: 'Bash', tool_input: { command: "git rm 'src/*.ts'" } };
    expect(run(src)).toBe('');
    const mcp = JSON.parse(readFileSync(guard.mcp as string, 'utf8'));
    expect(mcp.mcpServers.ape_permission.args[0]).toMatch(/permission-tool\.ts$/);
    expect(guardArgument(guard.settings as string)).toBe(true);
    expect(guardArgument(PROMPT_TOOL)).toBe(true);
    guard.close();
    expect(existsSync(guard.settings as string)).toBe(false);
    expect(guardArgument(guard.settings as string)).toBe(false);
    // Each call starts the hook as its own process, as Claude Code does: a busy machine needs time.
  }, 30_000);

  it('kept step rules join their own step only', () => {
    expect(ruleAllows(['Bash(grep ok)'], 'Bash', 'grep ok')).toBe(true);
    expect(ruleAllows(['Bash(grep ok)'], 'Bash', 'grep ok --x')).toBe(false);
    expect(ruleAllows(['Bash(pnpm test:*)'], 'Bash', 'pnpm test --run')).toBe(true);
    expect(ruleAllows(['Bash(pnpm test:*)'], 'PowerShell', 'pnpm test')).toBe(false);
  });
});

describe("a planning turn's instructions", () => {
  it('name the two commands below Autopilot, and the plan/ scope and the limits at Autopilot', () => {
    const chat = (work: Chat['work']) =>
      ({ id: 'c1', agent: 'claude', work, page: 'plan', messages: [] }) as unknown as Chat;
    levels.level = 'guide';
    levels.neverAsk = false;
    const listed = composePrompt(chat('planning'), sandbox);
    expect(listed).toContain('You can run only `pnpm ape change`');
    expect(listed).not.toContain('some calls are always refused');
    levels.level = 'auto';
    const autopilot = composePrompt(chat('loop'), sandbox);
    expect(autopilot).not.toContain('You can run only');
    expect(autopilot).toContain('Change only files under plan/');
    expect(autopilot).toContain('some calls are always refused');
    expect(autopilot).toContain('write it to a file and run the file');
    // With Never ask the agent hears that nothing waits for the person.
    levels.neverAsk = true;
    const never = composePrompt(chat('loop'), sandbox);
    expect(never).toContain('Some calls are always refused');
    expect(never).toContain('Nothing here waits for the person');
    expect(never).not.toContain('a network download waits for the person');
    levels.neverAsk = false;
    // Autopilot has no list to pause on, design turns included.
    expect(autopilot).not.toContain('the turn pauses');
    expect(composePrompt(chat('design'), sandbox)).not.toContain('the turn pauses');
    levels.level = 'guide';
    expect(composePrompt(chat('design'), sandbox)).toContain('the turn pauses');
    // With Never ask below Autopilot: no list, no pause, and nothing waits for the person.
    levels.neverAsk = true;
    const planning = composePrompt(chat('planning'), sandbox);
    expect(planning).not.toContain('You can run only');
    expect(planning).toContain('Change only files under plan/');
    expect(planning).toContain('Nothing here waits for the person');
    const design = composePrompt(chat('design'), sandbox);
    expect(design).not.toContain('the turn pauses');
    expect(design).toContain('Nothing here waits for the person');
    levels.neverAsk = false;
  });
});
