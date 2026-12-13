// C10's "always ask": the settings `ape agents write` makes ask before `ape report send`,
// `ape usage on` and `ape letter`, in every form an agent writes them, and no allow rule of the
// person's outranks it. Each agent's matcher is modelled here from its documented order:
// Claude Code deny > ask > allow; OpenCode the last matching pattern; Codex the strictest rule.
import type { AgentLimits } from '@buffcore/config';
import { describe, expect, it } from 'vitest';
import { ASK_COMMANDS, CLAUDE_REPORT_TOOL, CODEX_STARTS } from './commands/agents/ask.ts';
import {
  agentFiles,
  CLAUDE_SETTINGS,
  CODEX_RULES,
  OPENCODE_SETTINGS,
  WRITTEN,
} from './commands/agents/files.ts';

const list: AgentLimits = { hidden: ['.env'], protected: [], owners: [] };
const write = (files: Record<string, string> = {}) =>
  agentFiles(list, { config: 'buffcore.config.ts', pnpm: '9.15.4', read: (p) => files[p] });

const glob = (pattern: string, text: string) =>
  new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*')}$`).test(text);

type Decision = 'allow' | 'ask' | 'deny' | 'none';

/** Claude Code's decision for a Bash or PowerShell command, or (no command) a whole tool. */
function claude(settings: string, command: string, tool = 'Bash'): Decision {
  const permissions = JSON.parse(settings).permissions ?? {};
  const hits = (kind: string) =>
    ((permissions[kind] ?? []) as string[]).some((rule) => {
      if (rule === tool || (tool.startsWith('mcp__') && tool.startsWith(`${rule}__`))) return true;
      const inner =
        rule.startsWith(`${tool}(`) && rule.endsWith(')')
          ? rule.slice(tool.length + 1, -1)
          : undefined;
      return inner !== undefined && glob(inner.replace(/:\*$/, '*'), command);
    });
  for (const kind of ['deny', 'ask', 'allow'] as const) if (hits(kind)) return kind;
  return 'none';
}

function openCode(settings: string, command: string): Decision {
  const bash = JSON.parse(settings).permission?.bash;
  if (typeof bash === 'string') return bash as Decision;
  let decision: Decision = 'none';
  for (const [pattern, action] of Object.entries(bash ?? {}))
    if (glob(pattern, command)) decision = action as Decision;
  return decision;
}

function codex(rules: string[], command: string): Decision {
  const words = command.split(/\s+/).filter(Boolean);
  const order: Decision[] = ['none', 'allow', 'ask', 'deny'];
  let decision: Decision = 'none';
  for (const text of rules)
    for (const [, pattern, kind] of text.matchAll(
      /prefix_rule\(pattern = \[(.*?)\], decision = "(\w+)"\)/g,
    )) {
      const prefix = JSON.parse(`[${pattern}]`) as string[];
      if (!prefix.every((w, i) => words[i] === w)) continue;
      const found: Decision = kind === 'prompt' ? 'ask' : kind === 'forbidden' ? 'deny' : 'allow';
      if (order.indexOf(found) > order.indexOf(decision)) decision = found;
    }
  return decision;
}

const ARGS: Record<string, string> = {
  'report send': 'report send d1',
  'usage on': 'usage on',
  letter: 'letter someone@example.com',
};
const NEVER = ['usage off', 'usage off --json', 'usage sample', 'usage log --json', 'report draft'];

/** The programs' starts for the wildcard agents: launchers, the package's name, a node path. */
const WILDCARD_STARTS = [
  'ape',
  'pnpm ape',
  'pnpm -s ape',
  'npx -y ape',
  'pnpm exec ape',
  'node packages/cli/bin/ape.mjs',
  'npx @buffcore/cli',
  'pnpm dlx @buffcore/cli',
  'A=1 ape',
  'sh -c "ape',
];
const CODEX_FORMS = CODEX_STARTS.map((start) => start.join(' '));

/** Every form: a start, single or double spaces, and (for wildcards) a flag and quotes. */
function forms(words: string, starts: string[], wildcard: boolean): string[] {
  const out: string[] = [];
  const parts = words.split(' ');
  for (const start of starts)
    for (const space of [' ', '  '])
      for (const flag of wildcard ? ['', '--json '] : [''])
        for (const quote of wildcard && parts.length > 1 ? ['', '"', "'"] : ['']) {
          const last = parts.length > 1 ? 1 : -1;
          const said = parts.map((w, i) => (i === last ? `${quote}${w}${quote}` : w));
          out.push(`${start}${space}${flag}${said.join(space)}`);
        }
  return out;
}

/** A small seeded random, so a failure repeats. */
function random(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2 ** 31;
    return s / 2 ** 31;
  };
}
const pick = <T>(next: () => number, from: readonly T[]) => from.filter(() => next() < 0.5);

