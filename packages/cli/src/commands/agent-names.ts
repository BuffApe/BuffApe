import { AGENT_TABLE } from '@buffcore/contracts/workbench';

/**
 * The name for a sentence a person reads ("Claude Code", not its id), from the agent table; an id
 * the studio does not know reads as recorded. Never translated.
 */
export const agentName = (id: string): string =>
  AGENT_TABLE.find((row) => row.id === id)?.name ?? id;
