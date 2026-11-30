import { describe, expect, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import { SwitchRow } from './modules/ops.ts';
import { hello, LiveSessionStart } from './modules/realtime.ts';
import {
  readWsMessage,
  type WsFields,
  type WsMessage,
  type WsMessageDef,
  WsMessageError,
  wsMessage,
} from './ws.ts';

const answer = wsMessage('answer.submit', { itemId: z.string(), value: z.string().max(20) });
const ping = wsMessage('ping');
const envelope = {
  id: '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4d',
  seq: 3,
  sid: '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4e',
  at: '2026-10-12T09:30:00.000Z',
};
const frame = (message: object) => JSON.stringify(message);
/** How a read was refused: the reason, the type it named and the error's message. */
const refusal = (fn: () => unknown): [string, string | undefined, string] => {
  try {
    fn();
  } catch (error) {
    if (error instanceof WsMessageError) return [error.reason, error.t, error.message];
    throw error;
  }
  throw new Error('accepted');
};

describe('wsMessage', () => {
  it('checks the envelope and the type’s own fields, with literal types', () => {
    const message = { t: 'answer.submit', ...envelope, itemId: 'q1', value: '12' } as const;
    expect(answer.schema.parse(message)).toEqual(message);
    expect(answer.schema.safeParse({ ...message, seq: 0 }).success).toBe(false);
    expect(answer.schema.safeParse({ ...message, t: 'ping' }).success).toBe(false);
    expect(ping.schema.parse({ t: 'ping', ...envelope })).toEqual({ t: 'ping', ...envelope });
    expectTypeOf(answer.t).toEqualTypeOf<'answer.submit'>();
    expectTypeOf<WsFields<typeof answer>>().toEqualTypeOf<{ itemId: string; value: string }>();
    expectTypeOf<WsMessage<typeof hello>['lastServerSeq']>().toEqualTypeOf<number>();
  });

  it('keeps each variant’s fields for a discriminated union', () => {
    const command = {
      t: 'ui.command',
      schema: z.discriminatedUnion('command', [
        wsMessage('ui.command', { command: z.enum(['advance', 'stop']) }).schema,
        wsMessage('ui.command', { command: z.literal('hint'), rung: z.number() }).schema,
      ]),
    } as const;
    expectTypeOf<WsFields<typeof command>>().toEqualTypeOf<
      { command: 'advance' | 'stop' } | { command: 'hint'; rung: number }
    >();
    // What `send(def, fields)` takes: a variant's own field type-checks without a cast.
    const send = <D extends WsMessageDef>(_def: D, fields: WsFields<D>) => fields;
    expect(send(command, { command: 'hint', rung: 2 })).toEqual({ command: 'hint', rung: 2 });
    // @ts-expect-error `rung` belongs to the `hint` variant only.
    send(command, { command: 'advance', rung: 2 });
  });

  it('refuses fields that belong to the envelope', () => {
    expect(() => wsMessage('bad', { id: z.string(), seq: z.string() })).toThrow(
      'Message "bad": id, seq belong to the envelope',
    );
  });
});

describe('readWsMessage', () => {
  const accepted = [hello, answer] as const;

  it('reads a known type and checks it with its schema', () => {
    const read = readWsMessage(accepted, frame({ t: 'hello', ...envelope, lastServerSeq: 0 }));
    expect(read).toEqual({ t: 'hello', ...envelope, lastServerSeq: 0 });
  });

  it('refuses binary frames, broken JSON, unknown types and invalid messages', () => {
    expect(refusal(() => readWsMessage(accepted, new Uint8Array([1, 2])))).toEqual([
      'not_text',
      undefined,
      'Socket message refused: not_text',
    ]);
    expect(refusal(() => readWsMessage(accepted, '{"t":'))[0]).toBe('not_json');
    expect(refusal(() => readWsMessage(accepted, 'null'))[0]).toBe('unknown_type');
    expect(refusal(() => readWsMessage(accepted, frame({ t: 'ping', ...envelope })))).toEqual([
      'unknown_type',
      'ping',
      'Socket message refused: unknown_type (ping)',
    ]);
    const long = frame({ t: 'answer.submit', ...envelope, itemId: 'q1', value: 'x'.repeat(21) });
    expect(refusal(() => readWsMessage(accepted, long)).slice(0, 2)).toEqual([
      'invalid',
      'answer.submit',
    ]);
  });
});

describe('realtime and ops', () => {
  it('starts a live session with a ticket, and names kill switches by kind', () => {
    expect(LiveSessionStart.safeParse({ sessionId: envelope.sid, wsTicket: '' }).success).toBe(
      false,
    );
    expect(hello.schema.safeParse({ t: 'hello', ...envelope, lastServerSeq: -1 }).success).toBe(
      false,
    );
    const row = {
      key: 'exports',
      kind: 'module',
      description: 'Data exports',
      off: false,
      changedAt: null,
      changedBy: null,
    };
    expect(SwitchRow.parse(row)).toEqual(row);
  });
});
