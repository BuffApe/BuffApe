import {
  type Chat,
  chatIdSchema,
  chosenKeepBody,
  newChatBody,
  sendBody,
  stopAnswer,
  stopBody,
} from '@buffcore/contracts/workbench';
import type { z } from 'zod';
import { withdrawAutopilotClaims } from '../merge-withdraw.ts';
import type { UiAnswer, UiRequest, UiRoute } from '../routes.ts';
import { allowFolderRoute } from './allow-folder-route.ts';
import { readSendBody } from './attachments.ts';
import { CodingApprovalRefusal } from './coding-approval.ts';
import { permissionRoute } from './permission-route.ts';
import { t } from './prompt.ts';
import { uploadSources } from './sources-route.ts';
import { message } from './store.ts';
import type { ChatEngine } from './turn.ts';
import { chatSummary, turnFact, withTurn } from './turn-fact.ts';
import { holds, liveTurnFact } from './turn-owner.ts';

/** A turn this studio is running is held by it; any other running turn must prove who holds it. */
const fact = (engine: ChatEngine, chat: Chat) =>
  holds(engine, chat.id) ? turnFact(chat) : liveTurnFact(engine.store, engine.root, chat);

const error = (status: number, key: string): UiAnswer => ({ status, body: { error: t(key) } });
const accepted = { status: 202, body: { ok: true } };
class BadBody extends Error {}

async function parsedBody<T>(request: UiRequest, schema: z.ZodType<T>, limit?: number): Promise<T> {
  try {
    return schema.parse(await request.body(limit));
  } catch {
    throw new BadBody();
  }
}

function guarded(
  method: UiRoute['method'],
  path: UiRoute['path'],
  handle: UiRoute['handle'],
): UiRoute {
  return {
    method,
    path,
    ...(method === 'POST'
      ? {
          right: path.endsWith('/comments') ? ('comment' as const) : ('build' as const),
          origin: true as const,
        }
      : { right: 'read:chats' }),
    async handle(request) {
      const { params } = request;
      if (params.id !== undefined && !chatIdSchema.safeParse(params.id).success)
        return error(400, 'chat.invalid');
      try {
        return await handle(request);
      } catch (cause) {
        if (cause instanceof CodingApprovalRefusal)
          return { status: 409, body: { error: cause.message } };
        return cause instanceof BadBody ? error(400, 'chat.invalid') : error(500, 'chat.server');
      }
    },
  };
}

type ChatHandler = (
  chat: NonNullable<ReturnType<ChatEngine['get']>>,
  request: UiRequest,
) => UiAnswer | Promise<UiAnswer>;
const forChat =
  (engine: ChatEngine, handle: ChatHandler): UiRoute['handle'] =>
  (request) => {
    const chat = engine.get(request.params.id as string);
    return chat ? handle(chat, request) : error(404, 'chat.missing');
  };

/** Sign-in, rights and Origin checks stay in createUiServer. */
export function chatRoutes(engine: ChatEngine): UiRoute[] {
  return [
    commentsRoute(engine),
    guarded('POST', '/api/chats', async (request) => ({
      status: 201,
      body: await engine.create(await parsedBody(request, newChatBody)),
    })),
    guarded('GET', '/api/chats', async () => ({
      status: 200,
      body: await Promise.all(
        engine.all().map(async (chat) => chatSummary(chat, await fact(engine, chat))),
      ),
    })),
    guarded(
      'GET',
      '/api/chats/:id',
      forChat(engine, async (chat) => ({
        status: 200,
        body: withTurn(chat, await fact(engine, chat)),
      })),
    ),
    guarded('POST', '/api/chats/:id/send', async (request) => {
      const body = await readSendBody(request).catch(() => {
        throw new BadBody();
      });
      const sent = await engine.send(
        request.params.id as string,
        body.text,
        body.attachments,
        request.contained === true,
        {
          identity: request.identity,
          hosted: request.hosted === true,
          approval: request.approval,
          save: request.save,
          saveTimeoutMs: request.saveTimeoutMs,
          signal: request.signal,
          merge: request.merge,
          mergeTimeoutMs: request.mergeTimeoutMs,
          mergeServer: request.mergeServer,
          mergeSignal: request.signal,
          locale: body.locale,
          fromFresh: body.fresh,
        },
      );
      if (sent === null) return error(404, 'chat.missing');
      if (sent) return accepted;
      const busy = await engine.busyError(request.params.id as string);
      return { status: 409, body: { error: busy.message } };
    }),
    stopRoute(engine),
    keepChosenRoute(engine),
    guarded(
      'POST',
      '/api/chats/:id/sources',
      forChat(engine, (chat, request) => uploadSources(engine.root, chat, request)),
    ),
    allowFolderRoute(engine),
    permissionRoute(engine),
  ];
}

function commentsRoute(engine: ChatEngine): UiRoute {
  const route = guarded('POST', '/api/chats/:id/comments', async (request) => {
    // A comment is words only: attachments go with a builder's send.
    const { text } = await parsedBody(request, sendBody.pick({ text: true }), 125_000);
    const chat = engine.get(request.params.id as string);
    if (!chat) return error(404, 'chat.missing');
    message(chat, 'you', text).comment = true;
    engine.store.saveRetry(chat);
    return accepted;
  });
  return { ...route, own: true };
}

/**
 * The person keeps the choices the page showed them, named by their turn: refused while a turn
 * runs, with none, or once a later turn replaced them. The body is read before the chat, so nothing
 * awaits between reading the chat and saving it.
 */
function keepChosenRoute(engine: ChatEngine): UiRoute {
  return guarded('POST', '/api/chats/:id/chosen/keep', async (request) => {
    const { turn } = await parsedBody(request, chosenKeepBody);
    const chat = engine.get(request.params.id as string);
    if (!chat) return error(404, 'chat.missing');
    if (chat.state === 'running' || holds(engine, chat.id)) return error(409, 'chat.chosenRunning');
    if (!chat.chosen) return error(409, 'chat.chosenNone');
    if (chat.chosen.turn !== turn) return error(409, 'chat.chosenChanged');
    chat.chosen.kept = true;
    engine.store.saveRetry(chat);
    return { status: 200, body: { ok: true } };
  });
}

function stopRoute(engine: ChatEngine): UiRoute {
  return guarded(
    'POST',
    '/api/chats/:id/stop',
    forChat(engine, async (chat, request) => {
      const body = await parsedBody(request, stopBody);
      const result = await engine.stop(chat.id, body.confirm === true);
      // Stop ends Autopilot's waiting merge for this change too (main not holding it).
      if (chat.change) await withdrawAutopilotClaims(engine.root, [chat.change]).catch(() => 0);
      return result === 'confirm'
        ? {
            status: 202,
            body: stopAnswer.parse({ ok: true, confirmation: t('chat.stopUncertain') }),
          }
        : accepted;
    }),
  );
}
