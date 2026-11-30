import type { Ctx } from '@buffcore/server';
import { emit } from '../events/index.ts';
import { lockLiveAccount } from '../identity/index.ts';
import { requireCaller } from './access.ts';
import { mailboxSettings } from './config.ts';
import { MailboxConnection } from './entities.ts';
import { type FolderPosition, openImap } from './imap-session.ts';
import { type ConnectInput, type Parsed, readInput } from './input.ts';
import { handingOffMailbox, stopLocalReader } from './reader-local.ts';
import { refuse } from './refusal.ts';
import {
  type Deps,
  guardSide,
  reasonOf,
  SMTP_PORTS,
  transportOptions,
  withTransport,
} from './transport.ts';
import { type MailboxView, ownedView, sideOf, viewOf } from './view.ts';

/** The mailbox's domain, as the name this client gives a server. */
export const domainOfMailbox = (address: string) => address.slice(address.lastIndexOf('@') + 1);

/** Over a limit, or the address is taken: `limit`. Called before any network use, and again under the lock. */
async function checkLimits(ctx: Ctx, input: Parsed): Promise<void> {
  const { perAccount, total } = mailboxSettings(ctx.app);
  const all = await ctx.em.count(MailboxConnection, {});
  const own = await ctx.em.count(MailboxConnection, { account: input.account });
  const taken = await ctx.em.count(MailboxConnection, { mailAddress: input.address });
  if (all >= total || (input.account !== null && own >= perAccount) || taken > 0) refuse('limit');
}

/** Connect a mailbox. A failed try stores nothing and refuses with a closed reason. */
export async function connect(deps: Deps, ctx: Ctx, raw: ConnectInput): Promise<MailboxView> {
  const input = readInput(raw);
  requireCaller(ctx, input.account);
  try {
    // Read and write committed mailbox state independently of the caller's transaction.
    const isolated = { ...ctx, em: ctx.em.fork() };
    await checkLimits(isolated, input);
    const smtpTo = input.smtp && (await guardSide(deps, input.smtp, SMTP_PORTS));
    const login = { user: input.username, pass: input.password };
    let cursor: FolderPosition | undefined;
    if (input.imap) {
      const opened = await openImap(deps, input.imap, login);
      opened.session.close();
      cursor = opened.cursor;
    }
    if (input.smtp && smtpTo) {
      const options = transportOptions(
        smtpTo,
        input.smtp.security,
        login,
        domainOfMailbox(input.address),
      );
      await withTransport(deps, options, (transport) => transport.verify());
    }
    return await store(isolated, input, cursor);
  } catch (error) {
    const reason = reasonOf(error);
    ctx.log.warn({ mailbox: { event: 'connect refused', reason } }, 'mailbox connect refused');
    return refuse(reason);
  }
}

/** The row, the limits and the event in one transaction, serialised so two connects cannot both pass. */
async function store(ctx: Ctx, input: Parsed, cursor?: FolderPosition): Promise<MailboxView> {
  return ctx.em.transactional(
    async (em) => {
      await em.execute("set local lock_timeout = '3s'");
      if (input.account !== null && !(await lockLiveAccount(em, input.account)))
        return refuse('unavailable');
      await em.execute('select pg_advisory_xact_lock(hashtext(?))', ['mailboxes:limit']);
      const inside = { ...ctx, em };
      await checkLimits(inside, input);
      let view: MailboxView;
      try {
        const row = em.create(MailboxConnection, {
          account: input.account,
          mailAddress: input.address,
          imap: input.imap,
          smtp: input.smtp,
          loginName: input.username,
          secretKind: 'password',
          loginSecret: input.password,
          state: 'connected',
          reason: null,
          checkedAt: input.imap || input.smtp ? new Date() : null,
          ...(cursor ?? {}),
        });
        await em.flush();
        view = viewOf(row);
      } finally {
        em.clear();
      }
      await emit(inside, 'mailbox_connected', {
        props: { side: sideOf(view), ...(input.account ? { account: input.account } : {}) },
      });
      return view;
    },
    { isolationLevel: 'read committed' },
  );
}

/** Disconnect a mailbox: its row, secret included, is deleted. Idempotent: a missing one answers the same. */
export async function disconnect(ctx: Ctx, id: string): Promise<{ disconnected: boolean }> {
  const row = await ownedView(ctx, id);
  if (!row) return { disconnected: false };
  stopLocalReader(id);
  try {
    // A self-disconnect stops the hook's transaction, so commit on a different connection.
    const manager = handingOffMailbox.getStore() === id ? ctx.app.orm.em.fork() : ctx.em;
    return await manager.transactional(async (em) => {
      await em.execute("set local lock_timeout = '3s'");
      const gone = await em.nativeDelete(MailboxConnection, { id, account: row.account });
      if (gone > 0) {
        await emit({ ...ctx, em }, 'mailbox_disconnected', {
          props: { side: sideOf(row), ...(row.account ? { account: row.account } : {}) },
        });
      }
      return { disconnected: gone > 0 };
    });
  } catch {
    return refuse('unavailable');
  }
}
