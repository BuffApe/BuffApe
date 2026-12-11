/**
 * The ACP stream to the agent's stdio, with each message both ways handed to the record and each
 * message in noted as a sign of life for the silence limit. Plain Node only.
 */
import type { ChildProcess } from 'node:child_process';
import { Readable, Writable } from 'node:stream';
import { type AnyMessage, ndJsonStream, type Stream } from '@agentclientprotocol/sdk';
import type { Recorder } from './record.ts';

export function recordedStream(child: ChildProcess, record: Recorder, heard: () => void): Stream {
  const raw = ndJsonStream(
    Writable.toWeb(child.stdin as NonNullable<typeof child.stdin>) as WritableStream<Uint8Array>,
    Readable.toWeb(child.stdout as NonNullable<typeof child.stdout>) as ReadableStream<Uint8Array>,
  );
  const writer = raw.writable.getWriter();
  return {
    readable: raw.readable.pipeThrough(
      new TransformStream<AnyMessage, AnyMessage>({
        transform(message, controller) {
          heard();
          record.message('in', message);
          controller.enqueue(message);
        },
      }),
    ),
    writable: new WritableStream<AnyMessage>({
      write(message) {
        record.message('out', message);
        return writer.write(message);
      },
      close: () => writer.close(),
      abort: (reason) => writer.abort(reason),
    }),
  };
}
