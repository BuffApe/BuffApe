import { inspect } from 'node:util';
import { marksFor, sensitiveFieldNames } from '@buffcore/db';
import { redact } from '@buffcore/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { findAccount } from '../identity/index.ts';
import { onDeleteAccount, onExportAccount } from '../privacy/index.ts';
import { connect, disconnect } from './connect.ts';
import { counts, list } from './list.ts';
import { send } from './send.ts';
import { mailboxLine } from './status.ts';
import { errorFields } from './test/error-fields.ts';
import {
  ACCOUNT,
  ADDRESS,
  connectInput,
  type Fixture,
  fakeMail,
  LOGIN,
  libraryError,
  logged,
  mail,
  member,
  OTHER_ACCOUNT,
  owner,
  PASSWORD,
  pausedMail,
  start,
} from './test/fixture.ts';

const imap = { host: 'imap.example.com', port: 993, security: 'tls' as const };
/** Everything a value can show: its JSON and its inspected form, errors included. */
const shown = (value: unknown) =>
  `${JSON.stringify(value, errorFields)}${inspect(value, { depth: 8 })}`;

it('row 62: the log spy sees error messages, stacks, causes and nested enumerable fields', () => {
  const spy = logged();
  const error = Object.assign(new Error('outer message', { cause: new Error('inner cause') }), {
    detail: [new Error('nested field')],
    code: 'LIBRARY_CODE',
  });
  error.stack = 'outer stack';
  spy.log.warn({ err: error }, 'library error');
  expect(JSON.parse(spy.text())).toEqual([
    [
      'warn',
      {
        err: {
          message: 'outer message',
          stack: 'outer stack',
          cause: { message: 'inner cause', stack: expect.any(String) },
          detail: [{ message: 'nested field', stack: expect.any(String) }],
          code: 'LIBRARY_CODE',
        },
      },
      'library error',
    ],
  ]);
});

