import type { Command } from 'commander';
import { AGENT_TURN } from './agent-turn.ts';
import { ASK_COMMANDS } from './agents/ask.ts';
import { communityT } from './community.ts';

/**
 * Under the studio's agent-turn marker (`agent-turn.ts`), `ape usage on`, `ape letter` and
 * `ape report send` refuse: in the studio the person answers them in the studio itself. Codex
 * has no hook (its studio turns ignore the prefix rules), so for it this is the guard; the
 * studio's word limits refuse the ordinary forms for the other agents. Neither stops an agent
 * set on getting around them (it can clear the variable in its own command, or write
 * community.json itself): the person's own yes in the studio is the supported path.
 */
export { AGENT_TURN };

/** The command's words after `ape` (`usage on`), from its action's place in the program. */
function words(action: Command, program: Command): string[] {
  const path: string[] = [];
  for (let at: Command | null = action; at && at !== program; at = at.parent)
    path.unshift(at.name());
  return path;
}

/** The consent command the words run, or null. */
export const consentCommand = (path: readonly string[]): string | null =>
  ASK_COMMANDS.some((command) => command.every((word, i) => path[i] === word))
    ? path.join(' ')
    : null;

/** Refuse the consent commands in a studio agent's turn, before their action runs. */
export function addConsentGuard(program: Command, env: NodeJS.ProcessEnv = process.env): void {
  program.hook('preAction', (_program, action) => {
    if (env[AGENT_TURN] !== '1') return;
    const command = consentCommand(words(action, program));
    if (command) action.error(communityT('community.agentTurn', { command }), { exitCode: 1 });
  });
}
