/**
 * The chat adapter every ACP agent shares: the bridge's lines (`parse-acp.ts`) as chat events,
 * its notices and its `config` and `usage` lines as system lines. No CLI arguments: the bridge
 * gets everything through its spec. A `config` line that says the mode may not ask (`modeAsks`
 * false, a mode the studio doesn't know or none yet) sets `mayAct` for the rest of the turn, so its
 * decisions are capped at Guide from then on; a line may come again mid-turn. Any other line kind
 * is ignored.
 */
import type { AgentId } from '@buffcore/contracts/workbench';
import type { AcpConfig, AcpUsage } from './acp/lines.ts';
import { acpNotice, acpWords, parseAcpLine } from './parse-acp.ts';
import type { ChatAdapter } from './prompt.ts';

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

function read(line: string): Record<string, unknown> | null {
  try {
    return record(JSON.parse(line));
  } catch {
    return null;
  }
}

const number = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** The `config` line's value, or null for any other line. */
export function configOf(line: string): AcpConfig | null {
  const config = record(read(line)?.config);
  if (!config || typeof config.modeAsks !== 'boolean') return null;
  const text = (value: unknown) => (typeof value === 'string' ? value : null);
  return {
    mode: text(config.mode),
    modeAsks: config.modeAsks,
    ...(typeof config.unknownMode === 'string'
      ? { unknownMode: config.unknownMode.slice(0, 64) }
      : {}),
    model: text(config.model),
    effort: text(config.effort),
    warnings: Array.isArray(config.warnings)
      ? config.warnings.filter((w): w is AcpConfig['warnings'][number] =>
          ['mode', 'model', 'effort'].includes(w as string),
        )
      : [],
  };
}

/** The `usage` line's numbers, or null. */
export function usageOf(line: string): AcpUsage | null {
  const usage = record(read(line)?.usage);
  if (!usage || !number(usage.used) || !number(usage.size)) return null;
  return {
    used: usage.used,
    size: usage.size,
    ...(number(usage.cost) ? { cost: usage.cost } : {}),
  };
}

function configText(config: AcpConfig): string {
  const or = (value: string | null) => value ?? acpWords('acp.line.default');
  const lines = [
    acpWords('acp.line.config', {
      mode: or(config.unknownMode ?? config.mode),
      model: or(config.model),
      effort: or(config.effort),
    }),
  ];
  if (config.warnings.length)
    lines.push(acpWords('acp.line.notApplied', { settings: config.warnings.join(', ') }));
  const mode = config.unknownMode ?? config.mode;
  if (!config.modeAsks)
    lines.push(
      mode === null ? acpWords('acp.line.noMode') : acpWords('acp.line.unknownMode', { mode }),
    );
  return lines.join(' ');
}

function usageText(usage: AcpUsage): string {
  const values = { used: usage.used, size: usage.size };
  return usage.cost === undefined
    ? acpWords('acp.line.usage', values)
    : acpWords('acp.line.usageCost', { ...values, cost: usage.cost });
}

export interface AcpTurnState {
  /** Usage the agent reported this turn; absent: not reported. */
  usage?: AcpUsage;
  /** Set once any `config` line said the mode may not ask. */
  mayAct?: boolean;
  /** Set by the first `config` line; before it the mode is not known to ask. */
  configured?: boolean;
}

/** One turn's adapter; `state` collects what the turn's decisions and records need. */
export function acpAdapter(id: AgentId, state: AcpTurnState = {}): ChatAdapter {
  return {
    id,
    buildArgs: () => [],
    parse: parseAcpLine,
    notice: (line) => {
      const config = configOf(line);
      if (config) {
        state.configured = true;
        if (!config.modeAsks) state.mayAct = true;
        return configText(config);
      }
      const usage = usageOf(line);
      if (usage) {
        state.usage = usage;
        return usageText(usage);
      }
      return acpNotice(line);
    },
  };
}
