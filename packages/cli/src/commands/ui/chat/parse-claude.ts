import type { ChatEvent, ChatRefusalReason, ToolVerb } from '@buffcore/contracts/workbench';
import { choiceReply } from './choice-reply.ts';
import { permissionMode } from './claude-permissions.ts';
import { isClaudeTaskOutput } from './claude-task-output.ts';
import { neverRefused } from './limit-text.ts';
import { refusalLimit } from './limits.ts';
import { buildArgs, type ChatAdapter, failure, jsonLine, object, t } from './prompt.ts';
import { TODO_TOOLS, todoSteps } from './turn-steps.ts';

const verbs: Partial<Record<string, Exclude<ToolVerb, 'other'>>> = {
  read: 'read',
  read_file: 'read',
  read_many_files: 'read',
  edit: 'edit',
  multiedit: 'edit',
  patch: 'edit',
  apply_patch: 'edit',
  write: 'write',
  write_file: 'write',
  grep: 'search',
  glob: 'search',
  search: 'search',
  bash: 'ran',
  powershell: 'ran',
  pwsh: 'ran',
  shell: 'ran',
  shell_command: 'ran',
  exec_command: 'ran',
  run_shell_command: 'ran',
  command_execution: 'ran',
  webfetch: 'fetch',
  web_fetch: 'fetch',
  fetch: 'fetch',
  websearch: 'fetch',
  web_search: 'fetch',
  google_web_search: 'fetch',
};

/** The verbs shared by CLI tools; an unfamiliar tool keeps its own name. */
export function toolEvent(
  name: string,
  input: Record<string, unknown>,
  id?: unknown,
): Extract<ChatEvent, { kind: 'tool' }> {
  const verb = verbs[name.toLowerCase().replace(/^functions\./, '')] ?? 'other';
  const target =
    verb === 'ran'
      ? (input.command ?? input.cmd)
      : verb === 'search'
        ? (input.pattern ?? input.query ?? input.path)
        : verb === 'fetch'
          ? (input.url ?? input.query)
          : (input.file_path ?? input.filePath ?? input.path);
  const paths = Array.isArray(input.paths)
    ? input.paths.filter((p): p is string => typeof p === 'string')
    : undefined;
  return {
    kind: 'tool',
    name,
    verb,
    targets: verb === 'other' ? [name] : (paths ?? (typeof target === 'string' ? [target] : [])),
    ...(typeof target === 'string' ? { target } : {}),
    ...(typeof id === 'string' ? { id } : {}),
  };
}