const CLAUDE_ALLOWS = [
  'Bash(*)',
  'Bash(ape *)',
  'Bash(pnpm ape *)',
  'Bash(pnpm ape usage on)',
  'Bash(npx ape:*)',
  'Bash(*letter*)',
  'PowerShell(*)',
  'mcp__ape',
  'mcp__ape__report_send',
];
const OPENCODE_ALLOWS = ['*', 'ape *', 'pnpm ape *', '*usage on*', '*ape*letter*', 'npx *'];

describe('the always-ask rules', () => {
  const files = write();

  it('are written for each agent, and Codex gets its rules file', () => {
    expect(WRITTEN).toContain(CODEX_RULES);
    expect(files[CODEX_RULES]).toMatch(/^# What Codex asks before running, written by ape/);
    expect(ASK_COMMANDS.map((c) => c.join(' '))).toEqual(['report send', 'usage on', 'letter']);
  });

  for (const [words, args] of Object.entries(ARGS)) {
    it(`ask before ape ${words} in every form, per agent`, () => {
      for (const form of forms(args, WILDCARD_STARTS, true)) {
        expect(claude(files[CLAUDE_SETTINGS] as string, form), form).toBe('ask');
        expect(claude(files[CLAUDE_SETTINGS] as string, form, 'PowerShell'), form).toBe('ask');
        expect(openCode(files[OPENCODE_SETTINGS] as string, form), form).toBe('ask');
      }
      for (const form of forms(args, CODEX_FORMS, false))
        expect(codex([files[CODEX_RULES] as string], form), form).toBe('ask');
    });
  }

  it('never ask before ape usage off (or the other commands)', () => {
    for (const words of NEVER) {
      for (const form of forms(words, WILDCARD_STARTS, false)) {
        expect(claude(files[CLAUDE_SETTINGS] as string, form), form).toBe('none');
        expect(claude(files[CLAUDE_SETTINGS] as string, form, 'PowerShell'), form).toBe('none');
        expect(openCode(files[OPENCODE_SETTINGS] as string, form), form).toBe('none');
      }
      for (const form of forms(words, CODEX_FORMS, false))
        expect(codex([files[CODEX_RULES] as string], form), form).toBe('none');
    }
  });

  it('property: no allow rule the person already has outranks the ask, in any agent', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const next = random(seed);
      const ownAsk = next() < 0.5 ? ['Bash(git push:*)'] : [];
      const bash =
        next() < 0.2
          ? 'allow'
          : Object.fromEntries(pick(next, OPENCODE_ALLOWS).map((p) => [p, 'allow']));
      const written = write({
        [CLAUDE_SETTINGS]: JSON.stringify({
          permissions: { allow: pick(next, CLAUDE_ALLOWS), ask: ownAsk },
        }),
        [OPENCODE_SETTINGS]: JSON.stringify({ permission: { bash } }),
      });
      const codexAllow = pick(next, CODEX_FORMS)
        .map(
          (l) =>
            `prefix_rule(pattern = [${l
              .split(' ')
              .map((w) => JSON.stringify(w))
              .join(', ')}], decision = "allow")`,
        )
        .join('\n');
      for (const args of Object.values(ARGS)) {
        for (const form of forms(args, WILDCARD_STARTS, true)) {
          expect(claude(written[CLAUDE_SETTINGS] as string, form), `${seed} ${form}`).toBe('ask');
          expect(claude(written[CLAUDE_SETTINGS] as string, form, 'PowerShell')).toBe('ask');
          expect(openCode(written[OPENCODE_SETTINGS] as string, form), `${seed} ${form}`).toBe(
            'ask',
          );
        }
        for (const form of forms(args, CODEX_FORMS, false))
          expect(codex([codexAllow, written[CODEX_RULES] as string], form)).toBe('ask');
      }
      expect(claude(written[CLAUDE_SETTINGS] as string, '', CLAUDE_REPORT_TOOL)).toBe('ask');
      const claudeAsk = JSON.parse(written[CLAUDE_SETTINGS] as string).permissions.ask;
      for (const rule of ownAsk) expect(claudeAsk).toContain(rule);
    }
  });

  it("keep OpenCode's deny a deny, and write the same file again unchanged", () => {
    const denied = write({ [OPENCODE_SETTINGS]: '{ "permission": { "bash": "deny" } }' });
    expect(JSON.parse(denied[OPENCODE_SETTINGS] as string).permission.bash).toBe('deny');
    const again = write({
      [CLAUDE_SETTINGS]: files[CLAUDE_SETTINGS] as string,
      [OPENCODE_SETTINGS]: files[OPENCODE_SETTINGS] as string,
    });
    expect(again[CLAUDE_SETTINGS]).toBe(files[CLAUDE_SETTINGS]);
    expect(again[OPENCODE_SETTINGS]).toBe(files[OPENCODE_SETTINGS]);
  });
});
