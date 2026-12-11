/**
 * What the agent has said about each tool call so far: its kind, every location and every input
 * from its `tool_call` and updates, and the files its diffs named. A permission request or a bare
 * completed update that names its call only by id is read with all of it. Plain Node only.
 */
import type { ToolCallContent, ToolCallLocation, ToolKind } from '@agentclientprotocol/sdk';

export interface KnownCall {
  kind: ToolKind | null;
  locations: ToolCallLocation[];
  /** Every input seen, oldest first: the hidden check reads them all. */
  inputs: unknown[];
  /** The inputs merged, the newest field winning: the studio's call reads this. */
  input: Record<string, unknown>;
  diffs: string[];
  content: ToolCallContent[];
  title: string | null;
}

/** The fields of a `tool_call`, a `tool_call_update` or a permission request's call. */
export interface CallFields {
  toolCallId: string;
  kind?: ToolKind | null;
  title?: string | null;
  locations?: ToolCallLocation[] | null;
  rawInput?: unknown;
  content?: ToolCallContent[] | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export type ToolMemory = ReturnType<typeof createToolMemory>;

export function createToolMemory() {
  const calls = new Map<string, KnownCall>();
  const blank = (): KnownCall => ({
    kind: null,
    locations: [],
    inputs: [],
    input: {},
    diffs: [],
    content: [],
    title: null,
  });
  const merge = (known: KnownCall, fields: CallFields): KnownCall => {
    const next: KnownCall = {
      ...known,
      locations: [...known.locations, ...(fields.locations ?? [])],
      inputs: [...known.inputs],
      input: { ...known.input },
      diffs: [...known.diffs],
      content: [...known.content, ...(fields.content ?? [])],
    };
    if (fields.kind) next.kind = fields.kind;
    if (fields.title) next.title = fields.title;
    if (fields.rawInput !== undefined && fields.rawInput !== null) {
      next.inputs.push(fields.rawInput);
      if (isRecord(fields.rawInput)) Object.assign(next.input, fields.rawInput);
    }
    for (const item of fields.content ?? [])
      if (item.type === 'diff' && typeof item.path === 'string') next.diffs.push(item.path);
    return next;
  };
  return {
    /** Keeps what one update says and gives the call as known so far. */
    note(fields: CallFields): KnownCall {
      const next = merge(calls.get(fields.toolCallId) ?? blank(), fields);
      calls.set(fields.toolCallId, next);
      return next;
    },
  };
}
