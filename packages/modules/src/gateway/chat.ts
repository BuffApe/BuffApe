import type {
  ChatCompletion,
  ChatRequest,
  ChatToolCall,
  ChatUsage,
  FINISH_REASONS,
} from '@buffcore/contracts/gateway';
import type { Ctx } from '@buffcore/server';
import type { StepAttempt } from '../ai/index.ts';
import { callGateway } from './call.ts';
import { gatewayLimits } from './config.ts';
import { modelFailed } from './errors.ts';
import { prepare } from './messages.ts';

/** A chat completion in one answer (`stream` unset or false), as OpenAI gives one. */

/** What every answer of one request shares: its ID (`chatcmpl-<request ID>`) and time. */
export const answerOf = (ctx: Ctx) => ({
  id: `chatcmpl-${ctx.requestId}`,
  created: Math.floor(Date.now() / 1000),
});

/** Why the answer ended, in OpenAI's words. */
export function finishOf(
  attempt: StepAttempt,
  calledTools: boolean,
): (typeof FINISH_REASONS)[number] {
  switch (attempt.finishReason) {
    case 'length':
      return 'length';
    case 'content-filter':
      return 'content_filter';
    case 'tool-calls':
      return 'tool_calls';
    default:
      return calledTools ? 'tool_calls' : 'stop';
  }
}

export const usageOf = ({ usage }: StepAttempt): ChatUsage => ({
  prompt_tokens: usage.inputTokens,
  completion_tokens: usage.outputTokens,
  total_tokens: usage.inputTokens + usage.outputTokens,
});

/** The tool call the model made, as OpenAI sends it. */
export const toolCallOf = (call: {
  id: string;
  name: string;
  arguments: string;
}): ChatToolCall => ({
  id: call.id,
  type: 'function',
  function: { name: call.name, arguments: call.arguments },
});

/**
 * Answers once the model is done. Unlike a stream, nothing has reached the caller yet, so an
 * answer cut short (an error after output) is a failure, never half an answer.
 */
export async function completeChat(
  ctx: Ctx,
  request: ChatRequest,
  keyId: string,
  signal: AbortSignal,
): Promise<ChatCompletion> {
  const answer = answerOf(ctx);
  const toolCalls: ChatToolCall[] = [];
  const prepared = prepare(request, gatewayLimits(ctx.app).maxOutputTokens);
  const { attempt, model } = await callGateway(ctx, {
    ...prepared,
    keyId,
    signal,
    onPiece: (piece) => {
      if ('toolCall' in piece) toolCalls.push(toolCallOf(piece.toolCall));
    },
  });
  if (attempt.status !== 'ok') throw modelFailed({ reason: attempt.error ?? attempt.status });
  const calledTools = toolCalls.length > 0;
  return {
    ...answer,
    object: 'chat.completion',
    model,
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: calledTools && !attempt.text ? null : attempt.text,
          ...(calledTools ? { tool_calls: toolCalls } : {}),
        },
        finish_reason: finishOf(attempt, calledTools),
      },
    ],
    usage: usageOf(attempt),
  };
}
