import type { Ctx } from '@buffcore/server';
import { handOverMailbox } from '../notifications/index.ts';
import type { FolderPosition, ImapSession } from './imap-session.ts';
import { metadata, ROUND_UIDS, readBody } from './reader-fetch.ts';
import { lockLiveLease, type ReaderLease } from './reader-lease.ts';
import { handingOffMailbox } from './reader-local.ts';
import {
  advance,
  confirmReader,
  ownsReader,
  type ReadingMailbox,
  readerWrite,
} from './reader-store.ts';
import { refuse } from './refusal.ts';

export interface Reader {
  ctx: Ctx;
  handoffEm: (hookBudgetMs: number) => Promise<Ctx['em']>;
  session: ImapSession;
  row: ReadingMailbox;
  address: string;
  cursor: FolderPosition;
  maxBytes: number;
  lease: ReaderLease;
}

async function record(
  reader: Reader,
  uid: number,
  raw?: Buffer | 'size',
  closedAfterLiteral = false,
) {
  const { ctx, row, cursor, session, lease } = reader;
  const owns = async (em: Ctx['em']) => {
    lease.assertLive();
    return !session.signal.aborted && ownsReader(em, row, cursor);
  };
  const move = async (em: Ctx['em']) => {
    lease.assertLive();
    await advance(em, row, cursor, uid, raw === 'size');
    lease.assertLive();
  };
  if (Buffer.isBuffer(raw)) {
    await handingOffMailbox.run(
      row.id,
      handOverMailbox,
      ctx,
      {
        mailboxId: row.id,
        uidValidity: cursor.uidValidity,
        uid,
        address: reader.address,
        ...(row.account === null ? {} : { accountId: row.account }),
        raw,
      },
      {
        owns,
        advance: move,
        reader: {
          handoffEm: reader.handoffEm,
          signal: lease.signal,
          ownsLease: async (em) => {
            lease.assertLive();
            const live = (await lockLiveLease(em, row)) && (await ownsReader(em, row, cursor));
            lease.assertLive();
            return live;
          },
        },
      },
    );
  } else {
    if (!closedAfterLiteral && session.signal.aborted) return refuse('unavailable');
    await readerWrite(ctx.em, move);
  }
  reader.cursor = { ...cursor, lastUid: uid };
}

/** A round has at most 50 UIDs and owns at most one message body at any time. */
export async function readRound(reader: Reader, horizon: number) {
  const { session, cursor, maxBytes } = reader;
  await confirmReader(reader.ctx.em, reader.row);
  reader.lease.assertLive();
  const last = Math.min(cursor.lastUid + ROUND_UIDS, horizon);
  const rows = await metadata(reader, cursor.lastUid + 1, last);
  for (const [uid, size] of rows) {
    let body: Awaited<ReturnType<typeof readBody>>;
    try {
      body = size > maxBytes ? 'size' : await readBody(reader, uid);
    } catch (error) {
      if ((await session.client.oversizedUid?.()) !== uid) throw error;
      session.close();
      await record(reader, uid, 'size', true);
      return 'reopen';
    }
    await record(reader, uid, body);
  }
  if (reader.cursor.lastUid < last) await record(reader, last);
}

export const checkReader = (reader: Reader) => record(reader, reader.cursor.lastUid);
