import type { ConnectTo } from '@buffcore/server';
import type { ImapSide } from './entities.ts';
import {
  COMMAND_MS,
  createImap,
  type ImapClient,
  type ImapFactory,
  imapError,
  imapOptions,
  POLL_MS,
} from './imap-client.ts';
import { MailboxRefused, refuse } from './refusal.ts';
import { type Deps, guardSide, IMAP_PORTS } from './transport.ts';

export interface FolderPosition {
  uidValidity: string;
  lastUid: number;
}

export const validUid = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 0xffff_ffff;

export function position(
  reply: { uidValidity?: bigint; uidNext?: number } | false,
): FolderPosition {
  if (!reply) return refuse('unavailable');
  const { uidValidity, uidNext } = reply;
  if (typeof uidValidity !== 'bigint' || !validUid(Number(uidValidity)) || !validUid(uidNext))
    return refuse('unavailable');
  return { uidValidity: String(uidValidity), lastUid: uidNext - 1 };
}

/** One client and its cancellation. A late library error never escapes as a process error. */
export class ImapSession {
  readonly client: ImapClient;
  readonly #closed = new AbortController();
  readonly #stop: AbortSignal;
  #failure = new MailboxRefused('unavailable');
  #dirty = false;
  #wake?: () => void;

  constructor(client: ImapClient, stop?: AbortSignal) {
    this.client = client;
    this.#stop = stop ? AbortSignal.any([this.#closed.signal, stop]) : this.#closed.signal;
    this.#stop.addEventListener('abort', this.close, { once: true });
    client.on('error', (error) => {
      if (!this.#stop.aborted) this.#failure = imapError(error);
      this.close();
    });
    client.on('close', this.close);
    client.on('exists', () => {
      this.#dirty = true;
      this.#wake?.();
    });
    if (this.#stop.aborted) this.close();
  }

  readonly close = () => {
    if (this.#closed.signal.aborted) return;
    this.#closed.abort();
    this.#stop.removeEventListener('abort', this.close);
    this.client.close();
  };

  get signal(): AbortSignal {
    return this.#stop;
  }

  /** Includes the whole command, even when the peer keeps the socket active. */
  async run<T>(work: () => Promise<T>, ms = COMMAND_MS): Promise<T> {
    if (this.#stop.aborted) throw this.#failure;
    const end = Promise.withResolvers<never>();
    const stopped = () => end.reject(this.#failure);
    this.#stop.addEventListener('abort', stopped, { once: true });
    const timer = setTimeout(() => {
      this.#failure = new MailboxRefused('timeout');
      this.close();
    }, ms);
    try {
      const result = await Promise.race([end.promise, Promise.resolve().then(work)]);
      if (this.#stop.aborted) throw this.#failure;
      return result;
    } catch (error) {
      throw imapError(error);
    } finally {
      clearTimeout(timer);
      this.#stop.removeEventListener('abort', stopped);
    }
  }

  async wait(): Promise<void> {
    if (this.client.capabilities.has('IDLE')) {
      if (this.#dirty) return;
      const exists = new AbortController();
      this.#wake = () => exists.abort();
      // ImapFlow may renew IDLE without resolving idle(). An independent timer wakes STATUS,
      // which ends IDLE through the command queue and has its own deadline.
      void this.client.idle().catch(this.close);
      try {
        await pause(POLL_MS, AbortSignal.any([exists.signal, this.#stop]));
      } finally {
        this.#wake = undefined;
      }
      return;
    }
    await pause(POLL_MS, this.#stop);
  }

  async status(folder: string): Promise<FolderPosition> {
    this.#dirty = false;
    return this.run(async () => {
      const status = await this.client.status(folder, { uidValidity: true, uidNext: true });
      return position(status);
    });
  }
}

export function pause(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish, { once: true });
  });
}

export async function openImap(
  deps: { resolver?: Deps['resolver']; createImap?: ImapFactory },
  side: ImapSide,
  login: { user: string; pass: string },
  lease?: { signal: AbortSignal; confirm(): Promise<void>; assertLive(): void },
): Promise<{ session: ImapSession; cursor: FolderPosition }> {
  const to: ConnectTo = await guardSide(deps, side, IMAP_PORTS);
  await lease?.confirm();
  lease?.assertLive();
  const session = new ImapSession(
    (deps.createImap ?? createImap)(imapOptions(to, side.security, login)),
    lease?.signal,
  );
  try {
    session.client.guardWrites?.(lease?.assertLive);
    const cursor = await session.run(async () => {
      lease?.assertLive();
      await session.client.connect();
      if (!session.client.loginProved) return refuse('unavailable');
      const folder = await session.client.mailboxOpen(side.folder, { readOnly: true });
      if (folder?.readOnly !== true) return refuse('unavailable');
      return position(folder);
    });
    return { session, cursor };
  } catch (error) {
    session.close();
    throw imapError(error);
  }
}
