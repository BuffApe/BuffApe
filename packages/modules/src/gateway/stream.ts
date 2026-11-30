import type { ServerResponse } from 'node:http';
import type { ChatCompletionChunk, ChatRequest } from '@buffcore/contracts/gateway';
import type { AppError, Ctx } from '@buffcore/server';
import type { StepAttempt, StepPiece } from '../ai/index.ts';
import { callGateway } from './call.ts';
import { answerOf, finishOf, toolCallOf, usageOf } from './chat.ts';
import { gatewayLimits } from './config.ts';
import { errorBody, modelFailed } from './errors.ts';
import { prepare } from './messages.ts';

/**
 * A streamed chat completion (`stream: true`), as server-sent events in OpenAI's chunks, ended by
 * `data: [DONE]`. Nothing is sent until the first piece of the answer, so a refusal or a failure
 * before any output still answers with its status and OpenAI's error; after that the stream is
 * open, and a model that stops partway ends it with an error event.
 */

/** What the stream needs of Fastify's reply: taking over the raw response. */
export interface StreamReply {
  hijack(): unknown;
  getHeaders(): Record<string, number | string | string[] | undefined>;
  raw: Pick<ServerResponse, 'writeHead' | 'write' | 'end'>;
}

type Choice = ChatCompletionChunk['choices'][number];

/** The event stream of one answer: opened at its first chunk, then OpenAI's chunks, then `[DONE]`. */
function eventStream(ctx: Ctx, reply: StreamReply) {
  const answer = answerOf(ctx);
  const event = (data: unknown) => reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
  const base = (model: string) => ({ ...answer, object: 'chat.completion.chunk' as const, model });
  let open = false;
  const chunk = (model: string, delta: Choice['delta'], finish: Choice['finish_reason'] = null) => {
    if (!open) {
      // The status and headers go with the first chunk, which gives the role.
      open = true;
      reply.hijack();
      reply.raw.writeHead(200, {
        ...reply.getHeaders(),
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
      });
      event({
        ...base(model),
        choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }],
      } satisfies ChatCompletionChunk);
    }
    event({
      ...base(model),
      choices: [{ index: 0, delta, finish_reason: finish }],
    } satisfies ChatCompletionChunk);
  };
  return {
    chunk,
    usage: (model: string, attempt: StepAttempt) =>
      event({ ...base(model), choices: [], usage: usageOf(attempt) } satisfies ChatCompletionChunk),
    error: (error: AppError) => event(errorBody(ctx.t, error)),
    /** Ends the stream; one never opened (the caller left before any output) just closes. */
    end: () => {
      if (open) return reply.raw.end('data: [DONE]\n\n');
      reply.hijack();
      return reply.raw.end();
    },
  };
}

export async function streamChat(
  ctx: Ctx,
  request: ChatRequest,
  keyId: string,
  signal: AbortSignal,
  reply: StreamReply,
): Promise<void> {
  const stream = eventStream(ctx, reply);
  let calls = 0;
  const onPiece = (piece: StepPiece, model: string) => {
    if ('text' in piece) stream.chunk(model, { content: piece.text });
    else stream.chunk(model, { tool_calls: [{ index: calls++, ...toolCallOf(piece.toolCall) }] });
  };
  const prepared = prepare(request, gatewayLimits(ctx.app).maxOutputTokens);
  const { attempt, model } = await callGateway(ctx, { ...prepared, keyId, signal, onPiece });
  if (attempt.status === 'ok') {
    stream.chunk(model, {}, finishOf(attempt, calls > 0));
    if (request.stream_options?.include_usage) stream.usage(model, attempt);
  } else if (attempt.status !== 'aborted') {
    // Text has gone out: nothing replaces it, and the stream ends with the failure.
    stream.error(modelFailed({ reason: attempt.error ?? attempt.status }));
  }
  stream.end();
}
