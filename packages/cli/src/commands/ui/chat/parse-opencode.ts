import type { ChatEvent } from '@buffcore/contracts/workbench';
import { choiceReply } from './choice-reply.ts';
import { permissionRefused, toolEvent } from './parse-claude.ts';
import { buildArgs, type ChatAdapter, failure, jsonLine, object } from './prompt.ts';
import { TODO_TOOLS, todoSteps } from './turn-steps.ts';

/** OpenCode's own denial sentences (1.19.6); its tool state has no structured refusal marker. */
const openCodeDenials = [
  'The user has specified a rule which prevents you from using this specific tool call.',
  'The user rejected permission to use this specific tool call.',
];

/** Anchored at the start, so a tool error that merely quotes the sentence is not a refusal. */
function openCodeRefused(error: unknown): boolean {
  const text = typeof error === 'string' ? error.trim() : '';
  return openCodeDenials.some((sentence) => text.startsWith(sentence));
}

function toolEvents(part: Record<string, unknown>): ChatEvent[] {
  const state = object(part.state);
  const input = object(state.input);
  const target = input.filePath ?? input.file_path ?? input.path;
  const tool = toolEvent(String(part.tool), input, part.callID ?? part.id);
  if (state.status === 'error' && (openCodeRefused(state.error) || permissionRefused(state.error)))
    tool.refused = true;
  if (TODO_TOOLS.has(String(part.tool).toLowerCase())) return [tool, ...todoSteps(input.todos)];
  return typeof target === 'string' && ['write', 'edit', 'patch'].includes(String(part.tool))
    ? [tool, { kind: 'file', path: target }]
    : [tool];
}

export function opencodeAdapter(): ChatAdapter {
  let session: string | undefined;
  return {
    id: 'opencode',
    reply: choiceReply('opencode'),
    buildArgs: (options) => buildArgs('opencode', options),
    parse(line) {
      const event = jsonLine(line);
      if (typeof event.sessionID === 'string') session = event.sessionID;
      const part = object(event.part);
      if (event.type === 'text' && typeof part.text === 'string')
        return [{ kind: 'text', text: part.text }];
      if (event.type === 'tool_use') return toolEvents(part);
      if (event.type === 'step_finish' && part.reason === 'stop')
        return [{ kind: 'done', ...(session ? { session } : {}) }];
      if (event.type === 'error') {
        const error = object(event.error);
        const data = object(error.data);
        return [
          failure(
            String(data.message ?? error.message ?? error.name ?? event.error),
            error.name === 'ProviderAuthError' || data.statusCode === 401,
          ),
        ];
      }
      return [];
    },
  };
}
