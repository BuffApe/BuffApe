import { expect, it } from 'vitest';
import { onInboundMail } from '../notifications/index.ts';
import { ACCOUNT, start } from './test/fixture.ts';
import { addMailbox, mailOn, stateOf, waitFor, worker } from './test/reader.ts';

it('passes the stored mailbox account to the inbound handler', async () => {
  const accounts: (string | undefined)[] = [];
  const fixture = await start({}, [
    onInboundMail.add(async (ctx) => {
      accounts.push(ctx.accountId);
    }),
  ]);
  try {
    const mailbox = await addMailbox(fixture);
    const run = worker(fixture, (client) => mailOn(client));
    try {
      await waitFor(async () =>
        expect(await stateOf(fixture, mailbox.id)).toMatchObject({ last: 101 }),
      );
      expect(accounts).toEqual([ACCOUNT]);
    } finally {
      await run.stop();
    }
  } finally {
    await fixture.close();
  }
}, 120_000);
