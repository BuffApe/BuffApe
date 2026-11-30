import type { EntityManager } from '@buffcore/db';
import { ACCOUNT_ID, type Ctx } from '@buffcore/server';
import { IDENTITY_SQL, lockLiveAccount } from '../identity/index.ts';
import { MailboxConnection } from './entities.ts';
import type { FolderPosition } from './imap-session.ts';
import { LIVE_LEASE, lockLiveLease, type ReaderOwner } from './reader-lease.ts';
import { type MailboxReason, refuse } from './refusal.ts';

/** The version identifies changes to a session without retaining a login or decrypted secret. */
const VERSION =
  "encode(sha256(convert_to(jsonb_build_array(account, mail_address, imap, secret_kind, login_name, login_secret)::text, 'UTF8')), 'hex')";
const LIVE_ACCOUNT = `(account is null or exists (
  select 1 from ${IDENTITY_SQL.liveAccounts} a where a.id = mailbox_connection.account
))`;
const USING_VERSION = `id = ? and ${VERSION} = ? and imap is not null
  and state in ('connecting', 'connected') and ${LIVE_ACCOUNT}`;

export interface WantedMailbox {
  id: string;
  account: string | null;
  version: string;
}

export type ReadingMailbox = WantedMailbox & ReaderOwner;

export async function wantedMailboxes(em: EntityManager): Promise<WantedMailbox[]> {
  const rows = await em.execute<WantedMailbox[]>(
    `select id, account, ${VERSION} as version
       from mailbox_connection where imap is not null and state in ('connected', 'connecting')
       and ${LIVE_ACCOUNT}
       order by id`,
  );
  return rows.filter(
    ({ id, account }) => ACCOUNT_ID.test(id) && (account === null || ACCOUNT_ID.test(account)),
  );
}

const active = (condition = '') => `exists (select 1 from mailbox_reader_lease
  where mailbox = mailbox_connection.id and ${LIVE_LEASE} ${condition})`;
const held = active('and holder = ?');
const AT_CURSOR = `${USING_VERSION} and uid_validity = ? and last_uid = ? and ${held}`;
export const OPEN_IMAP = `imap is not null and state = 'connected' and ${active('and opened')}`;

export async function confirmReader(em: EntityManager, row: ReadingMailbox): Promise<void> {
  const found = await em.execute<{ id: string }[]>(
    `select id from mailbox_connection where ${USING_VERSION} and ${held}`,
    [row.id, row.version, row.holder],
  );
  if (!found.length) return refuse('unavailable');
}

export function readerWrite<T>(
  em: EntityManager,
  work: (inside: EntityManager) => Promise<T>,
): Promise<T> {
  return em.transactional(
    async (inside) => {
      await inside.execute("set local lock_timeout = '3s'");
      return work(inside);
    },
    { isolationLevel: 'read committed' },
  );
}

export async function limitMailboxes(em: EntityManager, rows: WantedMailbox[]): Promise<void> {
  if (!rows.length) return;
  await readerWrite(em, async (inside) => {
    await inside.execute(
      `with targets as (
        select mailbox_connection.id from mailbox_connection
        join jsonb_to_recordset(?::jsonb) as limited(id uuid, version text)
          on limited.id = mailbox_connection.id and limited.version = ${VERSION}
        where imap is not null and state in ('connecting', 'connected')
          and reason is distinct from 'limit' and not ${active()}
        order by mailbox_connection.id for update of mailbox_connection
      )
      update mailbox_connection set state = 'connected', reason = 'limit'
      where id in (select id from targets)`,
      [JSON.stringify(rows)],
    );
  });
}

export async function loadMailbox(ctx: Ctx, row: ReadingMailbox) {
  return readerWrite(ctx.em.fork(), async (em) => {
    const found = await em.execute<{ id: string }[]>(
      `select id from mailbox_connection where ${USING_VERSION} and ${held} for share`,
      [row.id, row.version, row.holder],
    );
    if (!found.length) return refuse('unavailable');
    try {
      const {
        imap,
        loginName,
        loginSecret,
        secretKind,
        mailAddress,
        uidValidity,
        lastUid,
        reason,
      } = await em.findOneOrFail(MailboxConnection, { id: row.id });
      if (!imap || secretKind !== 'password') return refuse('unavailable');
      return {
        imap,
        login: { user: loginName, pass: loginSecret },
        address: mailAddress,
        uidValidity,
        lastUid,
        reason,
      };
    } finally {
      em.clear();
    }
  });
}

export async function setReaderState(
  em: EntityManager,
  row: ReadingMailbox,
  reason: MailboxReason,
  attention: boolean,
): Promise<void> {
  const changed = await em.execute<{ id: string }[]>(
    `update mailbox_connection set state = ?, reason = ?
      where ${USING_VERSION} and ${held} returning id`,
    [attention ? 'needs_attention' : 'connected', reason, row.id, row.version, row.holder],
  );
  if (!changed.length) return refuse('unavailable');
}

export async function opened(
  em: EntityManager,
  row: ReadingMailbox,
  position: FolderPosition,
  reason: MailboxReason | null,
): Promise<void> {
  await readerWrite(em, async (inside) => {
    const changed = await inside.execute<{ holder: string }[]>(
      `with opening as (
        update mailbox_connection set state = 'connected', reason = ?, checked_at = now(),
          uid_validity = ?, last_uid = ? where ${USING_VERSION} and ${held} returning id
      )
      update mailbox_reader_lease set opened = true where mailbox in (select id from opening)
        and holder = ? and ${LIVE_LEASE} returning holder`,
      [reason, position.uidValidity, position.lastUid, row.id, row.version, row.holder, row.holder],
    );
    if (!changed.length) return refuse('unavailable');
  });
}

export async function clearOpen(em: EntityManager, row: ReadingMailbox): Promise<void> {
  await em.execute(
    'update mailbox_reader_lease set opened = false where mailbox = ? and holder = ?',
    [row.id, row.holder],
  );
}

export async function ownsReader(
  em: EntityManager,
  row: ReadingMailbox,
  position: FolderPosition,
): Promise<boolean> {
  const found = await em.execute<{ id: string }[]>(
    `select id from mailbox_connection where ${AT_CURSOR}`,
    [row.id, row.version, position.uidValidity, position.lastUid, row.holder],
  );
  return found.length > 0;
}

export async function advance(
  em: EntityManager,
  row: ReadingMailbox,
  position: FolderPosition,
  uid: number,
  size: boolean,
): Promise<void> {
  // Account first, then mailbox, then lease. This is the commit fence, after the hook's writes.
  if (row.account && !(await lockLiveAccount(em, row.account))) return refuse('unavailable');
  const locked = await em.execute<{ id: string }[]>(
    `select id from mailbox_connection where ${AT_CURSOR} for update`,
    [row.id, row.version, position.uidValidity, position.lastUid, row.holder],
  );
  if (!locked.length || !(await lockLiveLease(em, row))) return refuse('unavailable');
  const changed = await em.execute<{ id: string }[]>(
    `
    update mailbox_connection
       set last_uid = ?, checked_at = now(), reason = case when ? then 'size' else reason end
     where ${AT_CURSOR} returning id`,
    [uid, size, row.id, row.version, position.uidValidity, position.lastUid, row.holder],
  );
  if (!changed.length) return refuse('unavailable');
}
