// The coding agents the studio knows: data, not code. Each fact comes from the agent's
// own docs or its entry in the ACP registry (https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json).
// Another ACP agent is one more row; it shows as not tested by us until a live run is recorded.

import { AGENT_TABLE } from './agent-rows.ts';

/** How the studio runs an agent: its own JSON stream, or the Agent Client Protocol. */
export type AgentPath = 'direct' | 'acp';

/**
 * How reliably the agent asks before it acts, from its docs and issue trackers. ACP approvals are
 * the agent's own choice, so the studio checks every turn's changes anyway; an agent that asks
 * `unreliably` stays off until a person turns it on, warned that it may act without asking.
 */
export type AgentAsks = 'reliably' | 'gaps' | 'unreliably';

export interface AgentTableRow {
  id: string;
  /** The product's own name, never translated. */
  name: string;
  /** Who makes it. */
  by: string;
  path: AgentPath;
  asks: AgentAsks;
  /** The names of its own key variables, passed through when the person set them; never values. */
  keys?: readonly string[];
  /** The command on PATH. */
  bin: string;
  /** The arguments that start its ACP server on stdio (ACP agents only). */
  acp?: readonly string[];
  /** Fixed environment its ACP server needs, such as auto-updates off. Never a secret. */
  env?: Readonly<Record<string, string>>;
  /** The oldest version known to work, or null when its docs name none. */
  minimum: string | null;
  /** The official install command, shown and never run; null when its docs page is the way. */
  install: string | null;
  /** Its npm package, when it has one: deploy refuses an image that holds it. */
  package?: string;
  /** On Windows, when it differs. */
  installWindows?: string;
  /** What to run in a terminal to sign in, and what to type next; null: as its docs say. */
  signIn: { run: string; type?: string } | null;
  /** Its ACP adapter is a community project, not its maker's own. */
  adapter?: 'community';
  /** Its docs page for install and sign-in. */
  docs: string;
  /** The systems it runs on, when not all three. */
  os?: readonly ('win32' | 'darwin' | 'linux')[];
  /** The date of the recorded live run that passed (Tested by us), or null: not tested by us. */
  tested: string | null;
}

export { AGENT_TABLE };

export type AgentId = (typeof AGENT_TABLE)[number]['id'];

/** One agent's row; every id in `AGENT_IDS` has one. */
export function agentRow(id: AgentId): AgentTableRow {
  return AGENT_TABLE.find((row) => row.id === id) as AgentTableRow;
}
