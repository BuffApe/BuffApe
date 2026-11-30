import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { onInboundMail } from '../notifications/inbound-points.ts';
import { type Fixture, start } from './test/fixture.ts';
import { addMailbox, stateOf, waitFor, worker } from './test/reader.ts';
import { folderReply, pipe } from './test/wire.ts';

const raw = 'Message-ID: <decision@example.test>\r\n\r\nText\r\n';
const body = (uid: number, origin: number) =>
  `* ${uid - 100} FETCH (UID ${uid} BODY[]<${origin}> {${raw.length}}\r\n${raw})\r\n`;

describe('the installed parser and durable cursor', () => {
  let f: Fixture;
  const heard: string[] = [];
  beforeAll(async () => {
    f = await start({ maxMailBytes: 1000 }, [
      onInboundMail.add(async (_ctx, mail) => {
        heard.push(mail.messageId);
      }),
    ]);
  });
  beforeEach(async () => {
    heard.length = 0;
    await f.sql('truncate mailbox_reader_lease, mailbox_connection, notification_inbound, events');
  });
  afterAll(() => f?.close());

  it.each([
    'metadata NO',
    'metadata throttled then OK',
    'body NO',
    'wrong offset',
    'missing offset',
  ] as const)('row 47: %s leaves the cursor and hand-off untouched', async (failure) => {
    const box = await addMailbox(f);
    let fetches = 0;
    const transcript = pipe('* OK hello\r\n', (line) => {
      const [tag, command] = line.split(' ');
      if (command !== 'UID') return folderReply(line, 102);
      fetches++;
      const row = '* 1 FETCH (UID 101 RFC822.SIZE 45)\r\n';
      const no = `${tag} NO Some of the requested messages no longer exist\r\n`;
      if (line.includes('RFC822.SIZE')) {
        if (failure === 'metadata NO') return row + no;
        if (failure === 'metadata throttled then OK' && fetches === 1)
          return `${row}${tag} BAD Request is throttled. Suggested Backoff Time: 1 milliseconds\r\n`;
        return `${row}${tag} OK metadata\r\n`;
      }
      if (failure === 'body NO') return body(101, 0) + no;
      const reply = body(101, failure === 'wrong offset' ? 10 : 0);
      return `${failure === 'missing offset' ? reply.replace('<0>', '') : reply}${tag} OK body\r\n`;
    });
    const run = worker(f, undefined, { createImap: transcript.build });
    try {
      await waitFor(async () => {
        expect(await stateOf(f, box.id)).toMatchObject({ reason: 'retrying', last: 100 });
      });
      expect(heard).toEqual([]);
      expect(await f.sql('select key from notification_inbound')).toEqual([]);
      if (failure === 'metadata throttled then OK') expect(fetches).toBe(1);
    } finally {
      await run.stop();
    }
  });

  it.each([
    ['matching with flags', 'UID 101 FLAGS (\\Seen) BODY[]<0>', true],
    ['wrong UID', 'UID 909 BODY[]<0>', false],
    ['wrong origin', 'UID 101 BODY[]<20>', false],
    ['missing UID before the literal', 'BODY[]<0>', false],
  ])('row 45: oversized %s only skips a matching request', async (_name, prefix, skipped) => {
    const box = await addMailbox(f);
    const connections: ReturnType<typeof pipe>[] = [];
    const run = worker(f, undefined, {
      createImap: (opts) => {
        const attempt = connections.length;
        const transcript = pipe('* OK hello\r\n', (line) => {
          const [tag, command] = line.split(' ');
          if (command !== 'UID') return folderReply(line);
          if (line.includes('101:102'))
            return `* 1 FETCH (UID 101 RFC822.SIZE 10)\r\n* 2 FETCH (UID 102 RFC822.SIZE 45)\r\n${tag} OK metadata\r\n`;
          if (line.includes('102:102'))
            return `* 2 FETCH (UID 102 RFC822.SIZE 45)\r\n${tag} OK metadata\r\n`;
          if (line.includes(' 101 ') && !attempt) return `* 1 FETCH (${prefix} {1002}\r\n`;
          return `${body(102, 0)}${tag} OK body\r\n`;
        });
        connections.push(transcript);
        return transcript.build(opts);
      },
    });
    try {
      if (!skipped) {
        await waitFor(async () =>
          expect(await stateOf(f, box.id)).toMatchObject({ last: 100, reason: 'retrying' }),
        );
        expect(heard).toEqual([]);
      } else {
        await waitFor(async () =>
          expect(await stateOf(f, box.id)).toMatchObject({ last: 102, reason: 'size' }),
        );
        expect(connections).toHaveLength(2);
        expect(heard).toEqual(['<decision@example.test>']);
      }
      expect(connections[0]?.socket.destroyed).toBe(true);
    } finally {
      await run.stop();
    }
  });
});
