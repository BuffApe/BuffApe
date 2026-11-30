import {
  type ChatMessage,
  type ChatRequest,
  MAX_GATEWAY_MODELS,
} from '@buffcore/contracts/gateway';
import type { ModelMessage, StepRequest, StepTool } from '../ai/index.ts';
import { invalidRequest } from './errors.ts';

/**
 * An OpenAI chat request as BuffCore's AI layer takes it: the models to try in order, one model
 * step (`ai/step.ts`) and what the call's row keeps (its `input`, which fixtures match too).
 */
export interface Prepared {
  models: string[];
  step: Omit<StepRequest, 'signal'>;
  /** The conversation and what it asks of the model, in OpenAI's shape. */
  input: Record<string, unknown>;
}

type Content = ChatMessage['content'];

/** Text parts as one text (images and audio aren't accepted). */
const joined = (content: Content | null | undefined) =>
  typeof content === 'string' ? content : (content ?? []).map((p) => p.text).join('\n');

/** A tool call's arguments as the model's input: JSON when they are, else the text as sent. */
const inputOf = (args: string): unknown => {
  try {
    return JSON.parse(args);
  } catch {
    return args;
  }
};

type Assistant = Extract<ChatMessage, { role: 'assistant' }>;

function assistant(m: Assistant, names: Map<string, string>): ModelMessage {
  const calls = m.tool_calls ?? [];
  const text = joined(m.content);
  if (calls.length === 0) return { role: 'assistant', content: text };
  for (const c of calls) names.set(c.id, c.function.name);
  return {
    role: 'assistant',
    content: [
      ...(text ? [{ type: 'text' as const, text }] : []),
      ...calls.map((c) => ({
        type: 'tool-call' as const,
        toolCallId: c.id,
        toolName: c.function.name,
        input: inputOf(c.function.arguments),
      })),
    ],
  };
}

type Tool = Extract<ChatMessage, { role: 'tool' }>;

/** A tool's result, named by the call it answers, which an earlier assistant message made. */
function toolResult(m: Tool, i: number, names: Map<string, string>): ModelMessage {
  const toolName = names.get(m.tool_call_id);
  if (!toolName) {
    throw invalidRequest({
      problem: 'a tool message answers a tool call no earlier assistant message made',
      param: `messages[${i}].tool_call_id`,
    });
  }
  const output = { type: 'text' as const, value: joined(m.content) };
  const result = { type: 'tool-result' as const, toolCallId: m.tool_call_id, toolName, output };
  return { role: 'tool', content: [result] };
}

/** The conversation for the model, in order. */
export function messagesOf(messages: readonly ChatMessage[]): ModelMessage[] {
  const names = new Map<string, string>();
  return messages.map((m, i): ModelMessage => {
    if (m.role === 'assistant') return assistant(m, names);
    if (m.role === 'tool') return toolResult(m, i, names);
    // OpenAI's developer messages are system messages by another name.
    const role = m.role === 'user' ? 'user' : 'system';
    return { role, content: joined(m.content) };
  });
}

/** The models named, `model` first, each once; at most `MAX_GATEWAY_MODELS`. */
function modelsOf(request: ChatRequest): string[] {
  const models = [...new Set([request.model, ...(request.models ?? [])])];
  if (models.length > MAX_GATEWAY_MODELS) {
    throw invalidRequest({
      problem: `name at most ${MAX_GATEWAY_MODELS} models in model and models together`,
      param: 'models',
    });
  }
  return models;
}

const toolsOf = (tools: ChatRequest['tools']): Record<string, StepTool> | undefined =>
  tools?.length
    ? Object.fromEntries(
        tools.map(({ function: f }) => [
          f.name,
          { description: f.description, parameters: f.parameters },
        ]),
      )
    : undefined;

function toolChoiceOf(choice: ChatRequest['tool_choice']): StepRequest['toolChoice'] {
  if (!choice) return undefined;
  return typeof choice === 'string' ? choice : { tool: choice.function.name };
}

function jsonOf(format: ChatRequest['response_format']): StepRequest['json'] {
  if (format?.type === 'json_object') return {};
  if (format?.type !== 'json_schema') return undefined;
  const { name, description, schema } = format.json_schema;
  return { name, description, schema };
}

/** The request as one model step, its output tokens lowered to `ceiling` (the gateway's limit). */
export function prepare(request: ChatRequest, ceiling: number): Prepared {
  const asked = request.max_completion_tokens ?? request.max_tokens ?? ceiling;
  const { tools, tool_choice, response_format, stop } = request;
  return {
    models: modelsOf(request),
    step: {
      messages: messagesOf(request.messages),
      tools: toolsOf(tools),
      toolChoice: toolChoiceOf(tool_choice),
      json: jsonOf(response_format),
      maxOutputTokens: Math.min(asked, ceiling),
      temperature: request.temperature ?? undefined,
      topP: request.top_p ?? undefined,
      stopSequences: stop == null ? undefined : typeof stop === 'string' ? [stop] : stop,
      seed: request.seed ?? undefined,
    },
    input: {
      messages: request.messages,
      ...(tools?.length ? { tools } : {}),
      ...(tool_choice ? { tool_choice } : {}),
      ...(response_format ? { response_format } : {}),
    },
  };
}
