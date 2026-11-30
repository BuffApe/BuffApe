import { createOrm } from '@buffcore/db';
import type { App } from '@buffcore/server';
import { mailboxSettings } from './config.ts';
import { pause } from './imap-session.ts';
import { trackReader } from './reader-local.ts';
import { permits } from './reader-permits.ts';
import { limitMailboxes, type WantedMailbox, wantedMailboxes } from './reader-store.ts';
import { type ReaderOptions, type ReaderWork, watchMailbox } from './reader-watch.ts';

export const RECONCILE_MS = 30_000;
const OPEN_AT_ONCE = 10;
const READ_AT_ONCE = 4;
const STATEMENT_MS = 2_000;

type Options = ReaderOptions & { reconcileWait?: typeof pause };
type ReaderDb = Awaited<ReturnType<typeof createOrm>>;

function openDb(app: App, statementTimeoutMs: number, poolMax?: number) {
  return createOrm({
    url: app.env.DATABASE_URL,
    entities: app.modules.flatMap((module) => module.entities ?? []) as never,
    statementTimeoutMs,
    poolMax,
  });
}

function handoffPool(app: App) {
  let db: Promise<ReaderDb> | undefined;
  return {
    async fork(hookBudgetMs: number) {
      // Share the first open across readers, and let the next attempt retry a failed open.
      db ??= openDb(app, hookBudgetMs + 1_000, 2).catch((error: unknown) => {
        db = undefined;
        throw error;
      });
      return (await db).em.fork();
    },
    async close() {
      await (await db)?.close();
    },
  };
}

interface Entry {
  version: string;
  stop(): void;
  done: Promise<void>;
}
interface Supervisor {
  app: App;
  stop: AbortController;
  entries: Map<string, Entry>;
  settings: ReturnType<typeof mailboxSettings>;
  work: ReaderWork;
}

function selectReaders(rows: WantedMailbox[], perAccount: number, total: number) {
  const admitted = new Map<string, WantedMailbox>();
  const limited: WantedMailbox[] = [];
  const counts = new Map<string, number>();
  for (const row of rows) {
    const count = row.account ? (counts.get(row.account) ?? 0) : 0;
    if (admitted.size >= total || count >= perAccount) {
      limited.push(row);
      continue;
    }
    admitted.set(row.id, row);
    if (row.account) counts.set(row.account, count + 1);
  }
  return { admitted, limited };
}

function watch(state: Supervisor, db: ReaderDb, row: WantedMailbox) {
  const { app, entries, work } = state;
  const cancel = new AbortController();
  const stop = () => cancel.abort();
  const untrack = trackReader(row.id, stop);
  const ctx = { ...app.ctx(), em: db.em.fork() };
  const done = watchMailbox(ctx, row, cancel.signal, work)
    .catch(() => {
      app.log.warn({ mailbox: { id: row.id, reason: 'unavailable' } }, 'mailbox reader ended');
    })
    .finally(() => {
      untrack();
      entries.delete(row.id);
    });
  entries.set(row.id, { version: row.version, stop, done });
}

async function reset(state: Supervisor) {
  const running = [...state.entries.values()];
  for (const entry of running) entry.stop();
  await Promise.all(running.map((entry) => entry.done));
}

async function reconcile(state: Supervisor, db: ReaderDb) {
  const {
    entries,
    stop,
    settings: { perAccount, total },
  } = state;
  const em = db.em.fork();
  const { admitted, limited } = selectReaders(await wantedMailboxes(em), perAccount, total);
  const closing: Promise<void>[] = [];
  for (const [id, entry] of entries) {
    if (admitted.get(id)?.version !== entry.version) {
      entry.stop();
      closing.push(entry.done);
    }
  }
  await Promise.all(closing);
  if (stop.signal.aborted) return;
  await limitMailboxes(em, limited);
  if (!admitted.size || stop.signal.aborted) return;
  for (const row of admitted.values()) {
    if (!entries.has(row.id)) watch(state, db, row);
  }
}

async function supervise(state: Supervisor, options: Options) {
  const { app, stop } = state;
  let db: ReaderDb | undefined;
  try {
    while (!stop.signal.aborted) {
      try {
        // Enforce the deadlines before even the first statement (including BEGIN and COMMIT).
        db ??= await openDb(app, STATEMENT_MS);
        if (!stop.signal.aborted) await reconcile(state, db);
      } catch {
        app.log.warn({ mailbox: { reason: 'unavailable' } }, 'mailbox reconciliation failed');
        await reset(state);
      }
      await (options.reconcileWait ?? pause)(RECONCILE_MS, stop.signal);
    }
  } finally {
    try {
      await reset(state);
    } finally {
      await db?.close();
    }
  }
}

/** Only the worker starts this. API calls can cancel its local entries or remove the row. */
export function startMailboxReader(app: App, options: Options = {}) {
  const settings = mailboxSettings(app);
  const handoffs = handoffPool(app);
  const state: Supervisor = {
    app,
    settings,
    stop: new AbortController(),
    entries: new Map(),
    work: {
      opens: permits(OPEN_AT_ONCE),
      reads: permits(READ_AT_ONCE),
      handoffEm: handoffs.fork,
      maxBytes: settings.maxMailBytes,
      options,
    },
  };
  const running = supervise(state, options).finally(handoffs.close);
  return {
    async stop() {
      state.stop.abort();
      for (const entry of state.entries.values()) entry.stop();
      await running;
    },
  };
}
