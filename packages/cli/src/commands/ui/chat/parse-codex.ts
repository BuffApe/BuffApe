import type { ChatEvent } from '@buffcore/contracts/workbench';
import { choiceReply } from './choice-reply.ts';
import { permissionRefused, toolEvent } from './parse-claude.ts';
import { buildArgs, type ChatAdapter, failure, jsonLine, object } from './prompt.ts';
import { todoSteps } from './turn-steps.ts';

/** Refusal facts belong to the CLI envelope, never to a command's output. */
function refused(item: Record<string, unknown>): boolean {
  if (item.status === 'declined' || item.status === 'refused') return true;
  if (item.status !== 'failed') return false;
  const error = object(item.error);
  return (
    ['approval_denied', 'approval_rejected', 'sandbox_denied'].includes(String(error.code)) ||
    permissionRefused(typeof item.error === 'string' ? item.error : error.message)
  );
}

function itemEvents(item: Record<string, unknown>, type: unknown): ChatEvent[] {
  if (
    type === 'item.completed' &&
    typeof item.id === 'string' &&
    ['command_execution', 'mcp_tool_call', 'file_change'].includes(String(item.type)) &&
    refused(item)
  )
    return [
      {
        ...toolEvent(String(item.tool ?? item.type), { command: item.command }, item.id),
        refused: true,
      },
    ];
  if (type === 'item.completed' && item.type === 'agent_message' && typeof item.text === 'string')
    return [{ kind: 'text', text: item.text }];
  if (
    ['item.started', 'item.completed'].includes(String(type)) &&
    item.type === 'file_change' &&
    Array.isArray(item.changes)
  ) {
    const paths = item.changes
      .map((change) => object(change).path)
      .filter((path): path is string => typeof path === 'string');
    const name = item.changes.every((change) => object(change).kind === 'add') ? 'write' : 'edit';
    return [
      toolEvent(name, { paths }, item.id),
      ...(type === 'item.completed' ? paths.map((path) => ({ kind: 'file' as const, path })) : []),
    ];
  }
  // Codex rewrites its to-do list as one item, started, updated as it goes and completed.
  if (item.type === 'todo_list' && String(type).startsWith('item.')) return todoSteps(item.items);
  if (type === 'item.started' && item.type === 'web_search')
    return [toolEvent('web_search', { query: item.query }, item.id)];
  if (type === 'item.started' && item.type === 'command_execution')
    return [toolEvent('command_execution', { command: item.command }, item.id)];
  if (type === 'item.started' && item.type === 'mcp_tool_call')
    return [toolEvent(String(item.tool ?? 'mcp_tool_call'), object(item.arguments), item.id)];
  if (type === 'item.completed' && item.type === 'error') return [failure(String(item.message))];
  return [];
}

/** A fresh adapter per turn keeps simultaneous threads' session ids separate. */
export function codexAdapter(): ChatAdapter {
  let session: string | undefined;
  return {
    id: 'codex',
    reply: choiceReply('codex'),
    buildArgs: (options) => buildArgs('codex', options),
    parse(line) {
      const event = jsonLine(line);
      if (event.type === 'thread.started' && typeof event.thread_id === 'string')
        session = event.thread_id;
      if (event.type === 'turn.completed')
        return [{ kind: 'done', ...(session ? { session } : {}) }];
      if (event.type === 'error' || event.type === 'turn.failed')
        return [failure(String(object(event.error).message ?? event.message ?? event.error))];
      return itemEvents(object(event.item), event.type);
    },
  };
}
