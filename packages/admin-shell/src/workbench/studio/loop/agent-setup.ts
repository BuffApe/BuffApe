// What the Agents page says about one agent, read from its row in the agent table:
// its honest label, and the steps a person takes outside the studio to install it and sign in.
import type { AgentTableRow } from '@buffcore/contracts/workbench';

/** Tested by us (a recorded live run), works over ACP but not tested, or a direct agent not tested. */
export type AgentLabel = 'tested' | 'acp' | 'untested';
export type AgentOs = 'win32' | 'darwin' | 'linux';

/** The steps, shown and never run: the studio installs nothing and signs in to nothing. */
export interface AgentSetup {
  /** The official install command for this system, or null: its docs page is the way. */
  install: string | null;
  /** What to run in a terminal to sign in, and what to type next; null: as its docs say. */
  signIn: { run: string; type?: string } | null;
  docs: string;
  /** The oldest version known to work, for "How to update". */
  minimum: string | null;
  /** This system, when the agent does not run on it. */
  unavailable?: AgentOs;
}

export const agentLabel = (row: AgentTableRow): AgentLabel =>
  row.tested ? 'tested' : row.path === 'acp' ? 'acp' : 'untested';

/** The direct agents run fenced from the project's `.env`; an ACP agent can read it. */
export const agentFenced = (row: AgentTableRow) => row.path === 'direct';

export function agentSetup(row: AgentTableRow, os?: AgentOs): AgentSetup {
  return {
    install: (os === 'win32' && row.installWindows) || row.install,
    signIn: row.signIn,
    docs: row.docs,
    minimum: row.minimum,
    ...(os && row.os && !row.os.includes(os) ? { unavailable: os } : {}),
  };
}
