/**
 * An agent's `session/update` notifications as bridge lines. The reply's text chunks are joined
 * and written as one `text` line before any other line and at the end; usage becomes a `usage`
 * line of numbers and a plan a `steps` line of counts; thoughts, the plan's words, modes, commands
 * and session information are left out. Each
 * call's kind, locations and diffs are kept, so a bare completed update still names its files.
 * Plain Node only.
 */
import { isAbsolute, relative, sep } from 'node:path';
import type { SessionUpdate, ToolCallStatus, ToolKind } from '@agentclientprotocol/sdk';
import type { AcpUsage, AcpVerb, BridgeLine } from './lines.ts';
import { createToolMemory, type KnownCall, type ToolMemory } from './tools.ts';

const VERBS: Partial<Record<ToolKind, AcpVerb>> = {
  read: 'read',
  edit: 'edit',
  delete: 'write',
  move: 'write',
  search: 'search',
  execute: 'ran',
  fetch: 'fetch',
};

/** The studio's verb for an ACP tool kind. */
export const verbOf = (kind: ToolKind | null | undefined): AcpVerb =>
  (kind && VERBS[kind]) || 'other';

export interface Updates {
  /** One notification's update. */
  update(update: SessionUpdate): void;
  /** Any other line: the text so far goes first. */
  line(line: BridgeLine): void;
  /** The text so far, as one line. */
  flush(): void;
}

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** A `usage_update`'s numbers, or null when it has none to show. */
export function usageOf(update: {
  used?: unknown;
  size?: unknown;
  cost?: unknown;
}): AcpUsage | null {
  if (!isNumber(update.used) || !isNumber(update.size)) return null;
  const cost = (update.cost as { amount?: unknown } | null | undefined)?.amount;
  return { used: update.used, size: update.size, ...(isNumber(cost) ? { cost } : {}) };
}

export function createUpdates(
  cwd: string,
  write: (line: BridgeLine) => void,
  memory: ToolMemory = createToolMemory(),
): Updates {
  let text = '';
  const filed = new Set<string>();

  const flush = () => {
    if (!text) return;
    const joined = text;
    text = '';
    write({ text: joined });
  };
  const line = (next: BridgeLine) => {
    flush();
    write(next);
  };
  /** A path relative to the turn's folder when inside it, with `/`; as given otherwise. */
  const shown = (path: string) => {
    const rel = relative(cwd, path);
    return rel && !/^\.\.(?:[\\/]|$)/.test(rel) && !isAbsolute(rel)
      ? rel.split(sep).join('/')
      : path;
  };

  function finish(id: string, status: ToolCallStatus | null | undefined, call: KnownCall) {
    if (status === 'failed') return line({ refused: id });
    if (status !== 'completed') return;
    const paths = call.diffs.length
      ? call.diffs
      : call.kind === 'edit'
        ? call.locations.map((location) => location?.path)
        : [];
    for (const path of paths) {
      if (
        typeof path !== 'string' ||
        !path ||
        filed.has(`${id}
${path}`)
      )
        continue;
      filed.add(`${id}
${path}`);
      line({ file: shown(path) });
    }
  }

  function update(next: SessionUpdate) {
    if (next.sessionUpdate === 'agent_message_chunk') {
      if (next.content.type === 'text') text += next.content.text;
      return;
    }
    if (next.sessionUpdate === 'usage_update') {
      const usage = usageOf(next);
      if (usage) line({ usage });
      return;
    }
    if (next.sessionUpdate === 'plan') {
      const done = next.entries.filter((entry) => entry.status === 'completed').length;
      if (next.entries.length) line({ steps: { done, total: next.entries.length } });
      return;
    }
    if (next.sessionUpdate === 'tool_call') {
      const call = memory.note(next);
      line({
        tool: {
          id: next.toolCallId,
          name: next.title,
          verb: verbOf(next.kind),
          targets: (next.locations ?? []).map((location) => shown(location.path)),
        },
      });
      return finish(next.toolCallId, next.status, call);
    }
    if (next.sessionUpdate === 'tool_call_update')
      return finish(next.toolCallId, next.status, memory.note(next));
  }

  return { update, line, flush };
}
