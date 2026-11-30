import { GATEWAY_PATH } from '@buffcore/contracts/connect';
import { ChatRequest } from '@buffcore/contracts/gateway';
import type { App, Ctx, FastifyInstance } from '@buffcore/server';
import { gatewayKeyOf } from '../connect/index.ts';
import { completeChat } from './chat.ts';
import { errorAnswer, invalidKey, invalidRequest } from './errors.ts';
import { listModels } from './models.ts';
import { streamChat } from './stream.ts';

/**
 * The gateway's routes, OpenAI's at `/v1/gateway` (the module's plugin): `POST /chat/completions`
 * and `GET /models`. Outside BuffCore's route system, so they keep OpenAI's shapes and never become
 * MCP tools; in a scope of their own, so every error answers in OpenAI's shape, the sign-in hook's
 * and the rate limit's too. Only a gateway key reaches them (`connect/key-auth.ts`), rate-limited
 * per key as any credential is.
 */

/** The gateway key behind the request; anyone else is refused. */
function keyOf(ctx: Ctx): string {
  const key = gatewayKeyOf(ctx.actor);
  if (!key) throw invalidKey();
  return key;
}

/** The request as the contract reads it, or the first problem with where it is. */
function parse(body: unknown): ChatRequest {
  const parsed = ChatRequest.safeParse(body);
  if (parsed.success) return parsed.data;
  const [issue] = parsed.error.issues;
  const param = issue?.path.join('.') || null;
  throw invalidRequest({ problem: `${param ?? 'body'}: ${issue?.message}`, param });
}

/** Aborts when the caller goes away before the answer is done. */
function abortOn(raw: { on(event: 'close', fn: () => void): unknown; writableEnded: boolean }) {
  const stop = new AbortController();
  raw.on('close', () => {
    if (!raw.writableEnded) stop.abort('aborted');
  });
  return stop.signal;
}

export async function gatewayRoutes(fastify: FastifyInstance, app: App): Promise<void> {
  await fastify.register(async (scope) => {
    scope.setErrorHandler(async (error, request, reply) => {
      const { status, body } = await errorAnswer(app, error, request);
      return reply.status(status).send(body);
    });
    scope.post(`${GATEWAY_PATH}/chat/completions`, async (request, reply) => {
      const ctx = request.ctx;
      const keyId = keyOf(ctx);
      const body = parse(request.body);
      const signal = abortOn(reply.raw);
      if (!body.stream) return completeChat(ctx, body, keyId, signal);
      await streamChat(ctx, body, keyId, signal, reply).catch(async (error: unknown) => {
        // Before the stream opened, the error answers as any; after, it ends the stream.
        if (!reply.sent) throw error;
        const failed = await errorAnswer(app, error, request);
        reply.raw.end(`data: ${JSON.stringify(failed.body)}\n\ndata: [DONE]\n\n`);
      });
    });
    scope.get(`${GATEWAY_PATH}/models`, async (request) => {
      keyOf(request.ctx);
      return listModels(request.ctx);
    });
  });
}
