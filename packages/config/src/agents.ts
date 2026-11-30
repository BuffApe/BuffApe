/**
 * `agents` in `buffcore.config.ts`: the limits for coding agents, as one list.
 * `ape agents write` turns it into the agent's container, each agent's own settings (Claude Code,
 * Codex, OpenCode) and the code owners; `ape agents check` fails when those files drift from it.
 *
 * Paths are gitignore patterns from the repository's root: `.env` matches at any depth, a pattern
 * with a `/` (`/package.json`, `apps/api/.env`) only there, `dir/` everything under it, `*` within
 * a name and `**` across folders.
 */
export interface AgentLimits {
  /**
   * What an agent may not read: secrets and the deploy approval key. `!pattern` keeps one
   * readable again (`!.env.example` after `.env.*`).
   */
  hidden: readonly string[];
  /**
   * What a person approves at merge: the checks that hold AGENTS.md's rules. The list itself
   * (`buffcore.config.ts`) and the files ape writes from it always are.
   */
  protected: readonly string[];
  /** Who approves: GitHub handles (`@name`, `@org/team`) or emails, for the code owners file. */
  owners: readonly string[];
}

const isPatterns = (value: unknown) =>
  Array.isArray(value) && value.every((v) => typeof v === 'string' && v.trim() === v && v !== '');

/** What is wrong with the list, one line each. */
export function agentProblems(agents: AgentLimits): string[] {
  const problems: string[] = [];
  for (const key of ['hidden', 'protected', 'owners'] as const) {
    if (!isPatterns(agents[key])) problems.push(`agents.${key} is a list of non-empty names`);
  }
  if (isPatterns(agents.protected) && agents.protected.some((p) => p.startsWith('!')))
    problems.push('agents.protected takes no exceptions (!): the code owners file has none');
  return problems;
}
