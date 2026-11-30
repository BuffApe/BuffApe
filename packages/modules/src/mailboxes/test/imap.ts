import { EventEmitter } from 'node:events';
import type { ImapFlow, ImapFlowOptions } from 'imapflow';
import type { ImapFactory } from '../imap-client.ts';

export type FetchRow = Pick<
  Awaited<ReturnType<ImapFlow['fetchAll']>>[number],
  'uid' | 'size' | 'source'
>;
type Query = Parameters<ImapFlow['fetch']>[1];

export class FakeImap extends EventEmitter {
  loginProved = true;
  closed = false;
  capabilities = new Map([['IDLE', true]]);
  uidNext = 101;
  uidValidity = 1n;
  readOnly = true;
  folder = '';
  reads: { range: string; query: Query; uid: boolean }[] = [];
  pendingIdle?: PromiseWithResolvers<void>;
  literalLimit?: number;
  limitLiteral(bytes?: number) {
    this.literalLimit = bytes;
  }
  connect = async () => {};
  mailboxOpen = async (folder: string, options: { readOnly?: boolean }) => {
    this.folder = folder;
    return {
      path: folder,
      uidValidity: this.uidValidity,
      uidNext: this.uidNext,
      readOnly: options.readOnly && this.readOnly,
    };
  };
  status = async (folder: string) => {
    this.pendingIdle?.resolve();
    this.pendingIdle = undefined;
    return { path: folder, uidNext: this.uidNext, uidValidity: this.uidValidity };
  };
  idle = () => {
    this.pendingIdle = Promise.withResolvers<void>();
    return this.pendingIdle.promise;
  };
  async *fetch(range: string, query: Query, options: { uid: boolean }) {
    this.reads.push({ range, query, uid: options.uid });
    for await (const row of this.reply(range, query)) {
      const offset = typeof query.source === 'object' ? query.source.start : undefined;
      yield row.source === undefined || offset === undefined
        ? row
        : { ...row, partialOrigins: new Map([['', offset]]) };
    }
  }
  // A generator so tests can fail after a literal but before the tagged reply.
  async *reply(_range: string, _query: Query): AsyncGenerator<FetchRow> {}
  close() {
    if (this.closed) return;
    this.closed = true;
    this.pendingIdle?.resolve();
    this.emit('close');
  }
  exists(uidNext: number) {
    this.uidNext = uidNext;
    this.emit('exists');
  }
}

export const factory =
  (make: (options: ImapFlowOptions) => FakeImap): ImapFactory =>
  (options) =>
    make(options) as unknown as ReturnType<ImapFactory>;

export const imapSide = {
  host: 'imap.example.com',
  port: 993,
  security: 'tls' as const,
  folder: 'INBOX',
};