describe('the password and the login', () => {
  let f: Fixture;
  const lib = fakeMail();
  const countRows = async () =>
    (await f.sql<{ n: number }>('select count(*)::int as n from mailbox_connection'))[0]?.n;
  const deletion = (accountId: string) => ({
    accountId,
    userIds: [],
    subjects: {},
    anonymousId: '01928c6e-0000-7000-8000-0000000000aa',
  });

  beforeAll(async () => {
    f = await start();
  });
  afterAll(() => f.close());
  beforeEach(async () => {
    await f.sql('delete from mailbox_connection');
    await f.sql('delete from events');
    lib.fail.send = lib.fail.verify = undefined;
  });

  it('row 8: no function, event, log line, error, status line or export returns the password', async () => {
    const out = logged();
    const ctx = f.ctx(member, { log: out.log as never });
    const seen: unknown[] = [];
    seen.push(await connect(lib.deps, ctx, connectInput({ imap })));
    const [one] = await list(ctx, { account: ACCOUNT });
    seen.push(one, await list(ctx, { account: ACCOUNT }), await counts(ctx, { account: ACCOUNT }));
    seen.push(await send(lib.deps, ctx, one?.id ?? '', mail));
    lib.fail.send = libraryError('EENVELOPE');
    seen.push(await send(lib.deps, ctx, one?.id ?? '', mail).catch((e: unknown) => e));
    lib.fail.send = libraryError('EAUTH');
    seen.push(await send(lib.deps, ctx, one?.id ?? '', mail).catch((e: unknown) => e));
    lib.fail.verify = libraryError('EAUTH');
    seen.push(
      await connect(lib.deps, ctx, connectInput({ address: 'b@mail.example.com' })).catch(
        (e: unknown) => e,
      ),
    );
    seen.push(await mailboxLine(f.ctx(owner)));
    seen.push(
      await onExportAccount.call(f.t.app, f.ctx(owner), {
        accountId: ACCOUNT,
        userIds: [],
        subjects: {},
      }),
    );
    seen.push(await disconnect(ctx, one?.id ?? ''));
    const events = await f.sql('select * from events');
    for (const text of [shown(seen), out.text(), shown(events)]) {
      expect(text).not.toContain(PASSWORD);
      expect(text).not.toContain(LOGIN);
    }
    expect(shown(seen)).toContain(ADDRESS); // the list and the export do show the address
    expect(out.text()).not.toContain(ADDRESS);
    expect(JSON.stringify(events)).not.toContain(ADDRESS);
  });

  it('row 9: the secret is stored encrypted, and the secret, login and address are marked sensitive', async () => {
    await connect(lib.deps, f.ctx(member), connectInput());
    const [raw] = await f.sql<{ login_secret: string; others: string }>(
      "select login_secret, (to_jsonb(m) - 'login_secret')::text as others from mailbox_connection m",
    );
    expect(raw?.login_secret.startsWith('v1.')).toBe(true);
    expect(raw?.login_secret).not.toContain(PASSWORD);
    expect(raw?.others).not.toContain(PASSWORD);
    expect(Object.keys(marksFor('MailboxConnection')).sort()).toEqual([
      'loginName',
      'loginSecret',
      'mailAddress',
    ]);
    for (const name of ['loginName', 'loginSecret', 'mailAddress'])
      expect(sensitiveFieldNames().has(name)).toBe(true);
    const scrubbed = JSON.stringify(
      redact({ loginSecret: PASSWORD, loginName: LOGIN, mailAddress: ADDRESS }),
    );
    for (const value of [PASSWORD, LOGIN, ADDRESS]) expect(scrubbed).not.toContain(value);
  });

  it('row 8: connect and send leave neither credential in the caller entity manager', async () => {
    const ctx = f.ctx(member);
    // Inspect the identity map without the entities' own inspect/serialization hooks.
    const cached = () =>
      inspect(ctx.em.getUnitOfWork().getIdentityMap().values(), {
        customInspect: false,
        depth: 5,
        showHidden: true,
        maxArrayLength: null,
        maxStringLength: null,
      });
    const leaks = () => {
      const value = cached();
      return [value.includes(LOGIN), value.includes(PASSWORD)];
    };
    const { id } = await connect(lib.deps, ctx, connectInput());
    const afterConnect = leaks();
    await send(lib.deps, ctx, id, mail);
    expect({ afterConnect, afterSend: leaks() }).toEqual({
      afterConnect: [false, false],
      afterSend: [false, false],
    });
  });

  it('row 11: deleting an account deletes its mailboxes and secrets, and only its own', async () => {
    await connect(
      lib.deps,
      f.ctx(owner),
      connectInput({ account: OTHER_ACCOUNT, address: 'a@mail.example.com' }),
    );
    await connect(
      lib.deps,
      f.ctx(owner),
      connectInput({ account: OTHER_ACCOUNT, address: 'b@mail.example.com', imap }),
    );
    await connect(lib.deps, f.ctx(owner), connectInput({ address: 'c@mail.example.com' }));
    await connect(
      lib.deps,
      f.ctx(owner),
      connectInput({ account: null, address: 'd@mail.example.com' }),
    );
    const ctx = f.t.app.ctx();
    await ctx.em.transactional((em) =>
      onDeleteAccount.call(f.t.app, { ...ctx, em }, deletion(OTHER_ACCOUNT)),
    );
    const left = await f.sql<{ mail_address: string }>(
      'select mail_address from mailbox_connection order by 1',
    );
    expect(left.map((r) => r.mail_address)).toEqual(['c@mail.example.com', 'd@mail.example.com']);
  });

  it("row 12: an account's export lists its mailboxes without the secret or the login name", async () => {
    await connect(lib.deps, f.ctx(member), connectInput());
    const none = await onExportAccount.call(f.t.app, f.ctx(owner), {
      accountId: OTHER_ACCOUNT,
      userIds: [],
      subjects: {},
    });
    expect(JSON.stringify(none)).not.toContain('mailboxes/mailboxes.json');
    const out = shown(
      await onExportAccount.call(f.t.app, f.ctx(owner), {
        accountId: ACCOUNT,
        userIds: [],
        subjects: {},
      }),
    );
    expect(out).toContain('mailboxes/mailboxes.json');
    expect(out).toContain(ADDRESS);
    expect(out).toContain('smtp.example.com');
    for (const hidden of [PASSWORD, LOGIN, 'loginName', 'loginSecret', 'login_secret'])
      expect(out).not.toContain(hidden);
  });

  it('row 13: a server reply that quotes the password and an address shows in no output', async () => {
    const reply = `${PASSWORD} ${ADDRESS} smtp.example.com 535 5.7.8 ${'x'.repeat(600)}`;
    const out = logged();
    const ctx = f.ctx(member, { log: out.log as never });
    lib.fail.verify = libraryError('EAUTH', reply);
    const error = await connect(lib.deps, ctx, connectInput()).catch((e: unknown) => e);
    lib.fail.verify = undefined;
    const { id } = await connect(lib.deps, ctx, connectInput());
    lib.fail.send = libraryError('EAUTH', reply);
    const sendError = await send(lib.deps, ctx, id, mail).catch((e: unknown) => e);
    const [stored] = await f.sql('select reason, state from mailbox_connection');
    const everything =
      shown([error, sendError, stored, await mailboxLine(f.ctx(owner))]) + out.text();
    for (const quoted of [PASSWORD, 'smtp.example.com 535', 'xxxxxxxxxx'])
      expect(everything).not.toContain(quoted);
    expect(stored).toEqual({ reason: 'login', state: 'needs_attention' });
    expect(everything.length).toBeLessThan(5000);
  });

  it('row 28: a log line holds a closed code and an ID, never an address, a host, a login or a reply', async () => {
    const out = logged();
    const ctx = f.ctx(member, { log: out.log as never });
    lib.fail.verify = libraryError('EAUTH');
    await connect(lib.deps, ctx, connectInput()).catch(() => undefined);
    lib.fail.verify = undefined;
    const { id } = await connect(lib.deps, ctx, connectInput());
    lib.fail.send = libraryError('ETIMEDOUT');
    await send(lib.deps, ctx, id, mail).catch(() => undefined);
    expect(out.text()).toContain('"reason":"login"');
    expect(out.text()).toContain('"reason":"timeout"');
    for (const value of [
      ADDRESS,
      'mail.example.com',
      'smtp.example.com',
      LOGIN,
      PASSWORD,
      '8.8.8.8',
      'someone',
    ])
      expect(out.text()).not.toContain(value);
  });

  it('row 38: the list shows the address, hosts, state, reason and check time, nothing else', async () => {
    await connect(lib.deps, f.ctx(member), connectInput({ imap }));
    const [one] = await list(f.ctx(member), { account: ACCOUNT });
    expect(Object.keys(one ?? {}).sort()).toEqual([
      'account',
      'address',
      'checkedAt',
      'id',
      'imap',
      'reason',
      'smtp',
      'state',
    ]);
    expect(await countRows()).toBe(1);
  });

  it('row 11: deletion committed during SMTP verification cannot leave a new credential row', async () => {
    const pendingMail = pausedMail(1);
    const ctx = f.ctx(member);
    const pending = connect(pendingMail.deps, ctx, connectInput()).catch((error: unknown) => error);
    await Promise.race([pendingMail.ready, pending.then(() => expect.unreachable())]);
    try {
      const worker = f.t.app.ctx();
      await worker.em.transactional((em) =>
        onDeleteAccount.call(f.t.app, { ...worker, em }, deletion(ACCOUNT)),
      );
      expect(await findAccount(worker.em, ACCOUNT)).toBeNull();
    } finally {
      pendingMail.resume();
      await pending;
    }
    expect(await pending).toMatchObject({ name: 'MailboxRefused', reason: 'unavailable' });
    expect(await countRows()).toBe(0);
    expect(await f.sql('select name from events')).toEqual([]);
  });
});
