/**
 * The ACP bridge's output: one JSON object per line on its stdout, read by `parse-acp.ts`. Only
 * codes travel in `fail` and `notice`, never an agent's own words. Plain Node only.
 */

/** Why a turn failed, or what the person should know about it. */
export type AcpCode =
  | 'signedOut'
  | 'old'
  | 'noResume'
  | 'crashed'
  | 'refusal'
  | 'cancelled'
  | 'noImages'
  | 'protocol'
  | 'mode'
  | 'timeout';

export const ACP_CODES: readonly AcpCode[] = [
  'signedOut',
  'old',
  'noResume',
  'crashed',
  'refusal',
  'cancelled',
  'noImages',
  'protocol',
  'mode',
  'timeout',
];

export type AcpVerb = 'read' | 'edit' | 'write' | 'search' | 'ran' | 'fetch' | 'other';

export interface AcpTool {
  id: string;
  name: string;
  verb: AcpVerb;
  targets: string[];
}

/** The configuration in effect, the turn's first line; a warning names a setting not applied. */
export interface AcpConfig {
  mode: string | null;
  /**
   * Whether the mode is known to ask before acting: false when an unknown mode was kept, or the
   * agent offers no modes. The studio reads false as "may act without asking".
   */
  modeAsks: boolean;
  /** The unknown mode kept, shown plainly (at most 64 characters), with the `mode` warning. */
  unknownMode?: string;
  model: string | null;
  effort: string | null;
  warnings: ('mode' | 'model' | 'effort')[];
}

/** Usage the agent reported, numbers only. */
export interface AcpUsage {
  used: number;
  size: number;
  cost?: number;
}

export type BridgeLine =
  | { config: AcpConfig }
  | { usage: AcpUsage }
  | { text: string }
  | { tool: AcpTool }
  /** The agent's plan: its entries completed, of all its entries. */
  | { steps: { done: number; total: number } }
  | { file: string }
  | { refused: string }
  | { notice: AcpCode }
  | { done: { session: string } }
  | { fail: AcpCode };

/** One line as written (without its newline). */
export const lineText = (line: BridgeLine): string => JSON.stringify(line);

export const isAcpCode = (value: unknown): value is AcpCode =>
  typeof value === 'string' && (ACP_CODES as readonly string[]).includes(value);
