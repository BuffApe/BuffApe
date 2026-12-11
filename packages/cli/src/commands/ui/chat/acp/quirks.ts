/**
 * What the bridge knows about one agent beyond the protocol: only facts sourced from the vendor's
 * own docs or repository, each with its URL. An agent with no sourced fact is left out, and the
 * bridge's general rules apply to it. Plain Node only.
 */

export interface AcpQuirk {
  /** The mode id that asks before acting. */
  askMode?: string;
  /** The verified plan mode id. */
  planMode?: string;
  /** The agent sends its questions to the person as permission requests. */
  questionsAsPermissions?: boolean;
  /** The sign-in method it keeps between runs, for `authenticate`. */
  authMethod?: string;
  /** Stderr lines that are noise, left out of the record. */
  noise?: RegExp[];
}

const QUIRKS: Record<string, AcpQuirk> = {
  // https://docs.grok.com/build/cli/headless-scripting#acp: the ACP example signs in with
  // `cached_token` (a saved `grok login`) when the agent advertises it.
  grok: { authMethod: 'cached_token' },
};

/** The agent's sourced facts; none for an agent the table doesn't know. */
export const quirkOf = (agent: string): AcpQuirk =>
  Object.hasOwn(QUIRKS, agent) ? (QUIRKS[agent] as AcpQuirk) : {};
