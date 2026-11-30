import type { AgentId } from '@buffcore/contracts/workbench';
import { jsonLine, object } from './prompt.ts';

function sameIds(ids: unknown[], expected?: string): ids is string[] {
  return ids.every(
    (id) =>
      typeof id === 'string' &&
      id.length > 0 &&
      id.length <= 128 &&
      id === ids[0] &&
      (expected === undefined || id === expected),
  );
}

function ownTextBlock(value: unknown, current: string | undefined): boolean {
  const block = object(value);
  return (
    block.type === 'text' &&
    typeof block.text === 'string' &&
    block.parent_tool_use_id == null &&
    (block.role === undefined || block.role === 'assistant') &&
    [block.turn_id, block.turnID].every((id) => id === undefined || id === current)
  );
}

function envelope(event: Record<string, unknown>) {
  const values = [event, object(event.message), object(event.item), object(event.part)];
  if (
    values.some(
      (value) =>
        value.parent_tool_use_id != null || value.isReplay === true || value.is_replay === true,
    )
  )
    return;
  const ids = values
    .flatMap((value) => [value.turn_id, value.turnID])
    .filter((id) => id !== undefined);
  const sessions = values
    .flatMap((value) => [value.session_id, value.thread_id, value.sessionID])
    .filter((id) => id !== undefined);
  if (!sameIds(ids) || !sameIds(sessions)) return;
  return { id: ids[0], sessions };
}

function assistantText(
  agent: AgentId,
  event: Record<string, unknown>,
  current: string | undefined,
): string | undefined {
  const message = object(event.message);
  const item = object(event.item);
  const part = object(event.part);
  if (
    [event, message, item, part].some(
      (value) => value.role !== undefined && value.role !== 'assistant',
    )
  )
    return;
  if (
    agent === 'claude' &&
    event.type === 'assistant' &&
    message.role === 'assistant' &&
    Array.isArray(message.content)
  )
    return (
      message.content
        .filter((value) => ownTextBlock(value, current))
        .map((block) => object(block).text)
        .join('') || undefined
    );
  if (
    agent === 'codex' &&
    event.type === 'item.completed' &&
    item.type === 'agent_message' &&
    typeof item.text === 'string'
  )
    return item.text || undefined;
  if (
    agent === 'opencode' &&
    event.type === 'text' &&
    part.type === 'text' &&
    part.role === 'assistant' &&
    typeof part.text === 'string'
  )
    return part.text || undefined;
}

/** Envelope provenance plus the reporter's launch id. Session ids alone cannot identify a turn. */
export function choiceReply(agent: AgentId) {
  let current: string | undefined;
  let session: string | undefined;
  let closed = false;
  const completedItems = new Set<string>();
  return (line: string): string | undefined => {
    const event = jsonLine(line);
    const item = object(event.item);
    const part = object(event.part);
    const facts = envelope(event);
    if (!facts) return;
    const { id, sessions } = facts;
    if (!sameIds(sessions, session)) return;
    if (agent === 'codex' && event.type === 'thread.started') {
      session ??= sessions[0];
      return;
    }
    const end =
      ['result', 'turn.completed', 'turn.failed'].includes(String(event.type)) ||
      (event.type === 'step_finish' && part.reason === 'stop');
    if (end && (id === undefined || id === current)) {
      closed = true;
      return;
    }
    const start =
      agent === 'claude'
        ? event.type === 'system' && event.subtype === 'init'
        : agent === 'codex'
          ? event.type === 'turn.started'
          : event.type === 'step_start';
    if (start) {
      if (current && id && current !== id) closed = true;
      current ??= id;
      session ??= sessions[0];
      return;
    }
    if (closed || (id !== undefined && (!current || id !== current))) return;
    const text = assistantText(agent, event, current);
    if (text === undefined) return;
    // A completed item is one reply, even if retransmitted or amended later.
    if (agent === 'codex' && typeof item.id === 'string') {
      if (completedItems.has(item.id)) return;
      completedItems.add(item.id);
    }
    return text;
  };
}
