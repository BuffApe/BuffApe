import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { moduleLines } from '../ops/checks.ts';
import { connect, disconnect } from './connect.ts';
import { counts } from './list.ts';
import { mailboxLine } from './status.ts';
import {
  ACCOUNT,
  ADDRESS,
  connectInput,
  type Fixture,
  fakeMail,
  member,
  OTHER_ACCOUNT,
  owner,
  start,
} from './test/fixture.ts';
import { waitFor, worker } from './test/reader.ts';

const imap = { host: 'imap.example.com', port: 993, security: 'tls' as const };
const smtpOnly = (address: string, account: string | null = ACCOUNT) =>
  connectInput({ address: `${address}@mail.example.com`, account });
const imapOnly = (address: string, account: string | null = ACCOUNT) =>
  ({ ...smtpOnly(address, account), smtp: undefined, imap }) as never;

describe('counts, events and the status line', () => {
  let f: Fixture;
  const lib = fakeMail();
  const events = () =>
    f.sql<{ name: string; props: Record<string, unknown> }>(
      'select name, props from events order by at',
    );

  beforeAll(async () => {
    f = await start();
  });
  afterAll(() => f.close());
  beforeEach(async () => {
    await f.sql('delete from mailbox_connection');
    await f.sql('delete from events');
  });

  it('rows 32 and 56: connected counts open readers, and total counts every mailbox', async () => {
    const a = await connect(lib.deps, f.ctx(owner), imapOnly('a'));
    await connect(lib.deps, f.ctx(owner), imapOnly('b'));
    await connect(lib.deps, f.ctx(owner), smtpOnly('c')); // connected, but it holds no connection open
    await connect(lib.deps, f.ctx(owner), imapOnly('d', OTHER_ACCOUNT));
    expect(await counts(f.ctx(owner))).toEqual({ connected: 0, total: 4 });
    const run = worker(f);
    try {
      await waitFor(async () =>
        expect(await counts(f.ctx(owner))).toEqual({ connected: 3, total: 4 }),
      );
      expect(await counts(f.ctx(member), { account: ACCOUNT })).toEqual({ connected: 2, total: 3 });
      expect(await counts(f.ctx(owner), { account: OTHER_ACCOUNT })).toEqual({
        connected: 1,
        total: 1,
      });
      expect(await counts(f.ctx(owner), { account: null })).toEqual({ connected: 0, total: 0 });
      await f.sql(
        "update mailbox_connection set state = 'needs_attention', reason = 'login' where id = ?",
        [a.id],
      );
      expect((await counts(f.ctx(owner))).connected).toBe(2);
    } finally {
      await run.stop();
    }
    expect(await counts(f.ctx(owner))).toEqual({ connected: 0, total: 4 });
  });

  it('row 33: the events say the side and the account, never an address or a host', async () => {
    const one = await connect(lib.deps, f.ctx(member), smtpOnly('a'));
    await connect(lib.deps, f.ctx(member), { ...smtpOnly('b'), imap });
    const own = await connect(lib.deps, f.ctx(owner), imapOnly('c', null));
    await disconnect(f.ctx(member), one.id);
    await disconnect(f.ctx(member), one.id); // nothing found: nothing said
    await disconnect(f.ctx(owner), own.id);
    expect(await events()).toEqual([
      { name: 'mailbox_connected', props: { side: 'smtp', account: ACCOUNT } },
      { name: 'mailbox_connected', props: { side: 'both', account: ACCOUNT } },
      { name: 'mailbox_connected', props: { side: 'imap' } },
      { name: 'mailbox_disconnected', props: { side: 'smtp', account: ACCOUNT } },
      { name: 'mailbox_disconnected', props: { side: 'imap' } },
    ]);
    const text = JSON.stringify(await events());
    for (const leak of ['example.com', 'someone', '8.8.8.8']) expect(text).not.toContain(leak);
  });

  it('row 34: off with none, unknown without a connected check, degraded when one needs attention', async () => {
    const line = () => mailboxLine(f.ctx(owner));
    expect(await line()).toEqual({ state: 'off' });
    const wait = await connect(lib.deps, f.ctx(member), imapOnly('a'));
    expect(await line()).toMatchObject({ state: 'unknown', lastSeenAt: null });
    await f.sql("update mailbox_connection set state = 'connected' where id = ?", [wait.id]);
    expect(await line()).toMatchObject({ state: 'unknown', lastSeenAt: null });
    await f.sql("update mailbox_connection set state = 'connecting' where id = ?", [wait.id]);
    await connect(lib.deps, f.ctx(member), smtpOnly('b'));
    const pending = await line();
    expect(pending.state).toBe('unknown');
    expect(typeof pending.lastSeenAt).toBe('string');
    expect(pending.value).toBe(
      '1 of 2 connected, 0 needing attention, 0 retrying, 0 over the limit',
    );
    await f.sql(
      "update mailbox_connection set state = 'needs_attention', reason = 'login' where id = ?",
      [wait.id],
    );
    expect(await line()).toMatchObject({
      state: 'degraded',
      value: '1 of 2 connected, 1 needing attention, 0 retrying, 0 over the limit',
    });
    await f.sql("update mailbox_connection set state = 'off', reason = null");
    expect(await line()).toEqual({ state: 'off' });
    // never an address, a host or an account in the line
    const text = JSON.stringify([pending, await line()]);
    for (const leak of [ADDRESS, 'example.com', ACCOUNT]) expect(text).not.toContain(leak);
  });

  it('row 34: Operations › Status shows the line under the module, run on read', async () => {
    await connect(lib.deps, f.ctx(owner), smtpOnly('a'));
    const modules = await moduleLines(f.ctx(owner));
    const mine = modules.find((m) => m.key === 'mailboxes');
    expect(mine?.name).toBe('Mailboxes');
    expect(mine?.lines).toMatchObject([
      { key: 'mailboxes.connections', name: 'Connected mailboxes', state: 'healthy' },
    ]);
  });
});
