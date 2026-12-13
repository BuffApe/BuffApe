// The commands every agent asks the person about before running, whatever its other rules allow:
// sending a problem report, turning usage sharing on, and the letter. `ape usage off` never asks.
// Each agent's settings get them in its own syntax, written by `ape agents write`.

/** The commands, as the words after `ape`. */
export const ASK_COMMANDS = [['report', 'send'], ['usage', 'on'], ['letter']] as const;

/** The names `ape` runs under: its bin, and its package (`npx @buffcore/cli`, `pnpm dlx`). */
const PROGRAMS = ['ape', '@buffcore/cli'];
/** The last word as written: plain, or opening a quote (`ape usage "on"`). */
const QUOTES = ['', '"', "'"];

/**
 * The wildcards for one command, `*` for any text: any launcher before the program (`pnpm`,
 * `npx -y`, `pnpm exec`, `node bin/ape.mjs`), extra spaces, and flags between the words. A space
 * (or a quote) right before the last word keeps `ape usage off --json` from matching `on`. They may
 * ask a little more, never less.
 */
export function askWildcards(words: readonly string[]): string[] {
  const last = words.length - 1;
  return PROGRAMS.flatMap((program) =>
    (last > 0 ? QUOTES : ['']).map(
      (quote) =>
        `*${program}*${words.map((w, i) => (i === last && i > 0 ? ` ${quote}${w}` : w)).join('*')}*`,
    ),
  );
}

export const ASK_WILDCARDS = ASK_COMMANDS.flatMap(askWildcards);

/** `ape mcp`'s tool that sends a report, as Claude Code names it (the `ape` server in .mcp.json). */
export const CLAUDE_REPORT_TOOL = 'mcp__ape__report_send';

/**
 * Claude Code's `permissions.ask`, for its Bash and PowerShell tools and the MCP send: Claude Code
 * applies deny, then ask, then allow, so an allow rule of the person's (`Bash(*)`,
 * `Bash(pnpm ape *)`, `mcp__ape`) never skips these.
 */
export const claudeAsk = (): string[] => [
  ...ASK_WILDCARDS.flatMap((w) => [`Bash(${w})`, `PowerShell(${w})`]),
  CLAUDE_REPORT_TOOL,
];

type Action = 'allow' | 'ask' | 'deny';

/**
 * OpenCode's `permission.bash`: the last pattern that matches decides, so these come last, after
 * the person's own entries (kept, in their order). A `deny` stays a deny; a plain string becomes
 * its `*` entry.
 */
export function openCodeBash(current: unknown): Record<string, Action> | Action {
  if (current === 'deny') return 'deny';
  const entries: Record<string, Action> =
    typeof current === 'string'
      ? { '*': current as Action }
      : current && typeof current === 'object' && !Array.isArray(current)
        ? { ...(current as Record<string, Action>) }
        : {};
  for (const wildcard of ASK_WILDCARDS) {
    const before = entries[wildcard];
    delete entries[wildcard];
    entries[wildcard] = before === 'deny' ? 'deny' : 'ask';
  }
  return entries;
}

/**
 * The command starts Codex's prefix rules name: they match the command's words, not a wildcard,
 * so each launcher is listed. Not covered: `node <path>/ape.mjs`, `sh -c "…"`, an environment
 * prefix (`A=1 ape …`), a flag between `ape` and the command, a pinned `@buffcore/cli@<version>`.
 */
export const CODEX_STARTS = [
  ['ape'],
  ['pnpm', 'ape'],
  ['pnpm', '-s', 'ape'],
  ['pnpm', 'exec', 'ape'],
  ['npx', 'ape'],
  ['npx', '-y', 'ape'],
  ['npm', 'exec', 'ape'],
  ['npx', '@buffcore/cli'],
  ['npx', '-y', '@buffcore/cli'],
  ['pnpm', 'dlx', '@buffcore/cli'],
  ['npm', 'exec', '@buffcore/cli'],
] as const;

/**
 * Codex's closest setting: execpolicy prefix rules with `decision = "prompt"` in the project's
 * `.codex/rules/`. Codex takes the strictest decision of the rules that match, so an allow rule
 * never outranks them. Extra spaces count for nothing; what they miss is listed above.
 */
export function codexRules(header: string): string {
  const quoted = (words: readonly string[]) => words.map((w) => JSON.stringify(w)).join(', ');
  const rules = ASK_COMMANDS.flatMap((command) =>
    CODEX_STARTS.map(
      (start) => `prefix_rule(pattern = [${quoted([...start, ...command])}], decision = "prompt")`,
    ),
  );
  return `${header}\n${rules.join('\n')}\n`;
}