export function permissionRefused(value: unknown): boolean {
  return /requested permissions\b[\s\S]*\b(?:haven['’]t|have not) (?:been )?granted\b|permission to use\b[^\r\n]*\bhas been denied\b|(?:permission|approval) request\b[^\r\n]*\b(?:denied|rejected)\b|user rejected (?:this |the )?permission request\b|user rejected permission to use this specific tool call\b|(?:exec command|command execution|tool call)\b[^\r\n]*\brejected by (?:the )?user\b|sandbox (?:policy )?(?:denied|refused|rejected)\b/i.test(
    String(value),
  );
}

function contentEvents(value: unknown): ChatEvent[] {
  const block = object(value);
  if (block.type === 'text' && typeof block.text === 'string')
    return [{ kind: 'text', text: block.text }];
  if (block.type !== 'tool_use' || typeof block.name !== 'string') return [];
  const input = object(block.input);
  const target = typeof input.file_path === 'string' ? input.file_path : input.path;
  const tool = toolEvent(block.name, input, block.id);
  if (TODO_TOOLS.has(block.name.toLowerCase())) return [tool, ...todoSteps(input.todos)];
  return typeof target === 'string' && ['Write', 'Edit', 'MultiEdit'].includes(block.name)
    ? [tool, { kind: 'file', path: target }]
    : [tool];
}

function refusalEvents(value: unknown): ChatEvent[] {
  const block = object(value);
  if (
    block.type !== 'tool_result' ||
    block.is_error !== true ||
    typeof block.tool_use_id !== 'string'
  )
    return [];
  const text = JSON.stringify(block.content);
  // The studio's limits hook refused it: its own sentence is the result.
  const limit = refusalLimit(text);
  if (limit) return [{ kind: 'refused', id: block.tool_use_id, limit }];
  return permissionRefused(text) || neverRefused(text)
    ? [{ kind: 'refused', id: block.tool_use_id }]
    : [];
}

/** Claude's result lists the tool and input, with no structured permission decision. */
function refusalReason(tool: Extract<ChatEvent, { kind: 'tool' }>): ChatRefusalReason {
  if (tool.name === 'Monitor') return 'monitor';
  if (tool.name === 'TaskOutput' || (tool.verb === 'read' && isClaudeTaskOutput(tool.target)))
    return 'taskOutput';
  if (tool.verb !== 'ran') return 'permission';
  return /^\s*pnpm\s+(?:test|typecheck|lint|verify)(?=\s|>|$)/.test(tool.target ?? '') &&
    tool.target?.includes('>')
    ? 'redirect'
    : 'command';
}

function resultEvents(event: Record<string, unknown>): ChatEvent[] {
  const done: ChatEvent = {
    kind: 'done',
    ...(typeof event.session_id === 'string' ? { session: event.session_id } : {}),
  };
  const refused: ChatEvent[] = Array.isArray(event.permission_denials)
    ? event.permission_denials.flatMap((denial) => {
        const { tool_use_id: id, tool_name: name, tool_input: input } = object(denial);
        if (typeof id !== 'string') return [];
        return [
          {
            kind: 'refused' as const,
            id,
            ...(typeof name === 'string'
              ? { reason: refusalReason(toolEvent(name, object(input))) }
              : {}),
          },
        ];
      })
    : [];
  if (event.is_error === false) return [...refused, done];
  if (event.is_error !== true) return [];
  const errors = Array.isArray(event.errors)
    ? event.errors.filter((e) => typeof e === 'string').join('\n')
    : '';
  return [...refused, failure(errors || String(event.result ?? event.subtype)), done];
}

function claudeEvents(event: Record<string, unknown>): ChatEvent[] {
  if (event.type === 'assistant' || event.type === 'user') {
    const content = object(event.message).content;
    return Array.isArray(content)
      ? content.flatMap(event.type === 'assistant' ? contentEvents : refusalEvents)
      : [];
  }
  if (event.type === 'result') return resultEvents(event);
  if (event.type === 'error') {
    const error = object(event.error);
    return [failure(String(error.message ?? event.message ?? event.error))];
  }
  return [];
}

/** Documented stream-json messages, without partial-message duplication. */
export function claudeAdapter(): ChatAdapter {
  const calls = new Map<string, ChatRefusalReason>();
  let asked: string | undefined;
  return {
    id: 'claude',
    reply: choiceReply('claude'),
    buildArgs: (options) => {
      asked = permissionMode(options.work ?? 'loop', options.guard);
      return buildArgs('claude', options);
    },
    // Claude Code runs `auto` only on models that support it and otherwise starts in `default`
    // without a word; its init event names the mode it really runs, so the chat says so once.
    notice(line) {
      const event = jsonLine(line);
      if (asked !== 'auto' || event.type !== 'system' || event.subtype !== 'init') return;
      if (typeof event.permissionMode !== 'string' || event.permissionMode === 'auto') return;
      asked = undefined;
      return t('chat.autoUnavailable');
    },
    parse(line) {
      return claudeEvents(jsonLine(line)).map((event) => {
        if (event.kind === 'tool' && event.id) calls.set(event.id, refusalReason(event));
        if (event.kind !== 'refused' || event.reason) return event;
        const reason = calls.get(event.id);
        return reason ? { ...event, reason } : event;
      });
    },
  };
}
