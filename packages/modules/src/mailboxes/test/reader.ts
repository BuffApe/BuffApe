import { expect, vi } from 'vitest';
import { connect } from '../connect.ts';
import { pause } from '../imap-session.ts';
import { startMailboxReader } from '../supervisor.ts';
import { connectInput, type Fixture, fakeMail, resolver } from './fixture.ts';
import { FakeImap, factory, imapSide } from './imap.ts';

export const addMailbox = (f: Fixture, extra: Partial<ReturnType<typeof connectInput>> = {}) =>
  connect(fakeMail().deps, f.ctx(), {
    ...connectInput({ imap: imapSide }),
    smtp: undefined,
    ...extra,
  } as never);

export function mailOn(client: FakeImap, last = 101) {
  client.uidNext = last + 1;
  client.reply = async function* (range, query) {
    const [first, end = first] = range.split(':').map(Number);
    for (let uid = 101; uid <= last; uid++) {
      if (uid < Number(first) || uid > Number(end)) continue;
      const raw = Buffer.from(`Message-ID: <${uid}@example.test>\r\n\r\nText\r\n`);
      yield query.size ? { uid, size: raw.length } : { uid, source: raw };
    }
  };
}

export const stateOf = async (f: Fixture, id: string) =>
  (
    await f.sql<{
      state: string;
      reason: string | null;
      last: number;
      epoch: string;
      holder: string | null;
    }>(
      `select state, reason, last_uid::float8 as last, uid_validity as epoch, holder
         from mailbox_connection left join mailbox_reader_lease
           on mailbox = id and opened and expires_at > clock_timestamp() where id = ?`,
      [id],
    )
  )[0];

export const waitFor = (assert: () => void | Promise<void>) =>
  vi.waitFor(assert, { timeout: 8_000, interval: 15 });

export function manualWait() {
  let next: AbortController | undefined;
  const asked: number[] = [];
  return {
    asked,
    async wake() {
      await waitFor(() => expect(next).toBeDefined());
      next?.abort();
    },
    wait: async (ms: number, signal: AbortSignal) => {
      asked.push(ms);
      const pending = new AbortController();
      next = pending;
      await pause(60 * 60 * 1000, AbortSignal.any([pending.signal, signal]));
      if (next === pending) next = undefined;
    },
  };
}

export function worker(
  f: Fixture,
  make: (client: FakeImap, index: number) => void = () => {},
  options: Parameters<typeof startMailboxReader>[1] = {},
) {
  const retries = manualWait();
  const cycle = manualWait();
  const clients: FakeImap[] = [];
  const run = startMailboxReader(f.t.app, {
    resolver: resolver(),
    createImap: factory(() => {
      const client = new FakeImap();
      make(client, clients.length);
      clients.push(client);
      return client;
    }),
    retryWait: retries.wait,
    reconcileWait: cycle.wait,
    ...options,
  });
  return { clients, retries, cycle, ...run };
}
