import { productionSetup } from '@buffcore/config';
import { PUSH_TOKEN_KINDS, type PushSetup, type PushTokenKind } from '@buffcore/contracts/push';
import type { InferEntity } from '@buffcore/db';
import {
  type Ctx,
  type NotificationRecipient,
  type OutgoingPush,
  type PushOutcome,
  redactText,
  type ServiceFields,
} from '@buffcore/server';
import {
  referenceFailure,
  type StoredFields,
  serviceConfig,
  storedServiceConfig,
} from '../ops/index.ts';
import { pushConfig } from './config.ts';
import { PushToken } from './entities.ts';
import { fakeSend } from './fake.ts';
import type { PushMessage, PushProvider } from './providers/index.ts';
import { tokensOf } from './tokens.ts';

/**
 * Sending a push (`notifications.sendPush`): each of the recipient's tokens goes to its kind's
 * provider while that service is on; a kind whose service is off isn't sent, and the row says so.
 * With no push service on, fake push takes it outside production, and production fails it.
 */

type Token = InferEntity<typeof PushToken>;
type On<Fields = StoredFields> = Map<PushTokenKind, { provider: PushProvider; config: Fields }>;

/** The providers whose service is on, by the kind of token they send. */
async function providersOn(ctx: Ctx): Promise<On> {
  const on: On = new Map();
  for (const provider of pushConfig(ctx.app).providers) {
    const config = await storedServiceConfig(ctx, provider.key);
    if (config) on.set(provider.kind, { provider, config });
  }
  return on;
}

/** Resolve the whole broadcast before any target sends; keep these fields in this action only. */
async function resolveProviders(
  ctx: Ctx,
  on: On,
  tokens: readonly Token[],
): Promise<On<ServiceFields>> {
  const kinds = new Set(tokens.map((token) => token.kind));
  const ready: On<ServiceFields> = new Map();
  for (const [kind, { provider }] of on) {
    if (!kinds.has(kind)) continue;
    const config = await serviceConfig(ctx, provider.key);
    if (config) ready.set(kind, { provider, config });
  }
  return ready;
}

/** A link as a full URL on the app (members, devices) or the console (operators). */
function fullUrl(ctx: Ctx, to: NotificationRecipient, link: string): string {
  if (/^https?:\/\//.test(link)) return link;
  const base = to.kind === 'operator' ? ctx.app.env.APE_ADMIN_URL : ctx.app.env.APE_APP_URL;
  return `${base.replace(/\/$/, '')}${link.startsWith('/') ? '' : '/'}${link}`;
}

const reasonOf = (text: string) => redactText(text).slice(0, 200);

/** One token: `sent`, or why not (a kind that's off, a dead token, the provider's reason). */
async function sendOne(
  ctx: Ctx,
  token: Token,
  message: PushMessage,
  on: On<ServiceFields>,
): Promise<string> {
  const ready = on.get(token.kind);
  if (!ready) return `off:${token.kind}`;
  const fields = ready.config;
  try {
    const target = { kind: token.kind, value: token.value };
    const result = await ready.provider.send(ctx, target, message, fields);
    if (result.status === 'sent') return 'sent';
    if (result.status === 'failed')
      return referenceFailure(ctx, fields)?.message ?? reasonOf(result.reason);
  } catch (error) {
    return (
      referenceFailure(ctx, fields)?.message ??
      reasonOf(error instanceof Error ? error.message : String(error))
    );
  }
  await ctx.em.nativeDelete(PushToken, { id: token.id });
  return 'dead_token';
}

/** Sent when any token was; the reasons the others weren't, each once. */
function outcomeOf(results: string[]): PushOutcome {
  const reasons = [...new Set(results.filter((r) => r !== 'sent'))].join('; ').slice(0, 300);
  const status = results.includes('sent') ? 'sent' : 'failed';
  return reasons ? { status, reason: reasons } : { status };
}

export const sendPush = async (ctx: Ctx, push: OutgoingPush): Promise<PushOutcome | null> => {
  const tokens = await tokensOf(ctx, push.to);
  if (tokens.length === 0) return { status: 'failed', reason: 'no_push_token' };
  const { notificationId, title, body, link, idempotencyKey } = push;
  const message: PushMessage = {
    notificationId,
    title,
    body,
    ...(link ? { link, url: fullUrl(ctx, push.to, link) } : {}),
    ...(idempotencyKey ? { idempotencyKey } : {}),
  };
  const on = await providersOn(ctx);
  if (on.size === 0) {
    if (productionSetup(ctx.app.env.APE_ENV)) {
      ctx.log.warn({ push: { notificationId } }, 'not sent: no push service is on');
      return { status: 'failed', reason: 'no_push_service' };
    }
    const sentTo = tokens.map((t) => ({ id: t.id, kind: t.kind }));
    await fakeSend(ctx.app, { ...message, to: push.to, tokens: sentTo });
    return { status: 'sent' };
  }
  let ready: On<ServiceFields>;
  try {
    ready = await resolveProviders(ctx, on, tokens);
  } catch (error) {
    return {
      status: 'failed',
      reason: reasonOf(error instanceof Error ? error.message : String(error)),
    };
  }
  const results: string[] = [];
  for (const token of tokens) results.push(await sendOne(ctx, token, message, ready));
  return outcomeOf(results);
};

/** What the app reads before asking for permission (`GET /v1/push/setup`). */
export async function pushSetup(ctx: Ctx): Promise<PushSetup> {
  const on = await providersOn(ctx);
  if (on.size === 0 && !productionSetup(ctx.app.env.APE_ENV))
    return { kinds: [...PUSH_TOKEN_KINDS], firebase: null, webPushKey: null, fake: true };
  const web = on.get('web');
  const fcm = on.get('fcm');
  return {
    kinds: PUSH_TOKEN_KINDS.filter((kind) => on.has(kind)),
    firebase: fcm?.provider.firebase?.(publicFields(fcm.config)) ?? null,
    webPushKey: web?.provider.publicKey?.(publicFields(web.config)) ?? null,
    fake: false,
  };
}

const publicFields = (fields: StoredFields): ServiceFields =>
  Object.fromEntries(
    Object.entries(fields).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
