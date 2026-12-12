import type { ChatEvent } from '@buffcore/contracts/workbench';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * An agent's to-do list as the chat's steps: Claude's and OpenCode's todos and an ACP plan's
 * entries (`status`), Codex's todo list (`completed`). A cancelled item is no step; nothing for an
 * empty or unreadable list, so the bar never shows a progress nobody measured.
 */
export function todoSteps(items: unknown): ChatEvent[] {
  if (!Array.isArray(items)) return [];
  const kept = items.filter(isRecord).filter((item) => item.status !== 'cancelled');
  const done = kept.filter((item) => item.status === 'completed' || item.completed === true);
  return kept.length ? [{ kind: 'steps', done: done.length, total: kept.length }] : [];
}

/** The tools that write an agent's to-do list, by name (Claude, OpenCode, Codex's MCP name). */
export const TODO_TOOLS = new Set(['todowrite', 'todo_write', 'update_plan']);
