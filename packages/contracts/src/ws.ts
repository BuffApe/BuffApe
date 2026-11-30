import { z } from 'zod';
import { zId } from './common.ts';

/**
 * What every socket message carries (REALTIME.md): its type `t`, a UUIDv7 `id`
 * (duplicates are ignored by it), the sender's sequence number `seq` (from 1), the session `sid`
 * and when it was sent `at`. A type's own fields sit beside these, in the same object.
 */
export const wsEnvelope = z.object({
  t: z.string().min(1),
  id: zId,
  seq: z.number().int().min(1),
  sid: zId,
  at: z.iso.datetime(),
});
export type WsEnvelope = z.infer<typeof wsEnvelope>;

/** A socket message type: its name and the schema of a whole message. */
export interface WsMessageDef<T extends string = string, S extends z.ZodType = z.ZodType> {
  t: T;
  schema: S;
}

/**
 * A socket message type, declared once and shared by app and API (like `route()`):
 * `wsMessage('answer.submit', { itemId: z.string(), value: z.string() })`. Its `schema` checks a
 * whole message, envelope included. Messages are JSON text; audio never travels on the socket.
 */
export function wsMessage<
  const T extends string,
  const F extends z.ZodRawShape = Record<never, never>,
>(t: T, fields: F = {} as F) {
  const taken = Object.keys(fields).filter((key) => key in wsEnvelope.shape);
  if (taken.length) throw new Error(`Message "${t}": ${taken.join(', ')} belong to the envelope`);
  return { t, schema: wsEnvelope.extend({ t: z.literal(t) }).extend(fields) };
}

/** A whole message of one type, as it travels: `WsMessage<typeof hello>`. */
export type WsMessage<D extends WsMessageDef> = z.infer<D['schema']>;

/**
 * What a sender writes for one type: its own fields. The sending socket adds the envelope. A type
 * whose schema is a discriminated union keeps each variant's fields:
 * `send(uiCommand, { command: 'show_hint', rung: 2 })`.
 */
export type WsFields<D extends WsMessageDef> =
  WsMessage<D> extends infer M ? (M extends unknown ? Omit<M, keyof WsEnvelope> : never) : never;

/** Why a frame was refused: binary (audio never travels here), not JSON, an unknown type, or invalid. */
export type WsRefusal = 'not_text' | 'not_json' | 'unknown_type' | 'invalid';

export class WsMessageError extends Error {
  override name = 'WsMessageError';
  readonly reason: WsRefusal;
  /** The message's type, when it named one. */
  readonly t: string | undefined;
  constructor(reason: WsRefusal, t?: string) {
    super(t ? `Socket message refused: ${reason} (${t})` : `Socket message refused: ${reason}`);
    this.reason = reason;
    this.t = t;
  }
}

/**
 * Read one socket frame against the types this side accepts: text only, JSON, a known `t`, checked
 * by that type's schema. Both ends use it, so they refuse the same frames. Throws `WsMessageError`.
 */
export function readWsMessage<const D extends readonly WsMessageDef[]>(
  messages: D,
  frame: unknown,
): WsMessage<D[number]> {
  if (typeof frame !== 'string') throw new WsMessageError('not_text');
  let data: unknown;
  try {
    data = JSON.parse(frame);
  } catch {
    throw new WsMessageError('not_json');
  }
  const t = (data as { t?: unknown } | null)?.t;
  const def = messages.find((m) => m.t === t);
  if (!def) throw new WsMessageError('unknown_type', typeof t === 'string' ? t : undefined);
  const checked = def.schema.safeParse(data);
  if (!checked.success) throw new WsMessageError('invalid', def.t);
  return checked.data as WsMessage<D[number]>;
}
